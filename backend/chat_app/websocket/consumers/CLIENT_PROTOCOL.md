# Primary Chat Client Protocol

This document is the **client-facing** contract for the primary chat WebSocket (`ws/chat/`).
It describes exactly what a "frontend" (the web app, the Buddy robot, the QT robot, or any
future interface) must send and what it will receive back, in the JSON shapes the backend
actually produces today.

The companion `README.md` in this directory explains the *internal* backend architecture.
This file covers the primary-client wire format and the command/acknowledgement contract shared
with the admin listener. Listener-only initialization, history, and biomarker frames are
intentionally outside its scope. If the documentation and implementation ever disagree,
the implementation is authoritative.

> **Scope note for the Buddy robot:** Buddy is a *text-only* client right now. It sends
> `transcription` messages and receives `llm_response` + `robot_action` messages. The audio
> sections (`audio_data`, `audio_chunk`, `tts_playback`) are documented for completeness but
> Buddy does not need them.
>
> **Scope note for the QT robot:** QT is an *audio* client that starts in `manual` response
> mode. It streams `audio_data` and asks for each reply with `reply_now`. Read section 4.1
> first; it describes that loop and the rules the audio stream has to follow.
>
> **Harness frames:** chat types that drive a capable avatar from the backend
> (`map_task`, `cooperative_planning`, `negotiation`, and `speech_elicitation`) also send
> `avatar_setup` and `avatar_plan` (the first three `task_card` too), send `task_reveal` as the
> chat ends, and accept
> `avatar_feedback`. They are documented separately in `HARNESS_PROTOCOL.md` beside this file.
> A client that never picks those chat types never receives them, and can skip that file.

<!-- -------------------------------------------------------------------------------- -->
<!-- Connecting                                                                       -->
<!-- -------------------------------------------------------------------------------- -->
## 1. Connecting

### Step 1: Get a JWT

Authentication is JWT (SimpleJWT), obtained through the HTTPS API before opening the socket.
Unencrypted HTTP is suitable only for local development.

```text
POST https://<host>/api/token/
Content-Type: application/json

{"username": "<username>", "password": "<password>"}
```

Response:

```json
{
  "access" : "<JWT access token>",
  "refresh": "<JWT refresh token>",
  "user"   : {"id": 7, "username": "buddy_user", "first_name": "", "last_name": "", "is_staff": false}
}
```

Token lifetimes (`backend/settings.py`, `SIMPLE_JWT`):

| Token | Lifetime | Notes |
|---|---|---|
| `access`  | 5 days  | This is the one sent on the WebSocket URL |
| `refresh` | 30 days | `POST /api/token/refresh/` with `{"refresh": "..."}`; refresh tokens rotate |

Because the access token lasts 5 days, a robot that is powered on for a long time should
store the refresh token and re-mint an access token before opening each new chat, rather
than caching one access token forever.

### Step 2: Open the WebSocket

```text
wss://<host>/ws/chat/?token=<access token>&source=buddyrobot
```

Use `ws://localhost:...` only during local development. Production clients must use `wss://`.
Because the access token is carried in the query string, reverse proxies and application logs
must redact the `token` parameter. Non-browser robot clients should avoid logging the full URL.

The query parameters are parsed by `chat_app/services/middleware.py`. The trailing slash
on `ws/chat/` is required by the route regex in `websocket/routing.py`.

`source` **must** be one of these exact (lowercased) values -- anything else is coerced to
`"unknown"` and the connection is rejected:

```text
webapp | mobile | qtrobot | buddyrobot
```

### Step 3: Behavior selected by `source`

The `source` string is the single switch that decides how the backend treats your client
(`consumers.py`, in `connect()`):

| `source` | `use_backend_STT` | `use_backend_TTS` | starting `response_mode` |
|---|---|---|---|
| `webapp`     | true  | true  | `automatic` |
| `mobile`     | false | false | `automatic` |
| `qtrobot`    | false | false | `manual`    |
| `buddyrobot` | false | false | `automatic` |

What each setting means for you:

- **`use_backend_STT`** -- when true the backend echoes finalized user speech back to you as
  a `user_utt` message so the UI can display it. Buddy will **not** receive `user_utt`. A
  chat with it on also pauses, then ends, on its own once nobody uses it (section 3.10).
- **`use_backend_TTS`** -- when true the backend synthesizes speech and streams `audio_chunk`
  messages. Buddy will **not** receive `audio_chunk`; it must speak the text from
  `llm_response` with its own on-board TTS.
- **`response_mode`** -- in `automatic`, every `transcription` you send triggers an assistant
  response on its own. Buddy starts `automatic`, so Buddy does **not** need to send
  `reply_now`. (QT is the odd one out: it starts `manual` and must explicitly ask for a
  reply.) This is only the *starting* value -- either side can change it later with
  `set_response_mode`.

### Step 4 (optional): Choose a chat type

Three more query parameters pick what kind of chat runs. All three are optional, and a client
that sends none of them gets the `unguided` chat, exactly as before they existed.

```text
wss://<host>/ws/chat/?token=<access token>&source=webapp&chat_type=active_listening
```

| Parameter | Values | Default |
|---|---|---|
| `chat_type` | `unguided` \| `active_listening` \| `activity` \| `map_task` \| `cooperative_planning` \| `negotiation` \| `speech_elicitation` | `unguided` |
| `condition` | One of the chat type's cue sets | The chat type's first one |
| `variant`   | One of the chat type's task contents (a map, a scenario) | The chat type's first one |

- `unguided` -- open conversation. Spoken end-chat and pause requests are recognized by fixed
  phrases (section 3.7).
- `active_listening` -- an LLM assessment of each user turn shapes the reply. Experimental.
- `activity` -- the memory activity. `ws/chat/activity/` is an older route for this chat type
  and ignores `chat_type`.
- `map_task` -- the Map Task. The user gives directions from their map, and the avatar follows
  them on its own map, which differs in places. `variant` picks the map: `demo` (the default) is
  a made-up test map, and `hcrc_1` to `hcrc_4` are maps 1 to 4 of the HCRC Map Task Corpus.
  The avatar has a map of its own, and a setting of its own says how much it does with it
  (`set_prop`, section 2.3): each condition only names the level a chat starts at.
  `condition` is `cues` (the default: it reads and looks at that map as the turn goes, is
  driven by plans, gives signs of listening, some audible, when the user pauses, holds its
  reply while the user seems mid-direction, may ask about a landmark name it likely misheard
  instead of replying, and shows on its lights whether it is idle, listening, or thinking) or
  `no_cues` (it holds its map, leaves it alone, and only idles). The avatar speaks first, in
  either
  condition: it says what the task is and asks whether the user has done one before, and tells
  anyone new to it how it works before waiting for the first direction. It sends the
  participant's map as a `task_card`, drives the avatar with the frames in `HARNESS_PROTOCOL.md`,
  and sends no `robot_action`. It has no spoken end-chat or pause, but the task ends itself: once
  the avatar reaches the finish, or once the user confirms it's there after the avatar says where
  it is, a closing line goes out and the backend sends `chat_ended`. The client can end the chat
  at any time.
- `cooperative_planning` -- the user and the avatar, two friends, work out a plan together (a
  dinner party, a day trip, an apartment to share), agreeing on one choice for each
  item while each side has private constraints. The avatar speaks first, with the same intro as
  `map_task` (what the task is, and how it works for anyone new to it) and then the scenario's
  first line. A yes to either side's idea puts it on the card at once. Once every item is agreed,
  the avatar reads the plan back and asks whether the user would change anything, and once the
  user approves it the avatar says goodbye and the backend sends `chat_ended`.
  `variant` picks the scenario: `dinner_party` (the default), `day_trip`, `birthday_party`,
  `movie_night`, `weekend_activity`, `club_event`, `house_party`, `apartment_hunt`, or
  `camping_trip`. The avatar has a card of its own, and a setting of its own says how much it
  does with it (`set_prop`, section 2.3): each condition only names the level a chat starts
  at. `condition` is `cues` (the default: it reads and looks at that card as the turn goes, is
  driven by plans, gives signs of listening, some audible, when the user pauses, holds its
  reply while the user seems mid-thought, may ask about a word it likely misheard instead of
  replying, and shows on its lights whether it is idle, listening, or thinking) or `no_cues`
  (it holds its card, leaves it alone, and only idles).
  It drives the avatar with the frames in `HARNESS_PROTOCOL.md` and sends no `robot_action`.
- `negotiation` -- the same task between a customer and staff: the user has a problem to sort
  out, and the avatar plays the member of staff who holds the options and the limits. It runs
  exactly as `cooperative_planning` does (the intro, a yes puts a choice on the card at once,
  the read-back, the same `condition` values, and the same frames), with a professional's
  words in place of a friend's, and its `task_card` and `task_reveal` carry `negotiation` as
  their `kind`. `variant` picks the scenario: `hotel_room` (the default: a hotel guest with
  complaints about their room, and the receptionist) or `flight_rebooking` (a traveler whose
  flight was cancelled, and the airline's desk agent). Both were `cooperative_planning`
  variants until 2026-12-12, and are refused under that chat type now. Its avatar's prop
  depends on the avatar the client says it shows (`avatar`, Step 5): `robot` works at a
  laptop in place of the card, and any other avatar, or none named, holds the card
  (`HARNESS_PROTOCOL.md` §10).
- `speech_elicitation` -- the avatar opens with one light question and keeps the user talking:
  every reply reacts to what they said and ends with another question, and it speaks up again
  after a long silence. `variant` picks the question: `pet_person` (the default),
  `mountains_or_beaches`, or `retirement_spot`. `condition` is `cues` (the default: the avatar
  is driven by plans, gives signs of listening, some of them audible, when the user pauses,
  holds its reply while the user seems mid-thought, may ask about a word it likely
  misheard instead of replying, and shows on its lights whether it is idle, listening, or
  thinking) or `no_cues` (it only idles). Its avatar has no prop, in either condition. It
  sends no `task_card` and no `robot_action`. There is nothing to finish and no spoken
  end-chat; the client ends the chat when the participant is done.

Those four also send one more frame just before the backend closes the socket, on either normal
end (`end_chat`, or a chat that ends itself): `task_reveal`, what the participant is shown once
the chat is over (`HARNESS_PROTOCOL.md` §14).

Only `map_task`, `cooperative_planning`, `negotiation`, and `speech_elicitation` take a `variant` or a `condition` so far. Sending a `condition` or `variant` the chat type doesn't
have is refused. Values are exact (they are not lowercased the way `source` is). The chat
type, condition, and variant are saved with the session. The list lives in
`websocket/harnesses/registry.py`; `websocket/harnesses/README.md` explains the chat types.

### Step 5 (optional): Report how the chat starts

Two more optional query parameters say how the client presents the chat when it starts. A
task chat (`map_task`, `cooperative_planning`, `negotiation`, or `speech_elicitation`) saves them on its run,
together with the language the chat runs in. Other chat types check them but save nothing.

The language is not a parameter: it is the account's `Profile.language` when the chat type has
that language, and `en-US` otherwise (`websocket/harnesses/README.md`, "Languages"). The
backend recognizes speech, writes every reply, and synthesizes its audio in that language. A
client that does its own speech recognition or speaks `llm_response` with its own voice is not
told which language that is.

```text
wss://<host>/ws/chat/?token=<access token>&source=webapp&chat_type=map_task&avatar=robot&subtitles=off
```

| Parameter | Values | Left out |
|---|---|---|
| `avatar`    | The avatar the client shows: `smiley` \| `smiley-brows` \| `robot` \| `qt` \| `buddy` | Saved as not recorded |
| `subtitles` | `on` \| `off`: whether the client shows the conversation as text when the chat starts | Saved as not recorded |

Values are exact, and any other value is refused with `4005`. They describe the start only:
a change partway through the chat (the web app's debug mode can switch subtitles) is not
reported. `avatar` is also what the chat's harness is built for: a chat type whose avatar
has a prop only some avatars are drawn with sends that prop's plans only to a client that
named one of them (`negotiation`, Step 4), so a client must name the avatar it really shows. The avatars are `ChatRun.AVATAR_CHOICES` (`chat_app/models/runs/run.py`). The web
app's chat page sends both.

### Step 6 (study accounts only): Run a study session's step

A **study account** (`Profile.study_account`, a login that participants share) opens a chat
only as a step of the study session it is in. Its client sends one parameter in place of
Step 4's three:

```text
wss://<host>/ws/chat/?token=<access token>&source=webapp&study_step=87&avatar=robot&subtitles=off
```

| Parameter | Values | Left out |
|---|---|---|
| `study_step` | The id of the chat step the account's session is on (`GET /api/study/session/` gives it) | Refused for a study account. Every other account leaves it out |

The step supplies the chat type, the condition, the variant, each shared feature's switch,
the level of the avatar's prop, and the language (the session's), so the client is never
told which condition runs. The chat is saved as an attempt at that step. It never starts in
debug mode, a step can keep the `task_reveal` frame from going out as the chat ends, and the
`set_feature` and `set_prop` commands are rejected for it, so the chat runs as its step says
from start to end.

`avatar` and `subtitles` (Step 5) may still be sent. The step's own `subtitles` setting is
what is saved, and so is its avatar when it fixes one; a step that leaves the avatar to the
account saves the `avatar` the client reports. The web app's study page
(`frontend/src/pages/study/`) sends all three: the step, the avatar it shows, and the
step's `subtitles`.

The connection is refused with `4005` when:

- a study account sends no `study_step`, or any other account sends one;
- `study_step` comes with a `chat_type`, a `condition`, or a `variant`;
- it isn't the id of the chat step the account's running session is on;
- that step isn't open to a new chat: it is waiting for the researcher to release it, or
  its chat already ended normally (the participant continues from it with
  `POST /api/study/session/steps/<step>/complete/`).

`chat_app/services/study/README.md` describes sessions, their steps, and those endpoints.

### Close codes

| Code | Meaning |
|---|---|
| `1000` | Normal close (you sent `end_chat`, the chat ended by intent, whoever monitors it ended it, or nobody used it: sections 3.7 and 3.10) |
| `4001` | Not authenticated -- token missing, expired, or invalid |
| `4002` | Unrecognized `source` query parameter |
| `4004` | This primary connection was replaced by a newer connection for the same user |
| `4005` | Unrecognized `chat_type`, a `condition` or `variant` the chat type doesn't have, an unrecognized `avatar` or `subtitles`, or a refused `study_step` (Step 6) |

`4003` / `4404` only apply to the admin listener endpoint, not to the primary chat socket.
The listener closes with `4404` when the session does not exist, and with `4003` when the
account is not staff, does not own the session, and is not a caregiver or researcher linked
to its participant through `Access`. A study account, whose login participants share, is
refused its own sessions too.

<!-- -------------------------------------------------------------------------------- -->
<!-- Messages you send                                                                -->
<!-- -------------------------------------------------------------------------------- -->
## 2. Messages the client SENDS (client -> backend)

Every message is a JSON object with a top-level `"type"`. Routing lives in
`handle_receive_json` (`handlers/ws_events.py`). Unknown types are logged and ignored -- no
error is returned.

| `type` | Buddy uses it? | Purpose |
|---|---|---|
| `transcription`     | **Yes** | Send finalized user text |
| `command`           | **Yes** | Run a control command (`robot_action`, `repeat_last`, ...) |
| `end_chat`          | **Yes** | Ask the backend to close the session |
| `tts_playback`      | Optional | Report when your TTS actually started/finished, or was cut off partway |
| `audio_data`        | No      | Stream raw PCM for backend STT |
| `overlapped_speech` | No      | Notify that the user talked over the assistant |
| `avatar_feedback`   | No      | What happened to an avatar plan (harness chat types only, `HARNESS_PROTOCOL.md` §6) |
| `ping`              | Optional | Time the round trip to the backend (section 2.7) |

### 2.1 `transcription` -- the main one

This is how a client with its own ASR hands the user's words to the backend.

```json
{
  "type": "transcription",
  "data": "I went to the garden this morning.",
  "time": 1757433512.481
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `data` | string | **yes** | The finalized utterance. Must be non-empty after trimming, and <= 20,000 characters, or the whole message is silently dropped (`ws_events.py:71-73`). |
| `time` | number | no | Unix epoch **seconds** as a float. If missing or non-numeric the backend substitutes its own `time.time()`. |

Notes:

- `data` is a **plain string**, not an object. This is a common mistake -- `audio_data` and
  `command` both put an object under `data`, but `transcription` does not.
- Send only *finalized* text. There is no interim/partial transcription message type for
  direct-text clients; every `transcription` you send is treated as a complete utterance.
- Consecutive utterances **accumulate** during an automatically triggered response. If you
  send two `transcription` messages in quick succession, the automatic in-flight response
  for the first is cancelled and both are combined into one user turn. A response explicitly
  accepted through `reply_now` is not cancelled by later speech; that speech stays staged for
  a later turn.
- Because Buddy starts in `response_mode: "automatic"`, sending this automatically starts a
  response. You do not need to follow it with `reply_now`.

### 2.2 `command` -- control envelope

All commands share one envelope. The inner `data` object is the command itself
(`ws_events.py:83-91` -> `processing/commands.py:155`).

```json
{
  "type": "command",
  "data": {
    "id"  : "optional-correlation-id",
    "name": "repeat_last",
    "data": null
  }
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `data.id`   | string | no  | Your non-empty correlation ID, at most 128 characters. Echoed in the ack. If omitted, the backend generates a UUID4. A malformed ID rejects the command and the rejection receives a new server-generated ID. **Send a valid ID if you want to match acks to requests.** |
| `data.name` | string | **yes** | One of the canonical names in section 2.3. |
| `data.data` | object | depends | Per-command body. See below. |

Every command -- valid, invalid, or unknown -- produces exactly one `command_ack` back on
the same socket. See section 3.6.

### 2.3 Command vocabulary

The full table is `COMMAND_HANDLERS` in `processing/commands.py`. All twelve names are
accepted from a primary client (the robot), not just from the admin page.

| `name` | `data` body | Effect |
|---|---|---|
| `robot_action` | `{"kind": "emotion"\|"animation", "value": "Happy", "duration_ms": 3000}` | Round-trips an avatar action back out as a `robot_action` message. `duration_ms` is optional. See the caveat below. |
| `repeat_last` | *(none)* | Re-speaks the last assistant response. Rejected with `ok: false` if there is no prior response. |
| `send_custom` | `{"message": "text to say"}` | Speaks supplied text as the assistant. Rejected if `message` is missing/blank. |
| `reply_now` | *(none)* | Forces a response from everything heard up to the request, including the last words before it. Later speech does not cancel it. Buddy does not need this (auto-reply is on). Clients in `manual` mode use it for every turn; see section 4.1. |
| `set_listening` | `{"state": "active"\|"paused"}` | Starts or stops the backend STT stream. Only meaningful for audio clients. While paused, nothing is answered on its own: the last words recognized from audio sent before the pause are kept, and in `automatic` mode they are answered as soon as listening resumes (newer speech joins them, as usual). The backend also pauses a web app chat nobody has used for a while (section 3.10). |
| `set_response_mode` | `{"mode": "automatic"\|"manual"}` | Turns automatic replies on or off. |
| `pause_and_listen` | *(none)* | Shortcut: enters manual mode **and** cancels any response in progress. |
| `resume_and_respond` | *(none)* | Shortcut: restores automatic mode **and** immediately replies. |
| `set_recording` | `{"enabled": true}` | Sets whether the session audio recording is kept at the end of the chat. |
| `set_feature` | `{"feature": "backchannels"\|"turn_end"\|"misheard"\|"overlap"\|"state_lights", "on": false}` | Switches one of the chat type's shared features on or off for the rest of the chat (`websocket/harnesses/features/`). The features a chat type has are the keys of `state.features` (section 3.6); any other name, or a chat type with none, is rejected. So is every `set_feature` in a chat that runs as a study session's step (Step 6 of section 1): its switches hold for the whole chat. |
| `set_prop` | `{"level": "none"\|"shown"\|"used"}` | Sets the level of the avatar's prop for the rest of the chat (`websocket/harnesses/features/props/`): `none` is no prop at all, `shown` is a prop the avatar holds or has out and never uses (it doesn't raise it, read it, or look at it), and `used` is a prop it also uses as the turn goes. `map_task`, `cooperative_planning`, and `negotiation` take all three. `speech_elicitation`, whose avatar has no prop, takes only `none`. Any other level is rejected, and so is the command for a chat type without the setting (its `state.prop` is `""`, section 3.6), and in a chat that runs as a study session's step: its level holds for the whole chat. Set partway through a chat, the prop goes at once to where the new level leaves it. |
| `get_control_state` | *(none)* | No-op that just returns current state in the ack. Useful as a "where am I?" probe after reconnecting. |
| `end_chat` | *(none)* | Ends the chat normally, once the command's ack has gone out. From an admin listener, the primary client is sent `chat_ended` (section 3.7) and the socket closes with `1000`: this is how a researcher ends a participant's chat. From the primary client itself it does what the `end_chat` message does (section 2.4), after an ack. |

**Every state-setting command requires an explicit value.** There is no "omit the body to
toggle" behavior -- a missing, malformed, or out-of-vocabulary body is rejected with
`ok: false` and a message naming the values it accepts. If you want to toggle, read the
current value from `state` (section 3.6) and send the opposite:

```json
{"type": "command", "data": {"id": "c-12", "name": "set_response_mode", "data": {"mode": "manual"}}}
```

> **`robot_action` caveat:** sending this command does not make the robot do anything by
> itself. It validates the body, then relays a `robot_action` message back out to the
> primary client -- i.e. back to you. It is really an admin-page affordance (the admin
> clicks a button, the listener relays it through the control group, the robot receives it).
> A robot generally has no reason to send this to itself.

### 2.4 `end_chat`

```json
{"type": "end_chat"}
```

Closes the socket with code `1000` and runs the full session teardown (flush staged text,
finalize/discard the recording, close the `ChatSession` row, run post-chat analysis when the
participant's switch for it is on). There is no body. A task chat type first sends its
`task_reveal` (`HARNESS_PROTOCOL.md` §14); otherwise there is no response -- the socket
simply closes. A client that wants the reveal waits for the backend's close instead of
closing the socket itself. Simply dropping the TCP connection also works and runs the same
teardown (with no reveal), but sending `end_chat` is cleaner.

The session saves how the chat ended (`ChatSession.end_reason`): `client` for this message,
`task` for a chat that ended itself (section 3.7), `listener` when whoever monitors the chat
ended it, and `disconnected` for a connection that dropped or was replaced. A study session
counts a chat step as done only after one of the first three.

### 2.5 `tts_playback` (optional)

If your client speaks the response with its own TTS, you can report the real playback
boundaries so the assistant message gets accurate `start_ts` / `end_ts` in the database.

```json
{"type": "tts_playback", "data": {"responseId": 123, "state": "started"}}
{"type": "tts_playback", "data": {"responseId": 123, "state": "finished"}}
```

| Field | Type | Notes |
|---|---|---|
| `responseId` | integer | Must be the exact integer from the `llm_response` message. Booleans are explicitly rejected; strings are rejected. |
| `state` | string | `"started"`, `"finished"`, or `"cut_off"` (below, for clients that play backend TTS). |

Report each moment as it reaches the speakers, not as the audio is handed to them: Bluetooth
speakers can be a few tenths of a second behind. Report a reply's `finished` before the next
reply's `started`.

Do **not** send a timestamp -- all timing is stamped on the backend so everything shares one
clock. Skipping these messages entirely is fine and fully supported; it just means the
assistant messages have no audible-interval timing, and a chat type that times the user's
silence after a reply can only start timing it from the user's own speech.

This is worth wiring up on Buddy eventually, since it is the only way the backend learns how
long the robot actually spent speaking.

**`cut_off`: a reply whose audio stopped partway.** A client that plays the backend's TTS
(`audio_chunk`, section 3.8) sends a third state whenever it drops a reply's audio before
that audio has finished: on `cancel_audio`, or by itself (the web app's pause button). It
says how much of the reply reached the speakers:

```json
{"type": "tts_playback", "data": {"responseId": 123, "state": "cut_off", "heard_ms": 2840, "paused_ms": 620}}
```

| Field | Type | Notes |
|---|---|---|
| `heard_ms` | integer | How much of the reply's audio was heard, in milliseconds of that audio: gaps between chunks and time spent paused don't count. `0` for a reply dropped before any of it played. |
| `paused_ms` | integer | How long the reply's audio had been paused (`pause_audio`, section 3.8) when it was dropped; `0` if it was playing. The voice is taken to have stopped that long before the report arrived. |

Both are required with `cut_off`, as whole numbers from 0 to 3,600,000. A report without
them is dropped with a warning. Send one report for each reply dropped, and no `finished`
for it.

The report is a position in the reply's audio, not a sentence or word number, so it does not
depend on how the backend synthesized the reply. The backend works out the words heard from
it (`websocket/services/reply_cut_off.py`; an estimate, rounded down to whole words) and
makes every record match:

- The saved message keeps the words heard and ends in "—", the rest moves to
  `ChatMessage.unsaid`, and its `end_ts` is when the voice stopped.
- The LLM's view of the chat is trimmed the same way, and the next reply is generated knowing
  what the user never heard. A reply nobody heard any of leaves that view.
- A `reply_cut_off` frame (section 3.8) goes to every page showing the reply.
- The chat type's harness undoes what the reply never got to say
  (`websocket/harnesses/README.md`, "A reply that was cut off").

A reply with two or fewer words left counts as said in full, and is recorded as `finished`.

After the backend itself cancels a reply (`cancel_audio`), the next reply waits up to 1 second
for this report. If none comes, the reply stays as it was saved, whole. A reply none of whose
audio was sent is recorded as unheard by the backend, with no report. A report for a reply
that is not being tracked (it finished, or was reported already) is dropped with a warning.

Only replies the backend speaks are tracked, so a client with its own TTS has nothing to
report: its replies stay as saved, and a `cut_off` from it is dropped.

### 2.6 `audio_data` and `overlapped_speech` (not used by Buddy)

`audio_data` carries one small base64 PCM chunk for backend STT. The format is strictly
validated in `processing/audio.py:68-106` and rejected outright on mismatch: 16,000 Hz, 1
channel, 16 bits per sample, `"pcm_s16le"`, and at most 1,400,000 base64 characters per
chunk.

*When* these chunks are sent matters as much as their format. See section 4.1.

```json
{
  "type"         : "audio_data",
  "data"         : "<base64 PCM>",
  "sampleRate"   : 16000,
  "channels"     : 1,
  "bitsPerSample": 16,
  "encoding"     : "pcm_s16le"
}
```

The four format fields default to the expected values if omitted, so a client that only
sends `data` still works -- but only if it really is 16 kHz mono s16le.

`overlapped_speech` (`{"type": "overlapped_speech"}`) just increments a counter and is not
currently used for anything. The overlap feature (section 3.8) does not need it: the backend
recognizes speech over its own reply from the audio stream.

### 2.7 `ping` (optional)

Times the round trip to the backend. Send a timestamp from your own clock; the backend echoes
it straight back in a `pong`, with its own Unix time in seconds:

```json
{"type": "ping", "client_ts": 1789500000123}
{"type": "pong", "client_ts": 1789500000123, "server_ts": 1789500000.157}
```

The round trip is the time from sending a ping to receiving its `pong`, on your own clock
(`server_ts` comes from a clock yours doesn't share). A ping without a numeric `client_ts` is
dropped with a warning and gets no reply. The web app's chat page pings every 3 seconds in debug
mode (section 3.9), and the admin listener sends the same frame on its own socket.

<!-- -------------------------------------------------------------------------------- -->
<!-- Messages you receive                                                             -->
<!-- -------------------------------------------------------------------------------- -->
## 3. Messages the client RECEIVES (backend -> client)

| `type` | Buddy receives it? | Meaning |
|---|---|---|
| `robot_action`     | **Yes** | Emotion / animation to perform |
| `message`          | **Yes** | Echo of every committed message (user and assistant) |
| `llm_response`     | **Yes** | The assistant's spoken text + its `responseId` |
| `command_ack`      | **Yes** | Result of a command, plus full control state |
| `stream_status`    | **Yes** | STT stream went `"active"` / `"paused"` |
| `recording_status` | **Yes** | Recording toggle changed |
| `chat_ended`       | **Yes** | Sent right before the backend closes the socket |
| `user_utt`         | No (webapp only) | Backend STT transcript of the user |
| `audio_chunk`      | No (webapp only) | Streamed TTS audio |
| `cancel_audio`     | No (webapp only) | Discard buffered TTS audio |
| `pause_audio`, `resume_audio` | No (webapp only) | Hold the reply's audio where it is, then go on with it |
| `reply_cut_off`    | No (webapp only) | A reply's audio stopped partway: its text, trimmed to the words heard |
| `avatar_setup`, `avatar_plan`, `task_card`, `task_reveal` | No (harness chat types only) | Drive a capable avatar, show the participant's task card, and show them the rest of the task once the chat ends (`HARNESS_PROTOCOL.md`) |
| `pong`             | Only if you ping | Echo of your `ping` (section 2.7) |
| `reply_timing`, `control_state`, `voice_activity` | No (debug mode only) | How long each reply took, control state an admin's command changed, and each voice the voice detector hears start and stop (section 3.9) |

### 3.1 `robot_action` -- emotions and animations

`utils/groups.py`. There is exactly **one** shape, whether the action came from the LLM's own
mood or from an admin pressing a button:

```json
{
  "type": "robot_action",
  "data": {"kind": "emotion", "value": "Happy", "duration_ms": 3000}
}
```

| Field | Type | Notes |
|---|---|---|
| `kind` | string | `"emotion"` or `"animation"` -- always one of these two |
| `value` | string | The action label, trimmed at both ends but never re-cased |
| `duration_ms` | integer | Hint only; defaults to `3000`. Ignore it if your robot's behaviors have their own natural length |

**The difference between the two kinds is who owns the vocabulary:**

- **`emotion`** -- the label comes from the backend's vocabulary (below). **You map it onto
  whatever your robot can do.** This is the only kind the LLM sends automatically.
- **`animation`** -- the label is one of *your own* behavior names, sent by an admin who is
  driving your robot directly. Play it as-is.

**Emotion values.** The LLM is constrained to exactly this set
(`websocket/harnesses/avatar.py`, `ResponseMood`):

```text
Neutral | Grumpy | Happy | Love | Sad | Scared | Sick | Surprised | Thinking | Tired
```

An admin can send emotion labels **outside** this list if their control panel is configured
for your robot specifically -- e.g. Buddy has a good `Angry` face that we deliberately do not
let the LLM trigger on its own. So treat the list above as what arrives *automatically*, not
as an exhaustive set.

**Mapping is your responsibility.** The backend sends every interface the same vocabulary and
does not know what your robot can do. If you receive `Sick` and have no sick face, pick
something reasonable. **Never crash or go silent on an unrecognized value** -- fall back to a
neutral idle. Matching case-insensitively is a good idea.

To have the admin panel show buttons for your robot's real capabilities, see
`frontend/src/pages/admin/FRONTEND_CAPABILITIES.md`.

### 3.2 `message` -- committed message echo

The primary client is a member of its own session's broadcast room, so it receives an echo
of every message committed to the database -- both the user's and the assistant's
(`consumers.py` `_broadcast_room` -> `ch_events.forward_payload_to_client`). The admin
listener receives this identical frame.

```json
{"type": "message", "data": {"id": 4470, "role": "user",      "content": "I went to the garden.", "ts": 1757433512.481}}
{"type": "message", "data": {"id": 4471, "role": "assistant", "content": "That sounds lovely!",   "ts": 1757433514.902}}
```

| Field | Type | Notes |
|---|---|---|
| `id`   | integer | Database ID of the saved `ChatMessage`. An assistant message's `id` is the `responseId` of its `llm_response`, and the `response_id` of a later `reply_cut_off` |
| `role` | string | `"user"` or `"assistant"` |
| `content` | string | The persisted text |
| `ts`   | number | Unix epoch seconds (float) |
| `source` | string | Only on a backchannel, where it is `"backchannel"`: words the user said over the avatar's voice just to show they were listening ("mm-hm"). They are saved on their own, get no reply, and stay out of the LLM's view of the chat (section 3.8). Absent on every other message |

This is a **transcript feed**, useful if your client wants to display the conversation on a
screen. It is entirely optional to handle -- the webapp only counts these, for the numbers it
shows once a chat ends.

> **Important:** the assistant's response arrives **twice** -- once here as
> `message`/`role: "assistant"` and once as `llm_response`. **Speak on `llm_response`** and
> treat `message` as transcript/display only, or the robot will say everything twice. This
> is the single easiest mistake to make when writing a new client.

### 3.3 `llm_response` -- speak this

```json
{
  "type"      : "llm_response",
  "data"      : "That sounds lovely! What did you plant?",
  "time"      : 1757433514.902,
  "responseId": 4471
}
```

| Field | Type | Notes |
|---|---|---|
| `data` | string | The text to speak. A **plain string**, same as outbound `transcription`. |
| `time` | number | Backend timestamp, epoch seconds |
| `responseId` | integer | Database ID of the assistant `ChatMessage`. Quote this back in `tts_playback`. |

This message is only sent after the exchange is durably written to the database, so a
`responseId` you receive here is always valid.

### 3.4 Ordering of a single turn

For one user utterance, a Buddy-style client sees this sequence:

```text
1. robot_action    -> {"kind": "emotion", "value": "Happy", ...}   (mood, arrives FIRST)
2. message         -> {"role": "user",      "content": "..."}
3. message         -> {"role": "assistant", "content": "..."}
4. llm_response    -> {"data": "...", "responseId": 4471}
```

The mood arrives *before* the text because it is published as soon as the LLM returns,
while the text waits on the database commit. That ordering is deliberate: start the facial
expression / animation immediately, then speak when `llm_response` lands. The gap is small
but real.

Note that this ordering is not contractual in the sense of being enforced anywhere -- if a
future change reorders the commit, a robot that *requires* the mood first would break. Key
off `responseId` where you can, and treat `robot_action` as fire-and-forget.

### 3.5 `stream_status` and `recording_status`

```json
{"type": "stream_status", "data": {"status": "paused"}}
```

`status` is `"active"` or `"paused"`. Both the primary socket and the admin listener socket
receive this identical frame, so parsing code can be shared between a robot client and an
admin client.

`stream_status` only concerns backend STT, so it is informational for Buddy. It does fire
when the user says something like "let's take a break", which trips the pause intent -- so
it is a reasonable cue for an idle/sleeping animation. It also fires when the backend pauses
a web app chat nobody has used for 2 minutes (section 3.10).

```json
{"type": "recording_status", "data": {"enabled": true}}
```

Sent whenever a `set_recording` command is accepted, from either transport -- so the
robot will see this when an admin flips the toggle on the monitoring page.

### 3.6 `command_ack`

Every command you send produces exactly one of these, on the same socket
(`ws_events.py`). The ack body is built in `dispatch_command()`.

```json
{
  "type": "command_ack",
  "data": {
    "id"     : "c-12",
    "name"   : "repeat_last",
    "ok"     : true,
    "message": null,
    "state"  : {
      "listening"        : "active",
      "response_mode"    : "automatic",
      "recording_enabled": false,
      "features"         : {"backchannels": true, "turn_end": true, "misheard": true, "overlap": true, "state_lights": true},
      "prop"             : "used"
    }
  }
}
```

| Field | Type | Notes |
|---|---|---|
| `id` | string | Your `id` if you sent one, otherwise a server-generated UUID4 |
| `name` | string or null | Echo of a string command name; `null` if the name was missing or not a string |
| `ok` | boolean | `false` for unknown names, rejected bodies, and handler exceptions alike |
| `message` | string or null | `null` on success; a human-readable reason on failure |
| `state` | object | The **complete** control state after the command, always present -- even on failure |

The `state` object is the authoritative source for control state, and it is the only place a
primary client can read it -- `control_state` broadcasts go to admin listeners only (and to a
client in debug mode, section 3.9). Its five fields:

| Field | Values | Meaning |
|---|---|---|
| `listening` | `"active"` \| `"paused"` | Whether backend STT is consuming audio. Always matches the most recent `stream_status`. |
| `response_mode` | `"automatic"` \| `"manual"` | Whether a finalized utterance triggers a reply on its own |
| `recording_enabled` | boolean | Whether the session recording will be kept at the end of the chat |
| `features` | object of booleans | The chat type's shared features by name, each on or off (`{}` for a chat type without any). `set_feature` switches one |
| `prop` | `"none"` \| `"shown"` \| `"used"` \| `""` | The level the avatar's prop is set to: no prop, a prop that is shown and never used, or a prop in use (`""` for a chat type without the setting). `set_prop` sets it |

Since there is no toggle-on-omit, this is what you read before sending a state-setting command
if you want to flip something. Send `get_control_state` to resynchronize after a reconnect.

Five distinct failure modes all come back as `ok: false`, distinguishable by the
`message` text:

- Invalid correlation ID -> `"Command id must be a non-empty string no longer than 128 characters"`
- Missing/non-string name -> `"Command name must be a string"`
- Unknown command name -> `"Unknown command: <name>"`
- Rejected body (`CommandRejected`) -> e.g. `"'mode' must be one of: automatic, manual"`
- Handler raised -> `"Command failed: <ExceptionType>"`

Acks are **not** ordered relative to the work they describe. `reply_now` in particular acks
immediately while the actual response is still being coordinated in the background, so an
`ok: true` means "accepted", not "finished".

Each accepted `reply_now` is also persisted as a `ReplyNowEvent`, including its transport
receipt time, database creation time, command ID, origin (`primary_client` or
`admin_listener`), authenticated sender, response mode, and chat session. This includes
back-to-back commands even when no new finalized text is available.

### 3.7 `chat_ended`

```json
{"type": "chat_ended"}
```

Sent when the *user* ended the chat conversationally -- they said something like "goodbye"
and then confirmed. The backend sends the goodbye line as a normal `llm_response` first,
then (for a task chat type) its `task_reveal`, then `chat_ended`, and closes the socket with
code `1000`.

In `unguided` chats the intent phrases live in `websocket/harnesses/unguided/intents.py`;
`active_listening` chats recognize the same requests with the LLM. The flow is a two-step
confirmation: the first trigger gets `"Okay, are you sure that's all for our chat?"`, and
only an affirmative reply produces the goodbye plus close.

Activity chats (`chat_type=activity`, or `ws/chat/activity/`) do not use these phrases. They
send the same `chat_ended` frame, in the same order, when the activity's own closing flow
finishes. Map Task chats (`chat_type=map_task`) don't recognize them either, and never send
`chat_ended`.

The same frame is sent, with no goodbye line before it, when whoever monitors the chat ends
it: an admin listener's `end_chat` command (section 2.3), or a study session's researcher
skipping or restarting the step the chat runs as, or ending that session. A task chat type's
`task_reveal` still comes first, and the socket then closes with code `1000`.

It is sent as well when a web app chat ends because nobody used it for 5 minutes (section
3.10). Nothing comes before it, not even a task chat type's `task_reveal`, since the task
was never finished, and the socket then closes with code `1000`.

A robot should let the goodbye finish speaking before tearing down its UI, and should not
treat the subsequent close as an error.

### 3.8 Web-app-only messages

Buddy will never receive these, but for future interfaces:

```json
{"type": "user_utt", "data": "text the backend heard", "time": 1757433512.481}
```

```json
{
  "type": "audio_chunk",
  "data": {
    "b64"          : "<base64 PCM>",
    "responseId"   : 4471,
    "sampleRate"   : 24000,
    "channels"     : 1,
    "bitsPerSample": 16,
    "sequence"     : 0,
    "sentence"     : 1,
    "last"         : false
  }
}
```

```json
{"type": "cancel_audio"}
```

`cancel_audio` means a reply's audio was stopped partway: newer speech cancelled it, or the
user took the turn (below). The client drops any audio it has buffered but not yet played,
and reports each reply it dropped with `tts_playback` `cut_off` (section 2.5). A client that
drops a reply's audio by itself reports it the same way, and ignores any of that reply's
chunks that arrive afterwards. Note that `audio_chunk` carries its PCM format on
every chunk -- do not assume it matches the 16 kHz used for *inbound* microphone audio, since
TTS is synthesized at a different rate.

The backend synthesizes a response one sentence at a time and sends each sentence's chunks as
soon as they are ready, so chunks arrive in bursts, possibly with a pause between sentences.
Play each chunk as it arrives, right after the audio already queued. `sequence` counts across
the whole response, and only the response's final chunk has `"last": true`. `sentence` is the
1-based piece of the response the chunk's audio came from (a sentence shorter than 24
characters joins the next one); avatar plans time steps to it, and other clients can ignore it.

**Speech over a reply (the `overlap` feature).** In the chat types that have the feature, the
backend weighs what the user says while they hear a reply (`websocket/harnesses/README.md`,
"Shared features"), and may pause that reply's audio and go on with it:

```json
{"type": "pause_audio",  "data": {"responseId": 4471}}
{"type": "resume_audio", "data": {"responseId": 4471}}
```

- `pause_audio`: hold the named reply's audio exactly where it is, playing and queued alike,
  and keep accepting its chunks (they play after the resume). Ignore it when that reply has
  no audio left to hold: it already played to its end, or was dropped.
- `resume_audio`: go on from where the audio stopped. Ignore it when nothing is paused.

Every pause the backend starts, it ends: with `resume_audio` (also when the reply reports
`finished` because the pause arrived as its last audio played), or with `cancel_audio` when
the user takes the turn. Report a reply dropped while paused with its `paused_ms` (section
2.5). While a reply is paused the avatar is not speaking: the web app stops showing it as
`speaking`, and the steps of an avatar plan timed to the reply wait with it
(`HARNESS_PROTOCOL.md` §4.2).

```json
{"type": "reply_cut_off", "data": {"response_id": 4471, "content": "That sounds lovely! What did—"}}
```

`reply_cut_off` goes to the session's room (the primary client and the admin listeners) once
a cut-off is recorded. `content` is the reply as it is now saved: the words the user heard,
ending in "—" (just "—" when they heard none of it). Replace the text shown for that
reply with it. The `message` frame for the reply has already gone out with the whole text,
and is not sent again.

### 3.9 Debug-mode messages

A participant whose profile has debug mode on (`Profile.debug_mode`, switched on the admin
Participants page) gets three more messages, so the chat page can show what the backend is
doing. Each session that starts in debug mode is marked (`ChatSession.debug_mode`): its
features can be switched, and its prop's level set, partway through, so what ran may differ
from its `condition`.

`reply_timing` says how long one reply took, stage by stage, and what it ran with. It is
sent once the reply is saved, and again once the client reports that the reply's audio started
(`tts_playback`), now with `save_ms`, `tts_ms`, `avatar_until_ms`, and `delay_ms`; the later one
replaces the earlier. Admin listeners get the same frames for every session, and the record is
saved with the reply (`ChatMessage.timing`).

```json
{
  "type": "reply_timing",
  "data": {
    "response_id"     : 4471,
    "version"         : 2,
    "stt_ms"          : 1060,
    "final_ms"        : 1040,
    "wait_ms"         : 20,
    "wait_for"        : "",
    "trigger"         : "automatic",
    "dropped"         : 0,
    "generate_ms"     : 1360,
    "calls"           : [{"label": "check", "at_ms": 2, "ms": 612}, {"label": "reply", "at_ms": 3, "ms": 1340}],
    "hold_ms"         : null,
    "save_ms"         : 30,
    "tts_ms"          : 920,
    "avatar_until_ms" : null,
    "delay_ms"        : 3580,
    "voice"           : {
      "heard_ms"          : 110,
      "words_ms"          : 580,
      "final_ms"          : 840,
      "pauses"            : [{"at_ms": 1450, "ms": 620, "words": 4}],
      "signs"             : [{"kind": "pause", "at_ms": 2210, "talk_ms": -140}],
      "noise"             : 0,
      "noise_over_avatar" : 1,
      "no_voice"          : 0
    },
    "features"        : {"backchannels": true, "turn_end": true, "misheard": true, "overlap": true, "state_lights": true},
    "prop"            : "used"
  }
}
```

| Field | Type | Meaning |
|---|---|---|
| `response_id` | integer | The reply's `responseId` (`llm_response`) |
| `version` | integer | Which records these are. A saved record without it is from before December 2026: its words can be dated too late, which makes `stt_ms` and `delay_ms` too short or negative (below), and it lacks `final_ms`, `wait_ms`, `wait_for`, `trigger`, `dropped`, `save_ms`, and `avatar_until_ms` |
| `stt_ms` | integer or null | The user's last word ended -> the reply started: `final_ms` and `wait_ms` together (null without word timings: a text client, or a turn the avatar started itself) |
| `final_ms` | integer or null | The user's last word ended -> the final text of it arrived from speech recognition |
| `wait_ms` | integer or null | That final arrived -> the reply started. Usually close to 0 |
| `wait_for` | string | What the reply waited for: `"avatar"` (the user spoke over the avatar, so their words waited for it to finish), `"paused"` (listening was paused before the final came), `"manual"` (automatic replies were off), `"cut_off"` (the report of a reply that was cut off), or `""` (nothing) |
| `trigger` | string | What asked for the reply: `"automatic"` (a finished utterance), `"reply_now"`, or `"harness"` (a turn of the avatar's own) |
| `dropped` | integer | Replies to the same words dropped before this one, because the user went on talking |
| `generate_ms` | integer | The chat type worked the reply out, any hold included |
| `calls` | array | Each model call: its `label` (`check` is the reply check), when it started (`at_ms`, from the reply's start), and how long it took (`ms`). Calls can overlap, since the reply check runs beside the reply |
| `hold_ms` | integer or null | The reply gate held the reply this long while the user seemed mid-thought (null when it didn't) |
| `save_ms` | integer or null | The exchange saved, and the reply's text sent (null until then) |
| `tts_ms` | integer or null | The first sentence's speech synthesized (null until then, and when the backend doesn't speak) |
| `avatar_until_ms` | integer or null | The user's last word ended -> the avatar stopped saying its last reply, when they had spoken over it (null when it had already stopped). The silence the user heard is `delay_ms` less this |
| `delay_ms` | integer or null | The user's last word ended -> the client reported the reply's audio started (null until then, and without word timings) |
| `voice` | object or null | What the voice detector heard of the turn the reply answers, beside what Google heard (below). Null when the detector is off: in a study session's chat, and in one where it failed. A record saved before the detector ran has no `voice` |
| `features` | object of booleans | The chat type's shared features, as switched for this reply |
| `prop` | string | The level the avatar's prop was set to for this reply (section 3.6; `""` for a chat type without the setting). A reply saved before the setting existed has no `prop` in its saved record |

All times are milliseconds on the backend's clock. The word times come from the chat's audio
clock (`websocket/services/speech/audio_clock.py`), which dates a moment by when it was captured,
late by one network trip. The client's report arrives one trip after the audio started, so in
`delay_ms` the two trips cancel.

The voice detector only watches: nothing in the chat acts on it yet
(`websocket/services/speech/README.md`, "The voice detector"). Its voices are dated on the same
audio clock as the words. The turn runs from the voice the turn's first word was said in to the
voice its last word was, and every `at_ms` counts from when the first of those began.

| `voice` field | Type | Meaning |
|---|---|---|
| `heard_ms` | integer or null | The user's first voice of the turn began -> the detector was sure of it (null when no voice was heard under their words: a text client, or a turn the avatar started itself) |
| `words_ms` | integer or null | ...-> Google's first new words since then arrived, which is when the listening light comes on now |
| `final_ms` | integer or null | The turn's last voice ended -> Google's final text arrived (negative when the final came before the voice stopped) |
| `pauses` | array | Each pause between the turn's voices, in order: when it began (`at_ms`), how long it was (`ms`), and how many of the turn's words came before it (`words`). The detector tells apart only pauses of 320 ms or more |
| `signs` | array | Each sign of listening the avatar gave since the turn began: `kind` (`"pause"` at a pause in their speech, `"held"` while the reply gate held the reply), when (`at_ms`), and how long after it their voice went on (`talk_ms`: negative when it already had, null when it hadn't by the time the reply was saved) |
| `noise` | integer | Voices with no words in them since the last reply, while the avatar was quiet |
| `noise_over_avatar` | integer | ...while the avatar's voice played (its own voice in the microphone, or a word Google missed) |
| `no_voice` | integer | The turn's words with no voice under them (words Google may have made up from noise) |

`control_state` is the complete control state (section 3.6), sent when an admin's command
changes it, so a page showing the state stays current. The client's own commands still get
their state back in their acks.

```json
{"type": "control_state", "data": {"listening": "active", "response_mode": "automatic", "recording_enabled": false, "features": {"backchannels": false, "turn_end": true, "misheard": true, "overlap": true, "state_lights": true}, "prop": "shown"}}
```

`voice_activity` says the voice detector heard a voice start (`true`) or stop (`false`), so the
chat page can show it. A voice is heard about 0.1 s after it starts, and has stopped once 0.32 s
of it are quiet. Only the debug-mode client gets it, not the admin listeners.

```json
{"type": "voice_activity", "data": {"voice": true}}
```

### 3.10 Quiet chats (web app only)

A chat with `use_backend_STT` on (the web app's) pauses, then ends, on its own once nobody
uses it, so a forgotten tab neither streams silence to speech recognition nor stays open for
hours. Each of these counts as using it, and starts both clocks over:

- new words from the user: a final, or an interim that adds to the words so far;
- a `tts_playback` report: the avatar's voice started, finished, or was cut off;
- any command except `get_control_state`, from the client or an admin listener.

Audio frames, pings, and `avatar_feedback` don't count.

| Unused for | What happens |
|---|---|
| 2 minutes, while listening | Listening pauses, as with `set_listening` `{"state": "paused"}`: the client and the listeners get `stream_status` `"paused"`, and the web app stops its microphone. `set_listening` `{"state": "active"}` resumes it, as after any pause |
| 5 minutes, paused or not | The chat ends: `chat_ended` with no `task_reveal` before it, then the close with code `1000`. The session records the end as `idle`, which isn't a normal end: a study step's chat that ended this way offers the participant another try |

Robot clients have neither limit, including QT, whose audio the backend also recognizes.
The limits are `CHAT_IDLE_PAUSE_SEC` and `CHAT_IDLE_END_SEC` in
`consumers/processing/idle.py`.

<!-- -------------------------------------------------------------------------------- -->
<!-- Minimal client                                                                   -->
<!-- -------------------------------------------------------------------------------- -->
## 4. Minimal client outline

The complete set of behaviors a text-only robot client needs:

```text
# --------------------------------------------------------------------------------
# Setup
# --------------------------------------------------------------------------------
POST https://<host>/api/token/ with username + password -> access token
open wss://<host>/ws/chat/?token=<access>&source=buddyrobot

# --------------------------------------------------------------------------------
# When the user finishes speaking
# --------------------------------------------------------------------------------
send {"type": "transcription", "data": <asr text>, "time": <epoch seconds>}
     (no reply_now needed -- buddyrobot has auto-reply enabled)

# --------------------------------------------------------------------------------
# On every inbound message
# --------------------------------------------------------------------------------
switch on msg["type"]:

    "robot_action"     -> if msg.data.kind == "emotion":
                              map msg.data.value onto your own faces
                              (unknown value -> neutral idle, never a crash)
                          if msg.data.kind == "animation":
                              play msg.data.value directly -- it is your own name

    "llm_response"     -> speak msg.data with on-board TTS
                          remember msg.responseId
                          optionally: send tts_playback started / finished

    "message"          -> transcript/display only -- do NOT speak this

    "chat_ended"       -> finish speaking, then let the socket close

    "command_ack"      -> match msg.data.id to your request
                          read msg.data.state for the current control state

    "stream_status"    -> msg.data.status is "active" | "paused"
    "recording_status" -> msg.data.enabled is a bool

    anything else      -> ignore safely

# --------------------------------------------------------------------------------
# Shutdown
# --------------------------------------------------------------------------------
send {"type": "end_chat"}   (or just close the socket)
```

### 4.1 Audio client in manual mode (QT robot)

The outline above is for a text-only client with automatic replies. A robot that sends
microphone audio and decides for itself when the assistant should answer -- on QT, when
the user presses the button -- uses the same messages in a different loop:

```text
# --------------------------------------------------------------------------------
# Setup
# --------------------------------------------------------------------------------
open wss://<host>/ws/chat/?token=<access>&source=qtrobot
     (qtrobot starts in response_mode "manual")

# --------------------------------------------------------------------------------
# The whole time the robot is listening
# --------------------------------------------------------------------------------
send {"type": "audio_data", "data": <base64 PCM chunk>}
     one small chunk at a time, as it is captured -- silence included

# --------------------------------------------------------------------------------
# When the user presses the button
# --------------------------------------------------------------------------------
send {"type": "command", "data": {"id": <your id>, "name": "reply_now"}}
     keep streaming audio; there is nothing to wait for first

# --------------------------------------------------------------------------------
# Afterwards
# --------------------------------------------------------------------------------
"command_ack"   -> the request was accepted (a reply does not exist yet)
"llm_response"  -> speak msg.data, then go back to listening
```

Every other inbound message is handled exactly as in the outline above.

**What `manual` means.** The backend keeps transcribing and staging everything it hears,
but never answers on its own. Each `reply_now` turns all the speech staged since the last
reply into one user turn and answers it. No other message is needed between turns.

**What `reply_now` does** (`websocket/services/chatHelpers.py`, `_coordinate_reply_now`):

1. The moment the command arrives, it makes speech recognition finish everything it has
   heard so far, without waiting for the user to pause, and waits for those final results
   (at most 2 seconds). Pressing the button right after the last word is fine; that word
   is part of the reply.
2. It answers from everything finalized by then. Audio that arrives after the command, and
   speech during generation, does not cancel the reply; it is kept for the next turn.
3. If nothing has been said since the last reply, it gives up **silently**. The ack already
   said `ok: true`, and no `llm_response` follows. Use a timeout of your own and return to
   listening.

The only wait the backend adds before the LLM call starts is recognition finishing,
typically a few hundred milliseconds.

A second `reply_now` sent before the first reply arrives replaces the first.

**Rules for the audio stream.** Step 1 only works if these hold:

- **Send audio and commands on the same socket.** Audio sent before `reply_now` is part of
  the turn because a WebSocket keeps frames in order. Do not hold `reply_now` back to wait
  for or flush your own audio; send it the moment the user asks.
- **Send audio as it is captured.** Use small chunks (the web app sends 64 ms at a time) for
  the whole time the robot is listening. A chunk still being captured when the button is
  pressed arrives after the command and counts toward the next turn, so keep chunks small.
  Do **not** buffer the user's speech and send it all when the button is pressed. A burst
  has to be recognized from scratch inside the 2-second limit in step 1, so the end of a
  long turn misses the limit and arrives a turn late. Word timestamps and the session
  recording also assume audio arrives in real time.
- **Keep streaming after the button press.** Nothing needs to stop when the user presses
  the button. Pause only when the robot starts speaking (next rule).
- **Do not simply stop sending.** Word timestamps and the session recording both assume the
  audio is continuous while listening is `active`. If the robot has to stop for a while --
  for example while it is speaking, so that it does not transcribe its own voice -- send
  `set_listening` with `{"state": "paused"}` first, and `{"state": "active"}` when it
  resumes.
- **You will not receive `user_utt`.** The user's words arrive as a `message` frame once
  the exchange is committed (section 3.2).

<!-- -------------------------------------------------------------------------------- -->
<!-- Gotchas                                                                          -->
<!-- -------------------------------------------------------------------------------- -->
## 5. Gotchas checklist

Things most likely to trip up a new client:

1. **The assistant's text arrives twice** -- as `message` and as `llm_response`. Speak only
   on `llm_response`, or the robot says everything twice. (Section 3.2)
2. **`transcription.data` is a string, `command.data` is an object.** Easy to mix up.
3. **There is no toggle-on-omit.** Every state-setting command needs an explicit body; a
   missing or out-of-vocabulary value is rejected with `ok: false`. Read `state` from an ack
   and send the opposite value if you want to flip something. (Sections 2.3, 3.6)
4. **You map emotions, the backend does not.** An unrecognized `value` must fall back to a
   neutral idle rather than crashing or going silent. Admins can also send emotion labels
   outside the LLM's 10. (Section 3.1)
5. **Invalid messages are dropped silently.** A too-long, empty, or wrongly-typed
   `transcription` produces a backend log line and nothing else -- no error comes back over
   the socket. If the robot seems ignored, check the backend logs first. (Commands are the
   exception: those always ack.)
6. **`source` must be exactly `buddyrobot`.** Any other spelling closes the socket with
   `4002`.
7. **A user can have only one primary chat connection.** Once a new primary connection is
   fully initialized, the server closes any older one with code `4004`. The replaced client
   must stop recording/speaking and treat that close as a session takeover, not a network retry.
8. **Consecutive `transcription` messages merge into one turn** and cancel an in-flight
   automatic response. They do not cancel a response explicitly requested with `reply_now`.
9. **`control_state` never reaches a primary client.** It broadcasts to admin listeners only.
   Read control state from the `state` field of your own `command_ack`s. (Section 3.6)
10. **Only the primary chat socket is described here.** Every chat type, including the
    older `ws/chat/activity/` route, uses this exact same protocol with a different chat
    type behind it, so a client written to this document works against all of them.
11. **Audio must be streamed as it is captured, never sent in one burst.** Holding the
    user's speech back until a reply is wanted pushes the end of long turns into the next
    reply and breaks word timestamps. Send `reply_now` on the same socket as the audio, the
    moment the user asks; there is nothing to wait for first. (Section 4.1)
12. **`reply_now` can end in silence.** If nothing was heard, the ack is still `ok: true`
    and no `llm_response` follows. Do not wait for one forever. (Section 4.1)
13. **A saved reply's text can change once.** A reply whose audio is cut off is trimmed to
    the words the user heard, and a `reply_cut_off` frame carries the new text. This only
    happens to replies the backend speaks. (Sections 2.5, 3.8)

<!-- -------------------------------------------------------------------------------- -->
<!-- Source map                                                                       -->
<!-- -------------------------------------------------------------------------------- -->
## 6. Where each shape is defined

| What | File |
|---|---|
| Auth, `source`, chat-type, and `study_step` parsing; allowed sources | `chat_app/services/middleware.py` |
| JWT endpoints and lifetimes | `chat_app/api/router.py`, `backend/settings.py` |
| WebSocket routes | `chat_app/websocket/routing.py` |
| Connect/disconnect, source config | `websocket/consumers/consumers.py` |
| Chat types, with their conditions and variants | `websocket/harnesses/registry.py` |
| Inbound type routing, `transcription`, command envelope | `consumers/handlers/ws_events.py` |
| Listener-originated commands and acks | `consumers/handlers/ch_events.py` |
| Command vocabulary, ack body, control state | `consumers/processing/commands.py` |
| `robot_action` payload construction | `consumers/utils/groups.py` |
| `message` broadcast shape, and a backchannel's `source` | `consumers/processing/messages.py` |
| `llm_response`, `cancel_audio`, `user_utt` | `websocket/services/chatHelpers.py` |
| `pause_audio`, `resume_audio`, and what counts as speech over a reply | `websocket/harnesses/features/overlap/` |
| `reply_cut_off`, and the words heard from a `cut_off` report | `websocket/services/reply_cut_off.py` |
| `chat_ended`, `task_reveal`, the normal close, and how a chat's end is saved | `consumers/consumers.py` (`end_chat`); each chat type's reveal is its harness's `reveal_view` (`websocket/harnesses/`) |
| The `end_chat` command | `consumers/processing/commands.py`; the chat ends after its ack, in `consumers/handlers/ws_events.py` and `ch_events.py` |
| `study_step`: which chat a study account may open, and what its step supplies | `chat_app/services/study/sessions.py` (`StudyService.chat_for`) |
| `reply_now` coordination and wait times | `websocket/services/chatHelpers.py` |
| `reply_now` recognition flush | `websocket/services/speech/stt/speechProvider.py` |
| `stream_status` | `consumers/processing/stream.py` |
| Pausing and ending a quiet chat, and what counts as using it | `consumers/processing/idle.py`; the hooks that note use are in `speech.py`, `playback.py`, and `commands.py` beside it |
| `tts_playback` validation | `consumers/processing/playback.py` |
| `audio_data` validation | `consumers/processing/audio.py` |
| `audio_chunk` | `websocket/services/speech/tts/tts_streaming.py` |
| `ping` and `pong` | `consumers/handlers/ws_events.py` |
| `set_feature` and the shared features (`features` in the control state) | `consumers/processing/commands.py`, `websocket/harnesses/features/` |
| `set_prop` and the prop's levels (`prop` in the control state) | `consumers/processing/commands.py`, `websocket/harnesses/features/props/setting.py` (each chat type's levels: its harness's `PROP_LEVELS`) |
| `reply_timing` | `websocket/services/reply_timing.py` (model calls and holds: `chat_app/services/step_timing.py`; `voice`: `websocket/services/speech/voice_activity.py`) |
| `voice_activity` | `websocket/services/speech/voice_activity.py` |
| Debug mode (`control_state` to the client, the session's mark) | `consumers/handlers/ch_events.py`, `chat_app/services/db_services.py` |
| Mood vocabulary (`ResponseMood`) and mood send | `websocket/harnesses/avatar.py` |
| End/pause intent phrases | `websocket/harnesses/unguided/intents.py` |
| Admin action buttons per frontend | `frontend/src/pages/admin/FRONTEND_CAPABILITIES.md` |
