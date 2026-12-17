# Chat WebSocket Consumers

Code in the `consumers/` directory handles all live WebSocket connections used by a chat. Here we connect frontend transports to shared audio, transcription, command, response, persistence, and biomarker behavior while keeping frontend-specific (webapp vs. robot vs. other) decisions out of those pipelines.

This `README` covers the primary chat consumer and the admin listener. What differs between chat types (unguided, active listening, the activity) lives in each chat type's harness instead, in `../harnesses/` (see its `README.md`); the consumer only builds the harness and asks it for each reply.

> **Looking for the primary-client wire format?** [`CLIENT_PROTOCOL.md`](./CLIENT_PROTOCOL.md)
> is the contract used by the web chat, mobile clients, and physical robots. It also defines
> the command and acknowledgement shapes shared with the admin listener. Listener-only
> initialization, history, biomarker, and ping/pong frames remain an internal admin-UI API.

<!-- -------------------------------------------------------------------------------- -->
<!-- WebSocket Endpoints                                                              -->
<!-- -------------------------------------------------------------------------------- -->
## WebSocket Endpoints

The routes are defined in `backend/chat_app/websocket/routing.py`:

| Endpoint | Consumer | Purpose |
|---|---|---|
| `ws/chat/`                     | `ChatConsumer`         | Primary web app or robot chat connection (`chat_type` picks the chat type) |
| `ws/chat/activity/`            | `ChatConsumer`         | Older route that always runs the `activity` chat type |
| `ws/chat/<session_id>/listen/` | `ChatListenerConsumer` | Admin monitoring and control connection |

The primary consumer owns the live chat session. Listener consumers observe that
session through Channels groups and can relay canonical commands to the primary.

<!-- -------------------------------------------------------------------------------- -->
<!-- Directory Responsibilities                                                       -->
<!-- -------------------------------------------------------------------------------- -->
## Directory Responsibilities

```diff
+consumers/
 ├── CLIENT_PROTOCOL.md
 │   What every primary client sends and receives.
 ├── HARNESS_PROTOCOL.md
 │   The extra frames only some chat types use: avatar setups, plans, feedback, and task cards.
 │
+├── consumers.py
 │   Primary connection lifecycle, per-session state, Channels event methods,
 │   group broadcasts, and response-task entry points.
 │
+├── chat_listener.py
 │   Listener connection lifecycle, initial database state, live monitoring, and
 │   command relay into the primary consumer's control group.
 │
+├── handlers/
+│   ├── ws_events.py
 │   │   Validates and routes JSON received from the primary frontend WebSocket.
+│   └── ch_events.py
 │       Adapts internal Channels events, including listener commands and targeted acks.
 │
+├── processing/
+│   ├── audio.py
 │   │   Validates and ingests small audio chunk payloads.
+│   ├── messages.py
 │   │   Commits messages to the database, updates LLM context, and broadcasts them.
 │   │   Saves a sign of listening said over the avatar's voice on its own (a backchannel).
+│   ├── playback.py
 │   │   Validates optional assistant playback timestamps from primary frontends, and
 │   │   the report of a reply whose audio was cut off partway.
+│   ├── avatar_feedback.py
 │   │   Validates and logs what a capable avatar's client reports about each plan.
+│   ├── commands.py
 │   │   Defines canonical commands, applies their behavior, and builds ack bodies.
+│   ├── idle.py
 │   │   Pauses a web app chat nobody uses, then ends it, from the signs of use that
 │   │   `speech.py`, `playback.py`, and `commands.py` note.
+│   ├── speech.py
 │   │   Hands each interim and final result to reply cancellation and the chat type's harness
 │   │   (a harness weighing speech over its reply decides for itself what stops that reply).
+│   └── stream.py
 │       Starts/stops backend STT and publishes the confirmed listening state.
 │
+└── utils/
     Group membership, listener payload formatting, connection logging, and initial
     listener database data.
```

Related code outside this directory:

- `harnesses/` holds what differs between chat types: each one's replies, prompts, LLM
  clients, dialogue state, and cues (which hear every stage of a turn).
- `services/chatHelpers.py` coordinates staged utterances, cancellation, LLM responses,
  response commits, and TTS.
- `services/chat_state.py` keeps staged transcript text and word timestamps together.
- `services/reply_timing.py` times each reply's stages (with the model calls and holds
  `chat_app/services/step_timing.py` collects), saves the record with the reply, and sends
  it to listeners and debug-mode clients.
- `services/reply_cut_off.py` tracks each reply the backend speaks. When its audio is cut
  off partway, it trims the saved message, the LLM context, and the pages showing the
  reply to the words the user heard, and tells the harness.
- `services/speech/stt/` owns the ordered audio queue, Google stream, audio barriers,
  and interim-progress tracking.
- `services/speech/audio_clock.py` says when each moment of the user's audio was captured.
  The words, the recording, and the biomarkers all take their times from it.
- `services/speech/voice_activity.py` hears the same audio and says when the user's voice starts
  and stops. It only watches: each reply's timing saves what it heard of the turn.
- `services/speech/tts/` synthesizes and streams assistant speech.
- `services/session_audio_storage.py` owns local/GCS persistence and playback URLs.
- `biomarkers/callbacks.py` runs biomarker follow-up work after a user message commits.
- `services/db_services.py` contains synchronous transactional database operations and
  asynchronous session-closing analysis.

<!-- -------------------------------------------------------------------------------- -->
<!-- Primary Connection Lifecycle                                                     -->
<!-- -------------------------------------------------------------------------------- -->
## Primary Connection Lifecycle

`ChatConsumer.connect()` performs the following sequence:

1. Initialize response, task, and connection state before accepting the socket.
2. Authenticate the user and identify the frontend source.
3. Check the client's starting setup (`avatar` and `subtitles`), then ask
   `StudyService.chat_for` whether the chat runs as a study session's step (`study_step`). A
   step supplies the chat type, condition, variant, feature switches, prop level, and
   language in place of the client's own, and a study account can open no other chat
   (`services/study/README.md`). Then read the profile's language and build the harness for
   the `chat_type`, `condition`, and `variant`, and for the avatar the client shows (the
   step's own when it fixes one), which a chat type can fit its avatar's prop to. Anything
   refused closes with `4005`. The harness carries the language the whole chat runs in
   (`self.language`): the profile's when the chat type has it, and US English otherwise.
4. Select source-dependent STT, TTS, and automatic-response settings.
5. Close stale active sessions, then create the new active `ChatSession`, recording its chat
   type, condition, and variant, and whether the profile's `debug_mode` switch is on (a
   debug-mode client also gets each reply's timing, and control state an admin changes). A
   task chat's `ChatRun` also records the shared features it starts with, the starting
   setup, and the language the chat runs in. A study step's chat always records a run, which
   names the step, and never starts in debug mode.
6. Build the bounded in-memory `context_buffer` used for LLM calls.
7. Join the session room and control Channels groups.
8. Create the `SpeechToTextProvider` for the chat's language, the voice detector (off in a study
   session's chat), the incremental recorder, and the rolling biomarker buffer, and read the
   profile's `save_audio_by_default` and `run_biomarkers` settings (biomarkers also need a
   language their models can score).
9. Claim the user's primary connection, then start the harness (`harness.start()`).
10. Start the idle timer for a web app chat (`processing/idle.py`). Once nobody has used the
    chat for 2 minutes, listening pauses as the Pause button pauses it; after 5 minutes,
    paused or not, the chat ends with the `idle` reason (`CLIENT_PROTOCOL.md` §3.10). New
    words from the user, a `tts_playback` report, and any command but `get_control_state`
    each count as using it.

The consumer instance is the owner of per-connection mutable state. Processing modules
operate on that state but do not create a parallel session object.

<!-- -------------------------------------------------------------------------------- -->
<!-- Primary WebSocket Message Routing                                                -->
<!-- -------------------------------------------------------------------------------- -->
## Primary WebSocket Message Routing

Every decoded primary-client message follows this entry path:

```text
Frontend JSON
    -> ChatConsumer.receive_json()
    -> handlers.ws_events.handle_receive_json()
```

`ws_events.py` routes by the top-level `type` field:

| Type | Destination | Purpose |
|---|---|---|
| `audio_data` | `processing.audio.ingest_audio_payload` | Ingest one small PCM audio chunk |
| `transcription` | `processing.speech.handle_final`, then `ChatHandler.stage_and_schedule` | Let the harness hear direct frontend text, then stage it |
| `command` | `processing.commands.dispatch_command` | Execute a canonical control command |
| `tts_playback` | `processing.playback.handle_playback_event` | Store optional assistant playback timing (a "started" report completes the reply's timing), or record a reply cut off partway (`cut_off`) |
| `overlapped_speech` | `ws_events.handle_overlap` | Track a frontend overlap notification |
| `ping` | `ws_events.handle_ping` | Echo the client's timestamp in a `pong`, so it can time the round trip |
| `end_chat` | `ChatConsumer.end_chat` | Save how the chat ended (`client`), send the chat type's reveal (`task_reveal`, if it has one), then close the primary socket and session |

The router handles transport validation. Downstream processing functions receive
normalized values or a validated payload rather than owning WebSocket dispatch.

<!-- -------------------------------------------------------------------------------- -->
<!-- Audio and STT Flow                                                               -->
<!-- -------------------------------------------------------------------------------- -->
## Audio and STT Flow

An `audio_data` payload represents one small chunk, not a complete spoken message:

```text
Primary frontend
    -> ws_events
    -> processing.audio.ingest_audio_payload()
       ├── validate sample rate and base64 data
       ├── append bytes to the ordered STT audio queue (counted on the chat's audio clock)
       ├── write accepted user bytes to the incremental temporary WAV
       ├── hand them to the voice detector, which only watches
       └── append a copy to the rolling biomarker buffer, with where it starts in the audio
    -> SpeechToTextProvider
    -> Google streaming STT
```

A client records from the moment the user presses Start, but a connection handles one frame
at a time, so every chunk sent while `connect()` runs waits for it to finish. No time may
come from when a chunk was handled. Google gives a word's time as a position in the audio,
and the audio clock turns a position into when that audio was captured
(`../services/speech/README.md`, "The audio clock").

Google results have two paths:

- Interim results are never staged as user text. Each one goes to
  `processing.speech.handle_interim()` on the main event loop. The progress tracker
  compares transcript and timing progress; only genuinely advancing speech cancels a
  pending response, and then the chat type's harness hears the interim.
- Final results include finalized text and, when available, word timestamps. The harness
  hears each one first (`processing.speech.handle_final()`), queued in order with the
  interims, and then it is scheduled onto the main event loop through
  `ChatHandler.stage_and_schedule()`.

A direct frontend `transcription` reaches the same two steps without Google word
timestamps. Both paths therefore share accumulation and trigger-aware cancellation behavior:
continued speech cancels automatic responses, but not an accepted `reply_now` response.
`../harnesses/README.md` lists every turn event a harness hears.

<!-- -------------------------------------------------------------------------------- -->
<!-- Session Recording                                                                -->
<!-- -------------------------------------------------------------------------------- -->
## Session Recording

`SessionAudioRecorder` writes every accepted user PCM chunk directly to a temporary
16 kHz, signed 16-bit little-endian mono WAV file. The web frontend advertises this 
format on every chunk; older robot payloads that omit format fields should still use
those defaults. It does this even while the final save state is disabled, so an admin
user can enable recording partway through a chat and still retain the whole session. 
Explicit listening pauses are represented as silence when audio resumes (e.g., when a
user pauses the chat and we stop streaming audio from them while we wait).

The recording starts when its first sample was captured (`SessionAudio.started_at`), on the
same audio clock the words are dated on, so playback finds each word where it was said.

On disconnect, the final recording toggle determines the outcome:
- Disabled: close and delete the temporary WAV file.
- Enabled: finalize the WAV file, move it to local storage or upload it to GCS, then 
           attach a one-to-one `SessionAudio` metadata row to the `ChatSession`.

Assistant TTS bytes are not added to this WAV. Instead, each outbound `llm_response`
and `audio_chunk` includes the persisted assistant message's `responseId`, and a frontend may
optionally report actual playback boundaries back with a `tts_playback` message (see
[`CLIENT_PROTOCOL.md`](./CLIENT_PROTOCOL.md) for its shape).

Missing playback events are valid, which keeps text-only robot frontends compatible. Accepted
events fill the assistant message's normal `start_ts` and `end_ts` audible interval. For
messages with word timing, those same fields are derived from the earliest and latest
associated `ChatWord` rows. A "started" event also adds the delay the user heard to the
reply's timing record (`ChatMessage.timing`, `services/reply_timing.py`), which is saved
and sent again (`reply_timing`, `CLIENT_PROTOCOL.md` §3.9). Both use the moment the event
arrived, taken before its database save, which can wait.

A client that plays the backend's TTS also reports a reply whose audio it dropped partway
(`"state": "cut_off"`, with how much of the reply's audio was heard). A reply is saved
before its audio goes out, so `services/reply_cut_off.py` then corrects every record: the
saved message keeps the words heard and ends in "—", the rest moves to
`ChatMessage.unsaid`, `end_ts` is when the voice stopped, the `context_buffer` entry is
trimmed the same way (or removed when the user heard none of it), the room gets a
`reply_cut_off` frame, and the harness hears `on_reply_cut_off`. A reply with two or fewer
words left is recorded as finished instead. See `../harnesses/README.md`, "A reply that
was cut off".

<!-- -------------------------------------------------------------------------------- -->
<!-- Staged Text and Automatic Responses                                              -->
<!-- -------------------------------------------------------------------------------- -->
## Staged Text and Automatic Responses

`ChatHandler.stage_and_schedule()` appends each finalized utterance to the consumer's
`StagedUtteranceBuffer`. Text and Google word timestamps stay together in one staged
record.

When automatic responses are enabled, ChatHandler starts a cancellable response attempt:

```text
Finalized utterance
    -> staged snapshot
    -> the chat type's harness (`harness.generate`)
    -> atomic message exchange commit
    -> primary and listener text delivery
    -> optional TTS
```

New meaningful speech cancels an outdated attempt. Its staged snapshot is not consumed,
so a later retry includes both the earlier text and the continuation. Once response
generation succeeds, the commit is shielded from cancellation so database and in-memory
state cannot be left half-updated.

Nothing new starts while listening is paused. Google returns the last finals for audio
sent before a pause just after it, and a reply to them then would go unheard, so they
stay staged. When `set_listening` resumes listening, `ChatHandler.answer_staged()`
answers them, unless the chat is in manual mode or another reply owns the turn.

A chat type's harness can weigh what the user says over the reply they are hearing
(`../harnesses/README.md`, "Speech over a reply"). The pipeline asks it two questions, and
the defaults leave everything above unchanged:

- `harness.weighs_speech()`, as each interim arrives (`processing/speech.py`). While it is
  true the interim doesn't cancel the reply being heard; the harness stops that reply itself
  when the user takes the turn (`ChatConsumer.cut_off_reply`).
- `harness.route_speech(text)`, as each finished utterance is staged. `"reply"` is the path
  above. `"hold"` stages the words and starts nothing: the harness asks for their reply once
  its own has played (`answer_staged()`). `"backchannel"` saves a sign of listening on its
  own (`commit_backchannel`), with no reply.

Each reply attempt starts by waiting for the cut-off record of a reply the backend has just
cut off (`settle_cut_off`, at most 1 s), so it reads the conversation as the user heard it.

<!-- -------------------------------------------------------------------------------- -->
<!-- Chat Types and Intent Detection                                                  -->
<!-- -------------------------------------------------------------------------------- -->
## Chat Types and Intent Detection

`ChatHandler` asks the connection's harness for every reply (`harness.generate`) and
applies the `ResponseOutcome` it returns the same way for every chat type. A reply's
state change, listening pause, and close happen only once its exchange is saved
(`harness.committed` takes the state), so a reply cancelled by newer speech changes
nothing. See `../harnesses/README.md` for the chat types and how to add one.

The `unguided` chat type (the default) checks each user turn for spoken end-chat and
pause requests with regular expressions (`harnesses/unguided/intents.py`) before calling
the LLM. A match returns a scripted reply instead. Its pause goes through the shared
`processing.stream.set_streaming_active()` operation, like every other pause.

The `active_listening` chat type responds with two calls: the first performs a
structured turn assessment, which is where we check for "user intent" regarding things
such as pausing or ending the chat. After the first stage model finishes, we use it to
add additional context for a second model call which generates the actual spoken
response to the user. See `harnesses/active_listening/README.md` for more information.
The `activity` chat type skips these intents and ends through its own closing flow.

<!-- -------------------------------------------------------------------------------- -->
<!-- `reply_now` Audio Barrier                                                        -->
<!-- -------------------------------------------------------------------------------- -->
## `reply_now` Audio Barrier

The `reply_now` command is accepted immediately, but response generation is coordinated
in the background (`ChatHandler._coordinate_reply_now`):

1. `ChatConsumer.accept_reply_now()` (or `reply_now()`) calls
   `SpeechToTextProvider.create_audio_barrier()`, which queues an `AudioBarrier` after every
   chunk received so far. This happens before the `ReplyNowEvent` row is written, so Google
   is already finishing while the database write runs.
2. The command adapter sends its correlated acknowledgement without waiting for Google.
3. When the request generator reaches the barrier it ends the Google request stream, which
   makes Google return final results for all buffered audio immediately instead of
   waiting for its endpointer to hear silence.
4. The barrier resolves only after that stream's responses have ended **and** every
   `stage_and_schedule` task they scheduled has finished, so the waiter is guaranteed to
   see the last utterance in `_staged_utterances`.
5. The stream worker's handoff starts a successor stream for audio that arrived after the
   barrier; nothing the client sends is dropped.
6. ChatHandler runs a forced response attempt from the staged utterances right away. If
   nothing is staged, the reply completes silently.
7. Continued speech does not cancel that LLM/TTS attempt. It remains staged for a later
   response (scheduled automatically when automatic mode is active).

If the flush times out (`REPLY_BARRIER_TIMEOUT_SEC`) or fails (the stream errored), the
reply uses whatever is staged at that point. With no live stream (text-only clients), the
barrier resolves immediately.

Why the flush exists: "STT stopped making progress" is not the same as "STT finalized".
Once the user stops talking, interim results stop growing, but the last utterance stays
interim until Google hears enough trailing silence (often 0.5-1.5 s). A client that replies
the moment the user stops (QT's Enter key) previously got a reply built without that
utterance, which was then staged for the following turn.

Every accepted `reply_now` has a `ReplyNowEvent` row. It records transport receipt and
database creation times, origin and authenticated requester, command ID, response mode, and
chat session. Automatic responses do not create these rows.

Because each flush ends a Google stream, a word's time counts from where its stream starts in
the chat's audio (each queued chunk carries its place), so audio queued during a handoff keeps
accurate timestamps.

Google also ends any stream after 305 seconds, dropping the words in flight. A stream that
has run for `STT_ROTATE_AFTER_SEC` (4 minutes) ends itself at the next quiet moment instead:
the last result was a final, and nothing new has come for `STT_ROTATE_QUIET_SEC`. It ends
on a barrier nobody waits on, so a successor stream takes the queued audio, just as after a
flush (`speechProvider.py`).

Pausing listening rejects new audio chunks immediately but does not discard chunks that
the backend already accepted. The provider queues a pause barrier after them, which ends
the Google stream once they have been sent, and `reply_now` can still wait on it while
listening is paused. If listening resumes before that stream has finished, its worker
hands the newer audio to one successor stream. Disconnect shutdown remains intentionally
destructive: it aborts queued audio and fails boundaries that can no longer be reached.

<!-- -------------------------------------------------------------------------------- -->
<!-- Canonical Commands and Acknowledgements                                          -->
<!-- -------------------------------------------------------------------------------- -->
## Canonical Commands and Acknowledgements

Both primary and listener clients use the same command envelope, and
`processing.commands.dispatch_command()` owns the vocabulary, the state transitions, and the
acknowledgement body returned to both transports.

**The shared command wire format lives in [`CLIENT_PROTOCOL.md`](./CLIENT_PROTOCOL.md)** --
command names, payload shapes, the ack body, and the control-state fields are documented there.
This README covers how the primary and listener transports carry that shared contract, along
with the listener-only backend architecture.

<!-- -------------------------------------------------------------------------------- -->
<!-- Direct and Listener Command Paths                                                -->
<!-- -------------------------------------------------------------------------------- -->
## Direct and Listener Command Paths

A primary client command stays on its own socket:

```text
Primary frontend
    -> ws_events.handle_client_command()
    -> processing.commands.dispatch_command()
    -> command_ack sent directly to primary frontend
    -> confirmed control state broadcast to listeners
```

A listener command crosses the Channels control group:

```text
Listener frontend
    -> ChatListenerConsumer.receive_json()
    -> control_group: "ws.command"
    -> ChatConsumer.ws_command()
    -> ch_events.handle_ws_command()
    -> processing.commands.dispatch_command()
    -> targeted "ws.command_acks" event to the originating listener
    -> confirmed control state broadcast to all listeners
```

`ws_events.py` and `ch_events.py` deliberately remain separate because their transports
return acknowledgements differently. They share all command behavior through the same
dispatcher.

`set_feature` and `set_prop` are refused for a chat that runs as a study session's step
(`consumer.study_step_id`): the step set its switches and its prop's level, and they hold.
A listener's `session_info` frame names that step (`study_step`), so its page can show why.

The `end_chat` command is the one whose effect isn't in its handler. Nothing can be sent on
the chat's socket once it closes, so each transport ends the chat itself
(`ChatConsumer.end_chat`) after the command's ack and the control state have gone out. The
transport also knows who asked: a listener's command records `listener` and tells the
client with `chat_ended`, and the primary client's own records `client`.

<!-- -------------------------------------------------------------------------------- -->
<!-- Channels Groups and Event Methods                                                -->
<!-- -------------------------------------------------------------------------------- -->
## Channels Groups and Event Methods

Groups are scoped by `ChatSession.id`:

| Group | Members | Direction and contents |
|---|---|---|
| `chat_<sid>` | Primary and listeners | Committed user/assistant message broadcasts |
| `chat_<sid>_mon` | Listeners | Biomarkers, stream state, recording state, and control state |
| `chat_<sid>_ctl` | Primary | Commands sent from listener connections, and `ws.end_chat` from a study session's moves |

Channels converts dots in an event `type` into underscores when selecting a consumer
method. For example:

```text
{"type": "ws.command",   ...} -> consumer.ws_command  (event)
{"type": "ws.broadcast", ...} -> consumer.ws_broadcast(event)
```

These `ws_*` methods must remain methods on the consumer classes even when their bodies
delegate to handler modules. Ordinary processing functions do not need consumer-method
passthroughs.

`ws.end_chat` is the one event that comes from outside the consumers. When a study
session's researcher skips or restarts the step a chat runs as, or ends that session, the
REST request sends it to the chat's control group once its own change is saved
(`services/study/sessions.py`), and `ChatConsumer.ws_end_chat` ends the chat normally. It
arrives because the REST API and the sockets share one process's channel layer
(`utils/groups.control_group_name` names the group for both).

<!-- -------------------------------------------------------------------------------- -->
<!-- Message Persistence and Database State                                           -->
<!-- -------------------------------------------------------------------------------- -->
## Message Persistence and Database State

`processing.messages` keeps database, context, and listener publication ordered:

- `commit_chat_message()` persists one standalone message. Disconnect flushing and
  manual assistant responses use this path.
- `commit_chat_exchange()` calls transactional `ChatService.add_exchange()` for the
  matched user/assistant pair produced by a successful response.
- `commit_backchannel()` persists words the user said over the avatar's voice only to
  show they were listening, with `source="backchannel"`. They are broadcast, but never
  join the `context_buffer`.
- `_publish_chat_message()` updates the bounded `context_buffer` and broadcasts a message
  (with its database `id`) only after its database write succeeds.
- `ChatService.cut_off_reply()` trims a saved reply whose audio was cut off, in one
  transaction (`services/reply_cut_off.py` calls it, then trims the context to match).

Word timestamps and biomarker work run after the associated user message commits.
Biomarker work runs only when the profile's `run_biomarkers` was on as the chat connected.
Biomarker callbacks await their own database write before broadcasting scores, while the
whole callback task remains background work relative to response delivery.

<!-- -------------------------------------------------------------------------------- -->
<!-- Disconnect and Session Closing                                                   -->
<!-- -------------------------------------------------------------------------------- -->
## Disconnect and Session Closing

`ChatConsumer.disconnect()` performs shutdown in dependency order:

1. Mark the connection as closing, shut down the STT provider, and stop the idle timer.
2. Stop the harness, so none of its cues' timers starts a turn during teardown.
3. Broadcast the ended stream state.
4. Cancel and await connection-owned response coordinator tasks.
5. Flush any staged user text that never received a response.
6. Finalize or discard the temporary user-only WAV according to the recording toggle.
7. Attach `SessionAudio` metadata, mark the session inactive with how it ended, then
   schedule slower analysis (skipped when the participant's `Profile.run_post_chat_analysis`
   is off).
8. Leave every Channels group.
9. Clear model/session references and reset per-session response state.

`ChatListenerConsumer.disconnect()` only leaves its groups. A listener never owns or
closes the underlying chat session.

**How a chat ended** is saved on its session (`ChatSession.end_reason`). Every end the
backend decides goes through `ChatConsumer.end_chat(announce=..., reason=...)`:

| Reason | The chat ended because |
|---|---|
| `client` | Its client sent `end_chat` (the message, or the command) |
| `task` | A reply ended it (`ResponseOutcome.close_after`): a finished task, or a goodbye the user confirmed |
| `listener` | Whoever monitors it ended it: a listener's `end_chat` command, or a study session move (`ws.end_chat`) |
| `idle` | Nobody used it for 5 minutes (`processing/idle.py`). It isn't a normal end: no `task_reveal` goes out, and a study step offers another try |
| `disconnected` | Anything else. `disconnect` saves this when `end_chat` never ran: a closed tab, a lost connection, or a connection replaced by a newer one |

`end_chat` saves the reason before it sends its last frames, because the teardown above can
take seconds (storing a recording) and a study step's Continue reads the reason, not
`is_active`. So a reason can be on record while its session is still active. The first end
wins: a chat already ending isn't ended again. A session left active across a backend
restart is closed at startup with no reason (`""`), as are chats from before reasons were
saved. That close, and the one for a chat still open when its account starts another, end
it when it was last used (`ChatSession.last_used_at`), not when the close happens.


<!-- -------------------------------------------------------------------------------- -->
<!-- How to Add New Functionality                                                     -->
<!-- -------------------------------------------------------------------------------- -->
## How to Add New Functionality

- Add a new primary-client JSON type to `handlers/ws_events.py`.
- Add a new listener/Channels event adapter to `handlers/ch_events.py` and expose its
  required `ws_*` method on the relevant consumer.
- Add a canonical command and state transition to `processing/commands.py`; both
  transports will then use it automatically.
- Put operations on live consumer state in a focused `processing/` module instead of
  adding a pass-through method to `ChatConsumer`.
- Put STT/TTS provider internals under `services/speech/`.
- Keep database transactions in `ChatService`, with consumer-side commit/publication
  coordination in `processing/messages.py`.
- Put behavior that differs between chat types in that chat type's harness
  (`../harnesses/`), never in the consumer, `ChatHandler`, or the frame routers.


Completed task materials and state are archived privately in the task chat's `TaskSnapshot`
(on its `ChatRun`, `chat_app/models/runs/`).
`processing/messages.py` passes a reply's snapshot to the same database transaction as its
messages. The consumer saves initial materials before calling `harness.start()`. This adds
no primary-client frame; the admin task details page uses the scoped REST task-history
endpoint (documented in `harnesses/README.md`). The participant's client gets a smaller view of its
own once the chat ends instead: `ChatConsumer.end_chat` sends the harness's `reveal_view()` as
a `task_reveal` frame on every normal end, just before the close (a study step can switch it
off for its chat).
