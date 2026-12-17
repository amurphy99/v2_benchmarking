
### Messages from the backend should come in the following forms...

Chat Message History:
```JSON
{
    "type": "message_history",
    "data": [
        { "type": "message", "role": "user", "content": "hi", "ts": "2026-02-10T..." },
        { "type": "message", "role": "assistant", "content": "hello", "ts": "2026-02-10T..." }
    ]
}
```

Biomarker Score History:
```JSON
{
    "type": "biomarker_history",
    "data": [
        ...
    ]
}
```

Live Chat Messages:
```JSON 
{ "type": "message", "role": "user", "content": "…", "ts": "…" }
```

Each message, live or in the history, also carries its database `id`, and a `source` that is
`"backchannel"` for words the user said over the avatar's voice only to show they were
listening (saved on their own, with no reply). The live transcript tags a backchannel and
never merges it into the turns around it.

Reply Cut Off (a reply's audio stopped partway, so its saved text was trimmed; `content` is the
words the user heard, ending in "—", and the live transcript swaps it in for the message with
that `id`; see `backend/chat_app/websocket/consumers/CLIENT_PROTOCOL.md` §3.8):
```JSON
{ "type": "reply_cut_off", "data": { "response_id": 4471, "content": "That sounds lovely! What did—" } }
```

Live Biomarker Scores (one row per score from the user's last utterance; each row has the same
shape as a row of `biomarker_history`, and `ts` is the backend's clock in seconds):
```JSON
{ "type": "biomarker_scores", "data": [ { "ts": 1796655600.5, "scores": { "alteredgrammar": 0.61 } }, { "ts": 1796655600.5, "scores": { "prosody": 0.42 } } ] }
```

Session Info (sent first; `run_biomarkers` off hides the Biomarkers tab; `debug_mode` marks a
session started in debug mode, whose features may be switched partway through; `study_step`
is the study session step the chat runs as, or `null`: a study step's chat keeps the feature
switches its step set, so the live chat page shows them without letting them be changed):
```JSON
{ "type": "session_info", "data": { "sessionId": 12, "username": "…", "source": "webapp", "chat_type": "map_task", "condition": "cues", "variant": "demo", "run_biomarkers": false, "debug_mode": false, "study_step": null, "…": "…" } }
```

Task View (chat types with one, as the listener joins and after each saved change; the Map Task's
is both maps, the avatar's path, and each saved reply, shown in the live chat page's Map tab).
The path includes every waypoint within a saved move, including bends and loops;
its segment count is not a count of conversation turns:
```JSON
{
    "type": "task_monitor",
    "data": {
        "kind"     : "map_task",
        "giver"    : { "shape": "landscape", "landmarks": [ { "id": "castle", "label": "castle", "icon": "castle", "at": [0.40, 0.16], "radius": 0.04 } ], "route": [[0.30, 0.66], [0.14, 0.22]] },
        "follower" : { "shape": "landscape", "landmarks": [ { "id": "lake", "label": "lake", "icon": "lake", "at": [0.84, 0.16], "radius": 0.07 } ], "start": [0.30, 0.66] },
        "position" : [0.66, 0.66],
        "path"     : [[0.30, 0.66], [0.66, 0.66]],
        "replies"  : [ { "route": "instruction", "act": "acknowledge", "waypoints": 1 } ]
    }
}
```

Reply Timing (how long each reply took, stage by stage: sent when the reply is saved, and again
once the participant's page reports its audio started, which replaces the first; the fields are
in `backend/chat_app/websocket/consumers/CLIENT_PROTOCOL.md` §3.9). The live chat page shows
them in its Timing tab, and the latest delay as a header pill:
```JSON
{ "type": "reply_timing", "data": { "response_id": 4471, "version": 2, "stt_ms": 1060, "final_ms": 1040, "wait_ms": 20, "wait_for": "", "trigger": "automatic", "dropped": 0, "generate_ms": 1360, "calls": [ { "label": "reply", "at_ms": 3, "ms": 1340 } ], "hold_ms": null, "save_ms": 30, "tts_ms": 920, "avatar_until_ms": null, "delay_ms": 3580, "voice": { "heard_ms": 110, "words_ms": 580, "final_ms": 840, "pauses": [], "signs": [], "noise": 0, "noise_over_avatar": 0, "no_voice": 0 }, "features": { "backchannels": true, "turn_end": true, "misheard": true, "overlap": true }, "prop": "used" } }
```

The control state in `command_ack` and `control_state` frames also carries `features`: the chat
type's shared features by name, each on or off (`{}` for none). A `set_feature` command switches
one (`{"feature": "backchannels", "on": false}`); the live chat page's Shared Features group sends it.
It carries `prop` too: the level the avatar's prop is set to (`"none"`, `"shown"`, or `"used"`;
`""` for a chat type without the setting). A `set_prop` command sets it (`{"level": "shown"}`),
from the dropdown under that group's switches.

The live chat page's End chat button sends the `end_chat` command (no body). The backend acks
it, tells the participant's client with `chat_ended`, and closes that chat, so `stream_status`
then reports `ended`.
