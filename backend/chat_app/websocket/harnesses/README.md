# Speech System // Chat Types <br> `backend/chat_app/websocket/harnesses/..`

A **harness** holds everything one chat type does differently from the others: how
it replies, the dialogue state it keeps, its own prompts and LLM calls, and its
**cues** (the behaviors a condition switches on or off). The chat consumer builds
one harness per connection, and the shared pipeline (`consumers/`,
`services/chatHelpers.py`, the STT provider) tells it about each stage of a turn,
without ever checking which chat type it is running.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Choosing a Chat Type                                                             -->
<!-- -------------------------------------------------------------------------------- -->
## Choosing a chat type

A client picks the chat type with optional query parameters on the chat socket
(`CLIENT_PROTOCOL.md` §1):

```text
wss://<host>/ws/chat/?token=<access token>&source=webapp&chat_type=active_listening
```

| Parameter | What it picks | When left out |
|---|---|---|
| `chat_type` | The harness (`registry.py`) | `unguided` |
| `condition` | Which behavioral cues are switched on: the experimental condition | The chat type's first condition |
| `variant` | The task content, such as which map or which scenario | The chat type's first variant |

Each chat type hardcodes its own conditions and variants in its folder. The two
are independent, so a participant could run one map with cues and another without.
A chat type that has none takes neither parameter, and its sessions store `""`.

A study account sends none of the three. It sends `study_step`, and the step its
study session is on supplies the chat type, the condition, the variant, and each
shared feature's switch (`services/study/README.md`), so the participant's browser
is never told the condition.

An unknown name refuses the connection with close code `4005`. The chat type is
saved on the `ChatSession`, and a task chat's condition and variant on its
`ChatRun` (`chat_app/models/runs/`; a chat with neither records no run). The
session API returns them, and filters on them with query parameters
(`/api/chatsessions/0/0/?chat_type=map_task&variant=demo`; `""` matches sessions
without one). The Django admin lists and filters them, the admin listener gets
them in `session_info`, and the Monitor page shows them on each chat and filters
its lists by them.

The participant chat page picks the chat type, the variant, and cues on or off
(`cues` / `no_cues`) in its configure-chat modal (`frontend/src/pages/chat/chatModes.ts`,
which copies each chat type's `VARIANTS`). It offers `unguided`, `cooperative_planning`,
`negotiation`, `map_task`, and `speech_elicitation`.

`ws/chat/activity/` is an older route that always runs the `activity` chat type
(the chat page still uses it).

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- The Chat Types                                                                   -->
<!-- -------------------------------------------------------------------------------- -->
## The chat types

| `chat_type` | What it does | Conditions | Variants |
|---|---|---|---|
| `unguided` | Open conversation (the default). Spoken end-chat and pause requests get scripted replies; everything else goes to the single-stage LLM | none | none |
| `active_listening` | An LLM assessment of each turn shapes the reply (experimental; see its README) | none | none |
| `activity` | The memory activity: its RAG pipeline and closing flow | none | none |
| `map_task` | The Map Task: the user gives directions from their map, and the avatar follows them on its own. The chat ends itself at the finish, or on the user's word once the avatar has said where it is (see its README) | `cues`, `no_cues` | `demo`, `hcrc_1` to `hcrc_4` |
| `cooperative_planning` | The user and the avatar, two friends, work out a plan together, each with a brief (who they are) and private constraints; the participant's card fills in as items are agreed | `cues`, `no_cues` | `dinner_party`, `day_trip`, `birthday_party`, `movie_night`, `weekend_activity`, `club_event`, `house_party`, `apartment_hunt`, `camping_trip` |
| `negotiation` | The same task between a customer and staff: the user has a problem to sort out, and the avatar plays the receptionist or the agent who holds the options and the limits. It runs the code `cooperative_planning` runs, with its own scenarios and a professional's words (Planning chat types, below) | `cues`, `no_cues` | `hotel_room`, `flight_rebooking` |
| `speech_elicitation` | The avatar opens with one light question and keeps the user talking: every reply reacts to what they said, digs into their answer before moving on, and ends with another question. With cues it gives audible signs of listening ("mm-hm") when the user pauses, holds a reply while they seem mid-thought, and asks about a likely misheard word. Nothing to finish; the participant ends the chat | `cues`, `no_cues` | `pet_person`, `mountains_or_beaches`, `retirement_spot` |

`map_task`, `cooperative_planning`, `negotiation`, and `speech_elicitation` use cues and drive the
avatar with plans (`consumers/HARNESS_PROTOCOL.md`); the first three also show the
participant their task materials (`task_card`), and open with the shared intro: what the
task is, and how it works for anyone new to it (Shared features, below). With cues, all four give signs of
listening at the user's pauses, check each reply before it goes out, weigh what the
user says over a reply, and show the conversation state on the avatar's lights (Shared
features, below). In either condition they tell the avatar which conversation state the turn
is in (Conversation states, below), and the avatar of the first three has a prop of its own,
its map or its card, at the level its prop setting names: used with the turn, only shown, or
not there at all (The prop setting, under Shared features below). The others send
`robot_action` moods. `map_task` also gives the admin
live chat page a view of its state (Monitoring, below), and all four show the participant
something once the chat ends: the avatar's side of the task, or the threads it followed
(The end of a chat, below).

**Reactions.** The reply call of each of those four picks how the avatar reacts as the
reply's audio starts, from a menu of the shared reactions in `reactions.py`: named faces,
movements, and animations from the Smiley's catalog (`HARNESS_PROTOCOL.md` §9), each with
prompt words for what it looks like and when it fits. Every menu starts with `none`, and
the prompt asks for a reaction only when one fits. A chat type hand-picks its menu (in its
`response_models.py`; a planning chat type's is in its `prompts.py`, with the rest of its
words) and can word when a reaction fits its own way (in its `prompts.py`).
The avatar's own hands fade while it holds its map or card, so only `speech_elicitation`
offers the reactions with a hand. Each turn's pick is logged, not saved, and with
`no_cues` it is still picked, but the reply's plan goes out without it
(Conversation states, below).

| Chat type | Field | Its menu |
|---|---|---|
| `speech_elicitation` | `behavior` | none, nod, smile, laugh, giggle, love_it, touched, dreamy, surprised, amazed, gasp, curious, thoughtful, ponder, recall, sympathetic, grimace, disagree |
| `cooperative_planning` | `behavior` | none, nod, smile, delighted (an item gets agreed), love_it, laugh, dreamy, surprised, curious, ponder, sorry (turning an idea down), and its two looks at its card (`glance_at_card`, `check_card`) |
| `negotiation` | `behavior` | none, nod, smile, thoughtful, curious, ponder, surprised, sympathetic (the user describes a problem), sorry (turning an idea down), and the same two looks at its card: nothing only a friend would show |
| `map_task` | `reaction` | none, smile (the user says it's doing well), laugh, surprised, grimace (it went the wrong way). Code picks its own as the task ends (delighted), as the avatar asks whether it's at the finish (curious), and for each intro line |

```diff
+harnesses/
 ├── base.py                      # ChatHarness, Cue, the turn events, TurnAttempt, ResponseOutcome
 ├── languages.py                 # The languages a chat can run in: each one's recognizer, voice, and LLM rules, and how code compares text
 ├── cues.py                      # Shared cues: KeywordCue and SilenceWatcher to build on, and TurnState and BackToListening as they are
 ├── registry.py                  # chat_type names -> harnesses, the default, and the condition/variant checks
 ├── avatar.py                    # The robot mood vocabulary (ResponseMood), the mood, setup, and plan frames, a setup's sounds, the shared listening and state plans, and the parts of a plan a chat is sent (its cues' part, what its prop's level leaves of the prop, or its states alone)
 ├── reactions.py                 # The shared reactions each plan-driven chat type picks its menu from, their prompt lines, and the steps that play them
 │
+├── features/                    # Behaviors several chat types share, each opted into by a chat type (Shared features, below)
 │   ├── config.py                # Each feature's switch: the conditions it runs in
+│   ├── backchannels/            # Signs of listening at the user's pauses, styled by each chat type
 │   │   ├── cue.py               # Backchannels, and the movements and sounds its signs are made of
 │   │   └── config.py            # The pause, word count, gap, and volume a chat type can override
+│   ├── intro/                   # What the task is, and how it works for anyone new to it, before the task starts
 │   │   ├── flow.py              # Intro, the lines a chat type gives it (IntroScript), its state, and its history record
 │   │   ├── prompts.py           # The fixed lines every chat type shares, and the prompt that reads an answer
 │   │   ├── intro_api.py         # IntroAPI: the one reading call, on the shared StructuredAPI, and its response
 │   │   └── config.py            # The reading call's settings
+│   ├── overlap/                 # Speech over the avatar's voice: let the reply play, pause it, or give up the turn
 │   │   ├── cue.py               # Overlap, which weighs each word against the reply being heard and answers the pipeline's two questions
 │   │   └── config.py            # The word counts, the quiet that gives the turn back, and the listening words
+│   ├── reply_gate/              # The check before each reply to finished speech: let it out, hold it, or ask about a word
 │   │   ├── gate.py              # ReplyGate, and the checks a chat type picks (TurnEndCheck, MisheardCheck)
 │   │   ├── prompts.py           # What each check looks for, and every field its response fills in
 │   │   ├── response_models.py   # The verdict (reply, wait, or clarify), built per chat type from the checks switched on
 │   │   ├── reply_check_api.py   # ReplyCheckAPI: the one check call, on the shared StructuredAPI
 │   │   └── config.py            # The check call's settings, and how much of the conversation it reads
+│   ├── props/                   # The avatar's prop (its map, its card): not there, shown and never used, or used with the turn
 │   │   └── setting.py           # PropSetting: the three levels, the one a chat starts at, and the prop moved when its level is set partway
+│   └── state_lights/            # A light for each conversation state, on an avatar drawn with lights
 │       ├── lights.py            # StateLights: the table a setup carries, and the flash a sign of listening carries
 │       └── config.py            # Each state's light, and the two flashes
 │
+├── unguided/
 │   ├── harness.py               # Scripted end-chat and pause replies, otherwise the LLM
 │   ├── intents.py               # The end-chat and pause phrases
 │   └── cognibot_api.py          # The single-stage structured LLM client and its prompt
 │
+├── active_listening/            # Assessment, then reply (see its README)
 │   ├── harness.py               # Keeps one connection's dialogue state; the engine does the rest
 │   └── ...
 │
+├── activity/
 │   └── harness.py               # Wraps the RAG pipeline that still lives in `websocket/services/`
 │
+├── map_task/                    # The avatar as instruction follower (see its README)
 │   ├── harness.py               # Sends both maps out, reads each turn, replies through its route's pipeline, and moves the avatar
 │   ├── maps/                    # One map file per variant (both maps, drawn from data); `de/` and `el/` hold each map's names
 │   ├── behaviors.py             # The avatar's setup, its map, each reply's plan, and its signs of listening
 │   ├── cues.py                  # LandmarkGlance and DirectionGlance (while the map is in use), MapTaskBackchannels
 │   └── ...
 │
+├── planning/                    # What every planning chat type runs: not a chat type itself (Planning chat types, below)
 │   ├── harness.py               # PlanningHarness: opens the chat, answers each turn through the chosen pipeline, and keeps the card current
 │   ├── scenarios.py             # Loads and checks a chat type's scenario files and their translations (the format is in its docstring)
 │   ├── plan_state.py            # The plan, the rules for changing it, and the participant's card frame
 │   ├── response_models.py       # The proposed changes, each call's response, the per-scenario schemas, and the clarifying question
 │   ├── prompts.py               # PlanningStyle (a chat type's own words), each call's task (the clarifying question's too), the plan block, and the builders
 │   ├── pipelines.py             # track_then_reply, single_call, reply_then_track
 │   ├── planning_api.py          # PlanningAPI: one method per call, on the shared StructuredAPI
 │   ├── behaviors.py             # The avatar's setup, its card, the plan for each named behavior, its signs of listening, and the card's set of plans (CardPlans; any prop's set is a PropPlans)
 │   ├── cues.py                  # ItemGlance (while the card is in use), QuietNudge (with cues), PlanningBackchannels
 │   └── config.py                # Request limits, each call's settings and the reply check's hold, the pipeline, and the cue timings
 │
+├── cooperative_planning/        # Two friends working out a plan together, each side with a brief and private constraints
 │   ├── harness.py               # CooperativePlanningHarness: its name, its variants, and its scenarios, on PlanningHarness
 │   ├── prompts.py               # Its own words: how to plan together, its reactions, the read-back, the fallback line, the card's labels, and its notes for the reply check
+│   └── scenarios/                # The English files; `de/` and `el/` hold a translation of each, under the same name
 │       ├── dinner_party.json    # A made-up test scenario: a starter, a main course, and a dessert
 │       ├── day_trip.json        # A destination, transportation, and lunch, when neither side can drive
 │       ├── birthday_party.json  # A place, an activity, and a gift for a friend both sides know
 │       ├── movie_night.json     # A movie, a snack, and a day that fits both sides' week
 │       ├── weekend_activity.json # An activity, and when and where to meet
 │       ├── club_event.json      # Two college students: a theme, volunteer roles, and an invitation
 │       ├── house_party.json     # Snacks and drinks, music, and an activity
 │       ├── apartment_hunt.json  # Three apartments: each side's favorite is ruled out by what the other knows
 │       └── camping_trip.json    # Three campsites, and the one left changes what dinner can be
 │
+├── negotiation/                 # The same task between a customer and staff, in a professional's words
 │   ├── harness.py               # NegotiationHarness: its name, its variants, its scenarios, and its avatar's prop (the laptop for the Robot, the card for any other), on PlanningHarness
 │   ├── behaviors.py             # LaptopPlans and ScreenPlans: every plan with the laptop or with the hologram screens, in place of the card's
 │   ├── prompts.py               # Its own words: how staff settle a customer's problem, its reactions, the read-back, the fallback line, the card's labels, and its notes for the reply check
+│   └── scenarios/                # The English files; `de/` and `el/` hold a translation of each, under the same name
 │       ├── hotel_room.json      # A guest and the receptionist: a new room, when to move, and compensation
 │       └── flight_rebooking.json # A traveler and an airline agent who holds the three flights
 │
+└── speech_elicitation/          # One light question, then keep the user talking
     ├── harness.py               # Opens with the topic's question, and answers each turn with one call through the reply gate
     ├── topics.py                # One topic per variant: the opening question and fresh angles for it
     ├── response_models.py       # The reply: its move, its behavior, and words that must end with a question
     ├── prompts.py               # How to keep the user talking, the task, the directives, and its notes for the reply check
     ├── elicitation_api.py       # ElicitationAPI: the one reply call, on the shared StructuredAPI
     ├── behaviors.py             # The avatar's setup and listening sounds, the plan for each named behavior, and the signs of listening
     ├── cues.py                  # ElicitationBackchannels (with cues), QuietPrompt (both conditions)
     └── config.py                # Request limits, the reply call's settings and hold, how deep a thread goes, and the cue timings
```

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Languages                                                                        -->
<!-- -------------------------------------------------------------------------------- -->
## Languages

A chat runs in one language from start to finish: its speech recognition, every LLM call,
the lines the avatar says from code, and its voice. The client doesn't pick it. It is the
participant's `Profile.language` (set on the admin Participants page) when the chat type has
that language, and US English otherwise (`registry.build_harness`; a specified fallback,
logged once). A task chat's `ChatRun.language` records the language the chat ran in, so a
profile set to a language its chat type lacks records `en-US`.

| Language | Chat types that run in it | Speech recognition | Voice |
|---|---|---|---|
| `en-US`, `en-GB` | All of them | Speech-to-Text v1 `latest_long` or v2 `long`, picked by `STT_LONG_API` (v1 for now) | `en-US-Chirp3-HD-Achernar`, `en-GB-Chirp3-HD-Achernar` |
| `de-DE` | `speech_elicitation`, `cooperative_planning`, `negotiation`, `map_task` | The same as English | `de-DE-Chirp3-HD-Achernar` |
| `el-GR` | The same four | Speech-to-Text v1, `default` (it writes no punctuation) | `el-GR-Chirp3-HD-Achernar` |

`languages.py` has one row per language (`CHAT_LANGUAGES`), and everything else follows from
the row a chat is built with (`ChatHarness.language`, and `ChatConsumer.language`):

- **Speech recognition and the voice** (`websocket/services/speech/README.md`). One named
  voice, `TTS_PERSONA`, speaks every language, so the avatar sounds like one speaker in all
  of them. The name is a placeholder until the study picks its voice.
- **LLM calls.** Every prompt stays in English. `StructuredAPI._request` takes the chat's
  language, and for German or Greek adds that language's rules to the end of the call's
  instructions: the user speaks it, everything they will hear or read is written in it and
  addresses them formally (Sie, εσείς), and every other field stays in English. So a chat
  type's calls read and answer in the chat's language with no prompt of their own for it.
- **Biomarkers** are skipped for a chat that isn't in English, whatever the profile's switch
  says: their models were trained on English (`ChatLanguage.biomarkers`; logged as the chat
  connects).

What stays in English for every chat: the prompts, the admin pages, the site's own pages, and
what the post-chat analysis writes. The chat page's own words (its controls, caption, and panel
headings) are among them. The one page that isn't English is a study account's: it shows the
same stage with those words in its session's language (`services/study/README.md`, "The
participant's page"). The analysis is given the language the chat ran in
(`ChatService.get_session_language`: its run's), and for German or Greek each of its calls is
told so. It still writes its summary, topics, and reasons in English, and quotes the user's
words as they were said (`services/llm/non_chat/post_chat_analysis.py`).

**Translated lines and word lists.** English in either spelling shares one translation, so
content is kept per *content language* (`ChatLanguage.content`: `en`, `de`, or `el`):

| What | Where each language's version is |
|---|---|
| A line the avatar says from code (a fallback line, the intro's lines, the read-back, a listening sound) | A dict beside the code that says it, keyed by content language (`MSG_SAY_AGAIN["de"]`) |
| A word list code reads the user's speech with (listening words, the Map Task's question, movement, and direction words) | The same, as patterns or phrases per content language |
| A planning card's own words ("Your card") | Its chat type's card labels, in that chat type's `prompts.py` (`COOPERATIVE_CARD_LABELS`, `NEGOTIATION_CARD_LABELS`), sent with the card (`task_card`), so the whole card is in the chat's language on any page that shows it |
| A planning scenario | A whole translated copy, `<chat type>/scenarios/<de\|el>/<variant>.json` (`cooperative_planning/`, `negotiation/`) |
| A map | Its landmarks' names only, `map_task/maps/<de\|el>/<variant>.json` (the Map Task README has the format) |
| A speech elicitation topic | Its opening per content language in `topics.py` (the angles stay English: only the prompt reads them) |

Every translated file is loaded and checked as the backend starts, like the English ones: a
scenario's ids, and a map's landmark ids, must match its English file exactly. The German and
Greek lines the avatar says address the user formally, and names of people and places are ones
a speaker of that language would say.

Code compares the user's words with a word list through `languages.matching_text`, which
drops case and the accents on Greek letters (Greek writes a word with one accent, two, or
none by where it falls in a sentence; German umlauts stay, since they tell words apart).
German and Greek nouns change form, so their files list each form a speaker might say
(`also_called`) rather than relying on a plural ending. A reply that must end as a question
is checked with `languages.asks_question`, since Greek writes its question mark as ";".

**Adding a language to a chat type.** Add its row to `CHAT_LANGUAGES` if it is new, give every
dict and file above an entry for its content language, and add its tag to the chat type's
`LANGUAGES`. `tests/test_chat_languages.py` fails for any table or file that is missing one.
A new content language also needs words on a study account's page, which no test checks:
its code in the frontend's `ContentLanguage`, and a table in each of the page's three text
files (`services/study/README.md`, "The participant's page").

NOTE: The German and Greek translations were written alongside the code, not by a native
      speaker, except the participant's cards of three planning scenarios (`dinner_party`,
      `day_trip`, `birthday_party`) and the card's two headings, which a co-researcher
      translated. Have a native speaker review the rest (the fixed lines, the task files,
      and a sample of LLM replies) before a study uses them.

TODO: Those co-researcher cards address the participant informally (du, εσύ), while the
      avatar's own lines, the LLM's replies, and the other cards are formal (Sie, εσείς).
      Settle on one.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- The Harness Contract                                                             -->
<!-- -------------------------------------------------------------------------------- -->
## The harness contract

A harness subclasses `ChatHarness` (`base.py`):

| Member | What it is |
|---|---|
| `NAME` | The `chat_type` value, saved on the session |
| `CONDITIONS`, `VARIANTS` | The names a client may send. The first is the default; `()` means none |
| `LANGUAGES`, `language` | The languages the chat type runs in, by their tags, and the one this chat runs in (Languages, below) |
| `avatar` | The avatar the client shows (`smiley`, `robot`, ...; `""` when the client didn't say), as `registry.build_harness` was given it. A harness builds each plan from the avatar's own names, so a chat type whose prop only some avatars have picks its plans by it (`negotiation`, below) |
| `state` | The chat type's dialogue state. The class value is where every chat starts |
| `cues` | This connection's cues, built in the subclass's `__init__` from its condition |
| `FEATURES`, `features` | The shared features this chat type uses: their names on the class (`()` for none), and this connection's own, by name, which the `set_feature` command switches (Shared features, below). A study protocol's steps are checked against the names, without building a harness (`services/study/protocols.py`) |
| `PROP_LEVELS`, `props`, `prop_level` | The levels this chat type's prop can be set to, on the class (`()` for a chat type without the setting); this connection's setting, which the `set_prop` command sets (`None` without it); and its level as the pipeline reads it (`""` without it). A study protocol's steps are checked against the levels, like the features (The prop setting, under Shared features below) |
| `generate(attempt)` | Required. Returns one `ResponseOutcome` for the staged user turn |
| `on_reply_saved(outcome)` | Called once that reply's exchange is saved. Enters `outcome.state`, unless it is `None` (then sends the listeners the new `monitor_view`), and tells the cues |
| `last_saved`, `state_before`, `can_undo(cut)` | The latest reply saved (its outcome), the state it replaced, and whether a cut-off reply is that one: what `on_reply_cut_off` goes back to (A reply that was cut off, below) |
| `weighs_speech()`, `route_speech(text)` | The pipeline's two questions about speech over a reply (Shared features, below). The defaults, `False` and `"reply"`, keep the pipeline's own behavior |
| `start()`, `stop()` | The connection is ready, or closing (`stop` stops every cue). A plan-driven harness sends its `avatar_setup` from `start()` |
| `request_turn()` | Asks for a reply of the harness's own (next section); `False` while another reply owns the turn |
| `turn_number` | Reply attempts so far, counted in `on_reply_started` (avatar plans carry it as their `turn`) |
| `history_view()` | Private task materials and current state for the initial session snapshot; `None` for chat types without archived materials |
| `monitor_view()` | What the admin listener's task panel shows about this chat now; `None` (the default) for a chat type without one (Monitoring, below) |
| `reveal_view()` | What the participant's client is shown about the task once the chat ends (`task_reveal`); `None` (the default) for a chat type with nothing to show (The end of a chat, below) |
| `on_interim`, `on_final`, `on_reply_started`, `on_reply_cancelled`, `on_reply_cut_off`, `on_playback` | Turn events (next section), passed on to each cue |

`generate` runs inside the reply attempt. When newer speech arrives, any reply but
a `reply_now` one is cancelled at whatever `await` it has reached, and the staged
turn waits for the next attempt along with the new speech. So `generate` changes
nothing itself. It returns its effects in the outcome, and `ChatHandler` applies
them once the exchange is saved, so a cancelled reply leaves no trace.

`ChatHandler` times every attempt (`services/reply_timing.py`). Each model call made
through the shared LLM clients, and the reply gate's hold, is timed as a step of the
reply wherever it runs (`chat_app/services/step_timing.py`), so a chat type gets its
calls into the reply's timing without doing anything. Code that makes a slow step of
its own can time it the same way, with `timed_step(label)`.

`TurnAttempt` carries `context` (the conversation, ending with the staged user turn),
`user_text`, `trigger` (`"automatic"`, `"reply_now"`, or `"harness"`), and two
publishers that send right away unless newer speech has already cancelled the
reply: `publish_mood` (a `robot_action` emotion) and `publish_plan` (an avatar plan,
for a plan-driven chat type).

`ResponseOutcome` carries `message`, `state` (entered in `on_reply_saved`),
`task_snapshot` (private materials and proposed state, saved in the same transaction as the reply),
`pause_listening`, `close_after` (end the chat once the reply has gone out: The end of
a chat, below), and `avatar_plan`: a plan sent just before the reply's `llm_response`, so
its reply moments mean this reply (`consumers/HARNESS_PROTOCOL.md` §4.1). A harness
may return a subclass of `ResponseOutcome` that carries more for its own
`on_reply_saved` (the planning harness's `PlanningOutcome`).

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Turn Events and Cues                                                             -->
<!-- -------------------------------------------------------------------------------- -->
## Turn events and cues

The pipeline tells the harness about each stage of a turn, and the harness passes
every event on to each of its cues:

| Event | When | From |
|---|---|---|
| `on_interim(speech)` | Every interim STT result: the whole utterance so far, while the user speaks | `consumers/processing/speech.py` |
| `on_final(utterance)` | An utterance is finished (STT, or a text client's `transcription`), just before it is staged | `consumers/processing/speech.py` |
| `on_reply_started(attempt)` | A reply attempt begins: the avatar is preparing to speak | `ChatHandler._execute_response_locked` |
| `on_reply_cancelled(attempt, saved)` | Newer speech or a command cancelled it. `saved`: its text had already gone out, so its audio was cut short | `ChatHandler._execute_response_locked` |
| `on_reply_saved(outcome)` | Its exchange was saved, and its text goes out now | `ChatHandler._commit_response` |
| `on_reply_cut_off(cut)` | A saved reply's audio stopped partway, and the words heard are known (next section) | `websocket/services/reply_cut_off.py` |
| `on_playback(response_id, state)` | The client heard the reply's audio `"started"` or `"finished"` | `consumers/processing/playback.py` (`tts_playback`) |

Interims and finals arrive in the order Google returned them. `InterimSpeech` has
`text`, `new_speech` (recognition moved past the previous interim: what cancels an
automatic reply), `stability`, and `ended_at` (when the recognized audio ends, on
the word timestamps' clock). `FinalUtterance` has `text` and `words`.

Only the web app sends `tts_playback`, and never `"finished"` for a reply whose
audio was cancelled: it reports that reply as cut off instead (next section). The
reply events cover replies the harness generates; replies an admin sends
(`send_custom`, `repeat_last`) show up only through playback, and through
`on_reply_cut_off` with no `attempt` or `outcome`.

**Cues** subclass `Cue` and override just the events they need. A cue reacts with
side effects only (avatar frames, or a turn of its own), never by changing the
dialogue state. Every hook runs on the chat's event loop and must not block, so
async work starts with `fire_and_log`. A cue that raises is logged once and
skipped; the chat and the other cues carry on.

`cues.py` has two to build on, and two to use as they are:

- **`KeywordCue`** fires `on_match(name, match)` once for each new occurrence of a
  pattern in `PATTERNS` (the `re.Match` holds what was said). Every interim repeats
  and revises the whole utterance so far, so it counts occurrences per utterance
  rather than firing on every interim, and a revision that drops a word and brings
  it back doesn't fire it twice. Set `ON = "final"` to react only to finals. Set
  `QUIET_WHILE_REPLYING` for a cue that sends plans: it then ignores words heard
  while a reply is prepared or played, and words first heard in a final (the reply
  starts right after one), because its plan would cut the reply's plan short.
- **`SilenceWatcher`** calls `on_silence(seconds)` as each of `THRESHOLDS_SEC`
  passes without speech on the user's turn. The clock starts when the reply's audio
  finishes and restarts from the end of newer speech. It stops while a reply is
  prepared or playing, and nothing fires while listening is paused.
- **`TurnState`** tells the avatar which conversation state the turn is in, for any
  chat type that sends plans, in either condition (Conversation states, below).
- **`BackToListening`** lowers the held prop and frees the eyes when newer speech
  cancels a reply, for any chat type that sends plans. A chat type whose avatar has a
  prop builds it in every chat and gives it how the chat shows a plan (`shown`), so it sends
  what the cues and the prop's level leave of that plan, and nothing when they leave nothing.
  A chat type can give it a plan of its own (`plan`): a laptop's lid goes back to half shut
  and hologram screens are put away, where a card is lowered.

**Harness turns.** A harness or cue that wants the avatar to speak first (a
re-prompt after a silence, an opening line) calls `self.harness.request_turn()` (the
consumer passes it to `ChatHandler.request_harness_turn`). That runs a normal reply
attempt with `trigger="harness"`: it answers any staged speech,
or speaks on its own when nothing is staged (`user_text` is `""` and only the reply
is saved). Newer speech cancels it like an automatic reply. It starts nothing while
another reply owns the turn, so the cue can ask again later.

The Map Task's `DirectionGlance` (`map_task/cues.py`) is a complete cue. It looks
from the avatar's spot toward a direction as soon as the user says it:

```python
# Look from the avatar's spot toward a direction as the user says it
class DirectionGlance(KeywordCue):
    harness              : MapTaskHarness
    PATTERNS             = MAP_TASK_SPOKEN_DIRECTIONS
    QUIET_WHILE_REPLYING = True

    # Look toward the direction just said, from where the avatar is now
    def on_match(self, name: str, match: re.Match[str]) -> None:
        self._looks += 1
        _send_plan(self.harness, direction_plan(self.harness.state.position, name, self._looks), "direction_glance")
```

A harness builds the cues that belong to its `cues` condition only in that condition, in
its `__init__` (`if self.with_cues: self.cues += [QuietNudge(self)]`). A cue that is part
of using the prop is built in every chat, and acts only while the prop is in use
(`if not self.harness.props.used: return`), so a command can change that partway through.

**Conversation states.** A plan-driven avatar is always in one of four states, and the
client gives each one its own looks, motions, and (with the State lights feature) light
(`consumers/HARNESS_PROTOCOL.md` §2 and §3.3):

| State | Starts when | Set by |
|---|---|---|
| `idle` | The chat starts; a reply's audio ends; the user stopped and no reply follows | The chat type's start plan; each reply's plan, as its audio starts (the client shows it once the audio ends); `TurnState`, 2 s after the last new word (`TURN_LISTENING_TAIL_SEC`) |
| `listening` | The first new words of an utterance arrive | `TurnState`; the reply gate, when it holds a reply because the user seems mid-thought |
| `thinking` | A reply attempt starts: an utterance is finished, or the avatar takes a turn of its own | `TurnState`, through the attempt (so newer speech drops it); the chat type's thinking plan sets it again with its own look |
| `speaking` | The reply's audio is heard | The client, by itself |

After a cancelled or cut-off reply, `TurnState` leaves the avatar `listening` when the
user's newest words are within those 2 s, and `idle` otherwise. From the start of a reply
attempt until that reply's audio has ended it sends nothing but `thinking`, since any plan
would drop the reply plan's waiting steps. It also logs, with each finished utterance, how
long after the user's first word `listening` went out (`[State] Listening began ...`). The voice
detector measures the same moment from the start of their voice instead (Google's first word
often starts too early), and saves it with each reply beside how soon it heard them itself
(`voice` in the reply's timing, `services/speech/README.md`, "The voice detector").

**A chat without cues is sent the states and nothing else.** `TurnState` runs in both
conditions, and every plan a chat type sends goes through `avatar.condition_plan`: whole with
cues, and without them cut down to the steps that set a state (`state_only`). Its setup
switches every automatic behavior off (`state_eyes` too), so the face looks the same in every
state. The states still change at the same moments as in a chat with cues, so a chat without
cues can run the State lights feature on its own.

**A chat whose avatar has a prop** (`map_task`, `cooperative_planning`, `negotiation`)
sends its plans through `avatar.prop_plan` instead, which knows three parts of a plan beside
the state it sets: the prop's coming and going, its use, and the avatar's other cues (The
prop setting, under Shared features below). A chat without cues starts with its prop shown:
its first plan picks its map or card up, lowered and unread, and after that it is sent the
states and nothing else, like any chat without cues. With no prop it is sent only the states
from the start.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- A Reply That Was Cut Off                                                         -->
<!-- -------------------------------------------------------------------------------- -->
## A reply that was cut off

A reply is saved before its audio goes out, so its message, the LLM context, and the
harness's state all say the whole reply was heard. Its audio can still stop partway:
newer speech cancels a reply whose later sentences are still being synthesized, the
overlap feature stops it because the user took the turn (Shared features, below), or
the client drops it by itself (the chat page's pause button). Wherever the backend
speaks the reply, `websocket/services/reply_cut_off.py` then makes every record match
what the user heard:

1. **The words heard.** The client reports how much of the reply's audio reached the
   speakers (`tts_playback` with `cut_off`, `CLIENT_PROTOCOL.md` §2.5). Text-to-speech
   returns no word times, so each piece of text synthesized on its own is kept with
   where the voice is in its audio (the 20 ms frames at least 5% as loud as the piece's
   loudest), and its text is taken to be spoken evenly across those frames. That turns
   the position into a count of whole words, rounded down. A reply with two or fewer
   words left counts as said, and is recorded as finished.
2. **The saved message** keeps the words heard and ends in "—". The rest moves to
   `ChatMessage.unsaid`, and `end_ts` is when the voice stopped.
3. **The LLM context** keeps the same words, or loses the reply when the user heard none
   of it. Until the next reply is saved, each attempt's context also carries a note on
   it: `[Your voice was cut off here. The user never heard: "..."]`. The note sits on
   the avatar's own turn, so every chat type and the reply check read it with no prompt
   changes, and it can't be taken for the user's words.
4. **The pages** showing the reply get a `reply_cut_off` frame with the trimmed text.
5. **The harness** hears `on_reply_cut_off(cut)` and passes it on to its cues. `cut` is
   a `CutOffReply`: the reply's `attempt` and `outcome`, and the `heard` and `unsaid`
   words. A chat type overrides the event to undo what the unsaid part proposed, and
   only when `self.can_undo(cut)`: the reply is still the latest one the harness saved
   (an admin's reply proposed nothing, and a reply saved since has built on this one).
   `self.state_before` is the state that reply replaced. When the override puts a new
   state in place, the pipeline saves the task history again and sends the listeners
   the new `monitor_view`.

| Chat type | What a cut-off undoes |
|---|---|
| `speech_elicitation` | `threads` and `clarifications` go back to what they were: the reply's question comes last, so it was never asked |
| `map_task` | `finish_asked` is off again. The avatar's move stays |
| `cooperative_planning`, `negotiation` | The avatar's ideas, turn-downs, and constraints the user never heard. Its yeses stay, since they are on the card already, and so do the user's own changes. A read-back that was cut off is said again |
| The intro (`map_task`, `cooperative_planning`, `negotiation`) | An opening the user heard none of is said again |

The planning chat types can't tell in code which of the avatar's changes the words
heard had already said, so one more planning call decides (`planning_api.heard`). It
gets the words heard, the words never said, and the avatar's changes as a numbered
list, and returns the numbers the user heard, so it can only keep or drop changes the
reply already made. Code then applies the changes that stand to the plan from before
the reply, saves it, and sends the card again if it changed. The call runs in the
background, and the next turn waits for it. With no words heard there is no call, and
none of those changes stand. If the call fails, the plan stays as it was saved (a
specified fallback; the failure is logged once).

**Waiting for the report.** When the backend itself cuts a reply off, the next reply
attempt first waits for the client's report (`settle_cut_off`), for at most
`CUT_OFF_REPORT_WAIT_SEC` (1 s), so it never starts from the uncorrected records. The
report normally arrives long before the user's next utterance is finalized, so the
wait is rare. If no report comes, the reply stays as it was saved, whole (a specified
fallback, logged once as a warning). A reply none of whose audio went out, including
one cancelled between its save and its first audio, is recorded as unheard without a
report.

None of this depends on a reply being synthesized a sentence at a time: the report is
a position in the reply's audio, and a piece is any text synthesized on its own.
Replies a client speaks with its own TTS are never tracked, so they stay as saved.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Shared Features                                                                  -->
<!-- -------------------------------------------------------------------------------- -->
## Shared features

A **feature** is a behavior several chat types share. Each one has a folder of its
own in `features/`, with its settings in that folder's `config.py`, and each chat
type that wants it opts in with its own sounds, prompt notes, or timings. A
feature runs only in the conditions its switch in `features/config.py` lists
(`cues` for now), so one switch turns it off (or on) for every chat type at once.
Each connection copies its switch into the feature's `on`. A chat type lists the
features it uses by name in `self.features`, and the `set_feature` command (from
the chat page in debug mode, or the admin page) flips one partway through a chat;
the control state reports them all (`CLIENT_PROTOCOL.md` §2.3 and §3.6), and each
reply's timing records which were on.

A study session's step names every one of its chat type's features, on or off,
whatever its condition (`services/study/protocols.py`). `registry.build_harness`
takes those switches and sets each feature's `on` once the harness is built,
before the chat starts, so a chat without cues can run one feature, and a chat
with cues can run without one. A feature's `on` decides whether it runs; the
condition still decides everything else (the avatar's own cues, its setup, and
its plans). The switches a task chat starts with are saved on its run
(`ChatRun.features`), and `set_feature` is refused for a study step's chat, so
there they are also the switches it ended with.

| Feature | Switch | Used by |
|---|---|---|
| Signs of listening at pauses (`backchannels/`) | `FEATURE_BACKCHANNELS_CONDITIONS` | `map_task`, `cooperative_planning`, `negotiation`, `speech_elicitation` |
| Holding a reply while the user seems mid-thought (`reply_gate/`, `TurnEndCheck`) | `FEATURE_TURN_END_CONDITIONS` | `map_task`, `cooperative_planning`, `negotiation`, `speech_elicitation` |
| Asking about a likely misheard word instead of replying (`reply_gate/`, `MisheardCheck`) | `FEATURE_MISHEARD_CONDITIONS` | `map_task`, `cooperative_planning`, `negotiation`, `speech_elicitation` |
| Pausing, going on, or giving up the turn when the user talks over a reply (`overlap/`) | `FEATURE_OVERLAP_CONDITIONS` | `map_task`, `cooperative_planning`, `negotiation`, `speech_elicitation` |
| A light for each conversation state, on an avatar drawn with lights (`state_lights/`) | `FEATURE_STATE_LIGHTS_CONDITIONS` | `map_task`, `cooperative_planning`, `negotiation`, `speech_elicitation` |
| Opening with what the task is, and how it works for anyone new to it (`intro/`) | `FEATURE_INTRO_CONDITIONS` (both conditions) | `map_task`, `cooperative_planning`, `negotiation` |

**Signs of listening.** `Backchannels` is a `SilenceWatcher` that gives a sign (a
nod or a tilt of the head, often with a short sound in the avatar's own voice)
when the user pauses partway through an utterance of a few words, at most one
every few seconds. A chat type subclasses it with its `SOUNDS` (the same names in
each language it runs in, with that language's words), which its setup carries in
either condition (`sounds()`, so the signs can be switched on partway
through), its `SIGNS`, which take turns, and the `GESTURES` the reply check may
pair with a sound. `map_task` and the planning chat types keep theirs
neutral (nods, a tilt, and "mm-hm", with no smile), since "yeah", "right", or a
smile there could sound like an answer. Every sign given, at a pause or with a
held reply, is noted for the voice detector, which saves it with the next reply
beside the pauses it heard (`services/speech/README.md`, "The voice detector").

**The reply gate.** A chat type's `generate` hands its reply to `ReplyGate.run`.
For a reply to finished speech (an automatic one), one short LLM call, the reply
check, starts at the same moment as the reply, and its verdict decides what
happens:

| Verdict | What happens |
|---|---|
| `reply` | The reply goes out as usual. When the check read through an obvious slip ("watching the dishes"), it logs the words the user most likely said (`likely_said`) |
| `wait` | The user seems mid-thought. The avatar goes back to `listening` and gives the sign the check picked (one of the chat type's sounds, and a gesture), and the reply is held for the chat type's hold. Newer speech cancels the attempt, as it cancels any automatic reply, and the staged words are answered with the rest of the turn. If the user stays quiet, the reply (worked on meanwhile) goes out when the hold ends |
| `clarify` | A likely misheard word hides what the user meant. The reply is dropped, and the avatar asks about it instead. The chat type gets the whole verdict (the words that seem wrong, and the check's own question) and asks the check's question ("Sorry, did you say 'tad person'?"), or one it writes itself: the planning chat types do (below) |

The reply's own plans (its thinking look) wait for the verdict, so the avatar's
eyes stay on the user while the check runs. Its state is `thinking` from the start
of the attempt (Conversation states, above), which is why a `wait` sets `listening`
again. The verdict is a union told apart by
`next_step`, built per chat type with only the steps of the checks switched on.
`reply_now` replies and harness turns skip the check. A check that fails lets
the reply go out as usual (a specified fallback; the failure is logged once),
and so does a check still running `REPLY_CHECK_GRACE_SEC` (1 s) after the reply
is ready: the check usually answers first, and a slow one would otherwise hold a
finished reply in silence (`features/reply_gate/config.py`).

Each chat type adds its own notes to a check's prompt (`TurnEndCheck(self, notes)`,
in its `prompts.py`) and sets its own hold (in its `config.py`). Notes that follow the
chat's state can be a function instead, called each time the check runs
(`MisheardCheck(self, lambda: misheard_notes(self.scenario, self.state))`):

| Chat type | Hold | What its notes add |
|---|---|---|
| `speech_elicitation` | 2.5 s | A pause partway through a story or an explanation is not its end |
| `map_task` | 2.0 s | A direction that breaks off before where it stops isn't finished. The misheard check gets every landmark name on either map, asks about a near-miss name even when it is easy to guess (the turn is read in code, which only knows exact names), and never treats a name the avatar's map lacks as misheard |
| `cooperative_planning`, `negotiation` | 2.0 s | A list of options or a proposal that breaks off isn't finished (in `negotiation`, a list of problems or a request). The misheard check gets what is being planned, its items, and the ideas on the table as each check runs, so a slip that sounds like one of them is read as that idea, and a question about a word names the idea it likely was |

The planning chat types write their own question about misheard words, with one more
planning call (`planning_api.clarify`, about half a second). The question says back
what the user seems to mean, with the flagged words read as the check guessed ("Sorry,
did you say you'd rather not take the exit row?"), so their yes or no settles what
they meant, not just the word. A question about the word alone ("did you mean Oak
Avenue?") let a "yes" that only confirmed the name be taken as agreeing to that idea,
even when the user had just turned it down. If the call fails, the avatar asks the
check's own question instead (a specified fallback; the failure is logged once).

Verdicts are only logged for now; the research event log will record them once
it exists. The check's call and any hold show in the reply's timing
(`ChatMessage.timing`, `services/reply_timing.py`).

A chat type opts in much as it builds its cues:

```python
self.backchannels = ElicitationBackchannels(self, self.state_lights)  # Its signs carry the state lights' flashes (State lights, below)
self.cues         = [TurnState(self), QuietPrompt(self), self.backchannels]
self.reply_gate   = ReplyGate(self, checks=(TurnEndCheck(self, ELICITATION_TURN_END_NOTES), MisheardCheck(self)), backchannels=self.backchannels, hold_sec=ELICITATION_HOLD_SEC)
self.features     = {feature.NAME: feature for feature in (self.backchannels, *self.reply_gate.checks)}

# In generate, after any scripted turns (`_reply` is the chat type's own reply; `_clarify` is awaited with the
# check's verdict, and returns the outcome for its question about the misheard words)
return await self.reply_gate.run(attempt, self._reply, self._clarify)
```

**Speech over a reply.** While the user hears a reply, `Overlap` (`overlap/cue.py`)
weighs what they say over it, word by word as the interims arrive:

| The user says, over the avatar's voice | The avatar | Their words |
|---|---|---|
| Only listening words ("yeah", "mm-hm", "oh okay", "I see") | Keeps talking | Saved as a backchannel: no reply, and not in the LLM context |
| One other word | Keeps talking | Answered once the reply has played |
| 2 or 3 words | Pauses at the second (`pause_audio`), and goes on from where it stopped (`resume_audio`) after 0.5 s with no new word, or when the utterance ends | Answered once the reply has played |
| 4 or more words | Stops (`cancel_audio`), and the reply is trimmed to the words heard (A reply that was cut off, above) | A turn of their own, answered as usual |
| Any new word before the avatar's voice is heard | Drops the reply | Joined to the turn they were still in |

The counts, the quiet, and the listening words are in `overlap/config.py`
(`OVERLAP_PAUSE_WORDS`, `OVERLAP_CLAIM_WORDS`, `OVERLAP_YIELD_SEC`,
`OVERLAP_LISTENING_PHRASES`, which has each language's own: "ja", "genau"; "ναι", "σωστά"). Words are counted within one utterance, and going on
doesn't reset the count, so a reply that went on too early is paused again by the next
word. A listening phrase that is still arriving ("oh I", on its way to "oh I see") counts
as listening until a word breaks it, so "yeah I think" pauses the avatar at its third word. The avatar's turn starts when its voice is heard (the client's `started`
report): speech recognized as ending within `OVERLAP_ONSET_SEC` (0.4 s) of that was
still the user's own turn, and drops the reply like a word before it. Each decision
logs one `[Overlap]` line with the words and the timing, so the numbers can be tuned
from real chats.

The pipeline asks the harness two questions, and a chat type answers both with the
cue. `weighs_speech()` is true while the reply is playing or paused: an interim then
doesn't cancel that reply (`consumers/processing/speech.py`), and the cue decides what
stops it. `route_speech(text)` says what a finished utterance is as it is staged
(`ChatHandler.stage_and_schedule`):

| Route | What the pipeline does |
|---|---|
| `"reply"` | Stages it and starts a reply, as for any utterance (the default) |
| `"hold"` | Stages it and starts nothing. The cue asks for its reply once the reply being heard has played (`consumer.answer_staged()`) |
| `"backchannel"` | Saves it on its own (`commit_backchannel`): `ChatMessage.source` is `"backchannel"`, its word times are kept, and listeners see it, but it never joins the LLM context and gets no reply |

The feature weighs only replies the backend speaks, and never a `reply_now` reply, an
admin's reply, or one that ends the chat. Switched off partway through a reply, it
lets that reply play on. Its limits:

- The pause comes once the second word is recognized, so the avatar talks over the
  user for about a second first.
- Going on starts exactly where the audio stopped, which can be mid-word.
- Listening words over the very end of a reply arrive after its audio has finished (an
  utterance is finalized about a second after it ends), so they are answered as a turn
  of their own.
- If the microphone picks up the avatar's own voice, the avatar interrupts itself.
  Nothing here guards against that: it depends on the browser's echo cancellation.

A chat type builds the cue in every condition (its switch decides whether it is on,
and `set_feature` can flip it), and answers the two questions with it:

```python
self.overlap  = Overlap(self)
self.cues     = [TurnState(self), QuietPrompt(self), self.backchannels, self.overlap]
self.features = {feature.NAME: feature for feature in (self.backchannels, *self.reply_gate.checks, self.overlap)}

# The overlap feature answers the pipeline's questions about speech over a reply
def weighs_speech(self)            -> bool:        return self.overlap.weighing
def route_speech (self, text: str) -> SpeechRoute: return self.overlap.route()
```

**State lights.** An avatar drawn with lights (the web app's Robot) shows the light of the
conversation state it is in. While `StateLights` (`state_lights/lights.py`) is on, the chat's
setup carries one light per state (`avatar_setup.lights`), and the client changes the light
as the state changes, including at the moments only it knows (a reply's audio starting and
ending). No plan carries a state's light, so no newer plan can drop one. While it is on, the
lights also rest on white instead of the Robot's lilac (the setup's `own`,
`STATE_LIGHT_OWN_COLOR`), and lilac becomes the speaking light; switched off, the setup carries
neither and the Robot is lilac again. The table is `STATE_LIGHTS` in `state_lights/config.py`,
every light on all three zones (the antennas, the face, and its glow):

| State | Light |
|---|---|
| `idle` | A paler (60%) lilac over the white, fading in over 1.5 s |
| `listening` | Green at 80%, with a slow swell of the glow (every 3.5 s) |
| `thinking` | Yellow at 90%, on within 0.4 s, with a swell of the glow every 2.5 s |
| `speaking` | The Robot's lilac in full, with a swell of the glow every 2 s |

Those three lights carry a pulse that dims to their own strength, so the color
holds steady and the pulse only swells the Robot's antenna halos and the glow on its glass (in
place of the swell each breath gives them).

When the state changes, the light that was showing goes out within 0.6 s while the new one
comes in at its own pace. So 0.4 s after the user's utterance is finished, the listening green
is off and the thinking yellow is on. A reply the check holds (a false start of about a
second) shows the yellow for that long before the green is back.

Two moments inside `listening` get a flash of their own, as a `light` on the sign the
backchannels feature already gives (`STATE_LIGHT_FLASHES`): one quick flash with a sign at a
pause, and two soft pulses with the sign given while a reply is held. Both are the listening
color at full strength, and a sign carries none while the lights are off.

The feature needs the states, not the other cues, so a study step can switch it on in a chat
without cues (above). Switched partway through a chat, it sends the chat's setup again, with
or without the table. The research behind these choices, and what is still open, is in
`docs/literature/turn-taking-lights.md`. The avatar demo page (`/avatar-demo`) has a State
Lights group that edits a copy of the table and hands it back in the setup's form.

A chat type opts in by building the feature with the function that sends its setup, handing
it to its backchannels, and putting its table in the setup:

```python
self.state_lights = StateLights(self, self.send_setup)
self.backchannels = ElicitationBackchannels(self, self.state_lights)
self.features     = {feature.NAME: feature for feature in (self.backchannels, *self.reply_gate.checks, self.overlap, self.state_lights)}

# Sent from `start()`, and again when the lights are switched partway through the chat
async def send_setup(self) -> None:
    await send_avatar_setup(self.consumer, setup_for(self.with_cues, await self.backchannels.sounds(), self.state_lights.table()))
    self.state_lights.live = True
```

**The prop setting.** The avatar of a task with materials has its own: its map in
`map_task`, its card in the planning chat types, and in `negotiation` a laptop when the
avatar is drawn with one (Negotiation's props, below). How much it does with it is a setting
with three levels (`props/setting.py`), where the features above each have a switch:

| Level | What the avatar does |
|---|---|
| `none` | It has no prop at all |
| `shown` | Its prop is there and it never uses it: it holds its map or its card lowered, or has its laptop out and open, and it doesn't raise it, read it, or work at it, and its eyes never go to it on purpose |
| `used` | It also uses the prop with the turn: it raises it and reads it while a reply is worked out, looks at it as the reply shows what it did there (a move traced on the map, a choice written onto the card), and glances at what the user names |

A chat starts at the level its condition names (`FEATURE_PROP_LEVELS` in
`features/config.py`): `used` with cues, and `shown` without them, so the condition that
takes every cue away still shows the same avatar holding the same thing, and the two
conditions differ in what the avatar does, not in what is on the screen. A study step names
its own level, whatever its condition, and the `set_prop` command sets another partway
through a chat (it is refused for a study step's chat, like `set_feature`). The level a task
chat starts at is saved on its run (`ChatRun.prop`), and each reply's timing records the
level it ran at. A chat type lists the levels it takes in `PROP_LEVELS`: all three for a
chat type whose avatar has a prop, and `none` alone for `speech_elicitation`, whose avatar
has none, so its chats record a level too. A chat type without the setting lists nothing.

Each plan is built whole, and `avatar.prop_plan` sends the parts a chat shows:

| | `used` | `shown` | `none` |
|---|---|---|---|
| **`cues`** | The whole plan | The cues' part, and the prop's coming and going: everything but what raises the prop or looks at it. While it thinks, the avatar looks up and aside (`avatar.THINKING_LOOK`) in place of reading its prop | The cues' part, with nothing of the prop |
| **`no_cues`** | The prop's part: its own actions and the looks at it, with no face, movement, or look at the user | The prop's coming and going, and the states. For a map, a card, or a laptop, the first plan brings it out, and every later plan is its states alone | The states alone |

The prop's part of a step is its `prop` action and a `gaze` on a prop's frame
(`PROP_GAZE_FRAMES`), and the cues' part is every other action. Of a `prop` action, `hold`
and `screens` are the prop's coming and going (`PROP_PRESENCE_KEYS`), which a shown prop
keeps, and `raise` is its use. One `raise` is part of the coming: the one beside a `hold`
that brings the prop out says how far raised it comes, so a shown prop keeps that one, and a
laptop that comes out open stays open. The state a step sets is in every part. Two things
are decided where the plan is built, since no rule about actions can tell: the thinking plan
has a look of its own for a prop that isn't in use, and a choice is written onto the card
only while the card is in use (its nod belongs to the writing). The cues that are part of
using the prop (`ItemGlance`, `LandmarkGlance`, `DirectionGlance`) act only while it is in
use.

A prop held through the chat rests somewhere between turns, at each level it is out at. The
map and the card rest lowered at both (`avatar.PROP_RESTS_LOWERED`, what `PropSetting` takes
when it is given nothing else). A chat type whose prop rests raised names where (`rests`):
the Negotiation avatar's laptop has its lid open while it is only shown, and half shut
between turns while it is in use.

Set partway through a chat, the prop goes at once to where its new level leaves it, with a
plan of its own (`avatar.prop_level_plan`): put away, brought back out as its new level
rests it, or moved to where that level rests with the eyes off it. Like any newer plan, that
one drops the waiting steps of a reply's plan still under way, so a change during a reply
can cost that reply its last steps. A chat type opts in by listing its levels, building the
setting with the prop its avatar holds, and sending every plan as its chat shows it:

```python
PROP_LEVELS = PROP_LEVELS_WITH_PROP

self.props = PropSetting(self, held=MAP_TASK_PROP)
self.cues  = [TurnState(self), self.backchannels, self.overlap, BackToListening(self, shown=self.shown), LandmarkGlance(self), DirectionGlance(self)]

# In `start()`: the first plan picks the prop up, unless the chat has none
await send_avatar_plan(self.consumer, self.shown(start_plan()))
self.props.live = True

# Every plan, as this chat shows it
def shown(self, plan: AvatarPlan) -> AvatarPlan:
    return prop_plan(plan, self.with_cues, self.props.level)
```

**Negotiation's props.** A planning chat reaches every plan with its prop through one
object, `self.plans` (`PropPlans` in `planning/behaviors.py`): the start, the thinking plan,
a reply's plan, an intro line's, a choice settled after its reply, and the plan after a
cancelled reply. `PlanningHarness._prop_plans` picks it, and gives the card's (`CardPlans`).
`NegotiationHarness` overrides that for an avatar drawn with a laptop and hologram screens
(`NEGOTIATION_PROP_AVATARS`, the Robot): the member of staff the avatar plays works at its
system. It has a set of plans for each of the two (`LaptopPlans` and `ScreenPlans` in
`negotiation/behaviors.py`, by name in `NEGOTIATION_PROP_PLANS`), and one setting names the
one a chat uses:

```python
# negotiation/harness.py: "laptop" or "hologram"
NEGOTIATION_PROP = "laptop"
```

Any other avatar keeps the card, since its client would refuse a plan that names either. A
turn reads the same way with both props: the wait always looks the same, and the first
moment of the reply shows what kind of reply it is. The two share that part of their plans
(the reply's, an intro line's, and a choice settled late), and each has its own start and
its own thinking plan.

The laptop, the prop a chat uses, stays beside the avatar through the chat, like a front
desk's computer. Its lid is half shut between turns (`NEGOTIATION_LAPTOP_REST_RAISE`) and
opens all the way while the avatar works at it. The client types whenever the avatar looks
at its open laptop, so no plan asks for the typing:

| When | In use | Shown | None |
|---|---|---|---|
| The chat starts | The laptop slides up, and its lid opens halfway | It slides up, and its lid opens all the way | No laptop |
| A reply is worked out | The lid opens as the avatar turns to it, in one step, and it types and reads for as long as the wait lasts | Nothing moves. The eyes go up and aside, away from it (with cues) | The eyes go up and aside (with cues) |
| The reply's voice starts | It looks back at the user with the reply's reaction, and the lid goes back to half 1.6 s in | The reaction and the look at the user (with cues) | The same |
| The exchange settled an item | It is still at the laptop as the voice starts, typing the choice in, and nods, then looks up 1.3 s in, and the lid goes back to half 2 s in | As any reply | As any reply |
| The reply brings up a limit (it mentions a constraint of the avatar's, or picks `check_card`) | It keeps reading the laptop for the first 0.9 s of the reply, then looks up | As any reply | As any reply |
| The intro's "how it works" line | The lid opens 0.7 s in, with one look at the laptop, and goes back to half 0.3 s before the line ends | As any line | As any line |
| Newer speech cancels the reply | The lid goes back to half at once, and the eyes are let go | The eyes are let go (with cues) | The same |

The hologram screens, kept as the other choice, are never held: the right screen is what the
avatar can offer and the left one is the customer's booking, and they come out only for a
turn:

| When | In use | Shown | None |
|---|---|---|---|
| The chat starts | Nothing is picked up | The same | The same |
| A reply is worked out | The right screen opens as the avatar turns to it. When the wait goes on, the left one opens too, and it goes from one to the other | The right screen opens, and the eyes go up and aside, away from it (with cues) | No screen. The eyes go up and aside (with cues) |
| The reply's voice starts | It looks back at the user with the reply's reaction, and the screens close 1.6 s in | The same, without a look to turn back from | The reaction and the look at the user (with cues) |
| The exchange settled an item | The booking opens as the voice starts: it turns to the left screen and nods, then looks up 1.3 s in, and the screens close 2 s in | As any reply | As any reply |
| The reply brings up a limit (it mentions a constraint of the avatar's, or picks `check_card`) | It keeps reading the right screen for the first 0.9 s of the reply, then looks up | As any reply | As any reply |
| The intro's "how it works" line | Both screens open 0.7 s in, with one look at them, and close 0.3 s before the line ends | They open and close the same way, unwatched | No screen |
| Newer speech cancels the reply | The screens close at once, and the eyes are let go | The screen closes | Nothing (the eyes are let go, with cues) |

Neither prop is looked at for a word the user says: `ItemGlance` belongs to the card, which
has a line for each item (`PropPlans.GLANCES`). Both props' frames were tuned on the prop
preview page first (`frontend/src/pages/avatar_demo/prop_preview/utils/negotiationTurns.ts`),
and the plans here send the same ones, so a timing changed in one should change in the other.
A chat type that gives its avatar another prop writes a set of plans like these two. It
brings the prop out and puts it away with `hold`. A prop that rests raised says so beside
that `hold` and in its `RESTS`, and every other `raise` is the prop's use, which a shown
prop doesn't get. Its gaze frames go in `PROP_GAZE_FRAMES`.

**The intro.** A task chat type can open with the shared intro (`intro/flow.py`). The
avatar says hello and what the task is, and asks whether the user has done one before.
One LLM call reads each answer and picks what comes next: begin ("Great, let's begin!" and
the task's own first line), explain how the task works and ask if they're ready, answer a
question about it from those rules, give them time, or, when the answer already starts the
task (a direction, an idea for the plan), let the task answer it. Every line but an answer
to a question is fixed, so every participant hears the same words: the shared ones in
`intro/prompts.py`, and the chat type's own in its `IntroScript` (what the task is, how it
works, its first line, and what an answer that starts the task holds). A nudge while the
intro waits asks its question again, and a reading that fails asks the user to say that
again (a specified fallback, logged once).

The intro explains the task rather than acting as a cue, so its switch lists both conditions,
and it is decided as the chat starts: it isn't in `self.features`, and no command switches
it. Intro turns skip the reply gate. Its state lives in the chat type's own state (`intro`,
None for a chat without one), so it moves on only once a reply is saved, and the task history
keeps what it learned (`intro_record`). A chat type opts in with its lines, and runs the intro
first in `generate`:

```python
self.intro = Intro(self, MAP_TASK_INTRO)
self.state = MapTaskState(..., intro=self.intro.initial_state())

# In generate (its `start()` asks for the opening turn with `self.request_turn()`)
intro = self.state.intro
if (intro is not None) and intro.running:
    turn = await self.intro.take_turn(attempt, intro)
    if turn.message is not None: return self._intro_outcome(turn)  # The intro's reply: nothing else changes
    intro = turn.state                                              # The answer starts the task: the task's reply carries this
```

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Monitoring                                                                       -->
<!-- -------------------------------------------------------------------------------- -->
## Monitoring

A chat type with state worth watching returns it from `monitor_view()` as a JSON
object with a `kind` (its own chat type name). The admin listener gets it as a
`task_monitor` frame twice over: from `on_reply_saved` whenever a saved reply
changes the state (`ChatConsumer.broadcast_task_monitor`, to every listener), and
as each listener joins (the listener sends the primary connection a
`ws.listener_joined` event, and `ChatConsumer.ws_listener_joined` answers that
listener alone). The admin live chat page shows each kind it knows in its own tab
(`frontend/src/pages/admin/components/LiveSidePanel.tsx`). Only the listeners get
it: the participant's client never sees it.

The Map Task's view is both maps, where the avatar is, every spot it has
stopped at, and each saved reply (`map_task/harness.py`, and its README).

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- The End of a Chat                                                                -->
<!-- -------------------------------------------------------------------------------- -->
## The end of a chat

A chat ends normally in one of three ways: the client sends `end_chat`, a reply's
`close_after` ends it once the reply has gone out, or whoever monitors it ends it (an admin
listener's `end_chat` command, or a study session's researcher skipping or restarting the
chat's step or ending its session). All go through `ChatConsumer.end_chat`, which saves how
the chat ended (`ChatSession.end_reason`: `client`, `task`, or `listener`), sends the
harness's `reveal_view()` (when it returns one) as a `task_reveal` frame, then `chat_ended`
unless the client itself asked, then closes the socket with code `1000`; `disconnect` does
the rest. A failure to save the reason, or to build or send those frames, is logged, and the
socket still closes. A study step can keep the reveal from going out (`show_reveal`). A planning chat (`cooperative_planning`, `negotiation`) ends itself once the user approves
the finished plan, and `map_task` once the avatar reaches the finish or the user confirms it's
there (`map_task/finish.py`).

The reveal is what the participant is shown once the chat is over, so their page can keep the
task on screen and fill in what they couldn't see (`consumers/HARNESS_PROTOCOL.md` §14):

| Chat type | Its reveal |
|---|---|
| `map_task` | The avatar's map, and the path it took |
| `cooperative_planning`, `negotiation` | The avatar's brief and constraints, each marked if it mentioned it |
| `speech_elicitation` | Every thread: the question that opened it, and what each reply on it did |

It goes only to the participant's own client, and only as the chat ends. The completed task
history (below) stays private to staff, and to linked caregivers and researchers.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Planning Chat Types                                                              -->
<!-- -------------------------------------------------------------------------------- -->
## Planning chat types

Some chat types are the same task underneath: the two sides agree on one choice for each
item of a scenario, each with private constraints, while the participant's card fills in.
What they share is in `planning/`, which is not a chat type itself (the registry never
lists `PlanningHarness`). Each planning chat type is a small folder that subclasses it:

| A planning chat type supplies | Where |
|---|---|
| Its name, its variants, and its scenario files (`scenarios/`, with `de/` and `el/`) | Its `harness.py`: `NAME`, `VARIANTS`, and `SCENARIOS`, loaded with `planning/scenarios.py`'s `load_scenarios` |
| Its own words: how the two sides work things out, its reactions and when each fits, its example clarifying questions, the nudge, its notes for the reply check, how the task works (for the intro), the read-back, the fallback line, and the card's labels | One `PlanningStyle` in its `prompts.py`, set as `STYLE` on its harness |

Everything else is the same for each of them, so a fix reaches them all: the plan and the
rules for changing it, the scenario file format, the response schemas, the three pipelines,
the LLM client, the avatar's card and cues, and the whole turn flow (the intro, the reply
gate, the read-back, a reply that was cut off). The card, the reveal, and the task history
each carry the chat type's own name as their `kind`.

There are two, and their rules are the same:

| Chat type | Who the two sides are | What follows from it |
|---|---|---|
| `cooperative_planning` | Two friends planning something together | The avatar talks and reacts like a friend ("Awesome!", heart eyes, a bounce when an item is agreed) |
| `negotiation` | A customer with a problem, and the member of staff who holds the options and the limits | The avatar talks like a polite, patient professional, its reactions leave out the playful ones, and its card and fixed lines address the user formally |

When a planning chat type needs a rule of its own, and not just its own words, it gets its
own version of that one module, instead of a branch on the chat type inside `planning/`.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Adding a Chat Type                                                               -->
<!-- -------------------------------------------------------------------------------- -->
## Adding a chat type

A planning task subclasses `PlanningHarness` instead of following steps 1 to 3 (Planning chat
types, above): its folder holds only its `harness.py`, its `prompts.py`, and its `scenarios/`.

1. Make a folder here named after it, with a `harness.py` whose class subclasses `ChatHarness`.
2. Put everything only it uses in that folder: prompts, response models, API clients, cues, and task data such as maps or scenarios.
3. List its conditions and variants in `CONDITIONS` and `VARIANTS`, and build each condition's `cues` in `__init__`. If it uses shared features, name them in `FEATURES`, in the order `self.features` holds them (`tests/test_chat_types.py` fails when the two differ).
4. Add it to `CHAT_TYPES` in `registry.py`.
5. Add its name to `CLIENT_PROTOCOL.md` §1 and to the table above.
6. Add its modes, with its variants, to `frontend/src/pages/chat/chatModes.ts`, so the chat page can open it.
7. It runs in English until it lists more in `LANGUAGES` (Languages, above, says what each language needs).

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Still to Move                                                                    -->
<!-- -------------------------------------------------------------------------------- -->
## Still to move into this structure

The `activity` chat type wraps code written before harnesses existed. To finish
moving it:

- Move its modules here from `websocket/services/`: `ragChatHelpers.py`,
  `ragChatHelpersMultiAgent.py`, `utils/chatUtils.py`, `utils/jsonParsingUtils.py`,
  and `behavior/activity_chat_close.py`.
- `rag_state` advances while the pipeline generates, before the exchange is saved,
  so a cancelled reply can move the activity on by a turn the user never heard. The
  next state should come back in `ResponseOutcome.state` instead.
- The pipeline returns dicts (`text`, `close_after`, `close_session`, `_llm_log`)
  that `ActivityHarness` translates. It could return a `ResponseOutcome` itself.
- `handle_closing_turn` takes the whole consumer only to read `context_buffer`.
- It reaches the LLM through `services/llm/instructor_client.py` (`LLM_BASE_URL`,
  `LLM_GATEWAY_TOKEN`), while the other chat types use `services/llm/endpoint.py`
  (`IU_URL`, `IU_KEY`).
- The chat page reaches it through `ws/chat/activity/` (its "Memory activity"
  mode in `frontend/src/pages/chat/chatModes.ts`). Once that mode sends
  `chat_type` instead, the route can go, if no robot uses it.

Left as they are for now: the `taskType` and `taskSubtype` fields on `UserSettings`
and `ChatSession`, which the settings page's chat-type form sets. They are separate
from `chat_type`.


<!-- -------------------------------------------------------------------------------- -->
<!-- Completed Task History                                                           -->
<!-- -------------------------------------------------------------------------------- -->
## Completed task history

A task chat's `TaskSnapshot` (on its `ChatRun`, `chat_app/models/runs/`) holds the task
materials and last committed state, in a table of its own so the chat lists never load it.
The consumer stores `history_view()` before the harness starts, and each task reply carries
its proposed snapshot in `ResponseOutcome.task_snapshot`. Saving the exchange also saves
that snapshot, so a failed commit or cancelled generation cannot archive an uncommitted
decision or move. The planning harness also awaits a snapshot write when `reply_then_track`
finishes tracking.

Map Task snapshots include both maps, the follower's full path, each saved reply (the kind
of turn it answered, `route`; what it did, `act`; and the waypoints it added), and how the
task ended (`ended`: `reached_finish`, `giver_confirmed`, or null). Planning
snapshots include the scenario, both sides' constraints, agreements (with the side that first
suggested each), suggestions, refusals (with who suggested each), every
choice either side put forward, the avatar's constraints it mentioned, and the approval stage.
A choice agreed before anyone had put it forward is credited to the user, since it came up
in their message: the avatar's yes is to their idea, and a user's own "let's do X" is often
noted as their yes. Snapshots saved before 2026-11-20 credited the avatar when the user's yes
was the first time a choice came up.
Both also carry the intro's record (`intro`, null for a chat without one): whether the
participant said they had done one before, whether they heard how it works, how many
questions about it they asked, and whether the intro finished.
Speech elicitation snapshots include the topic (its opening question and fresh angles), every
thread with what each reply on it did, how many questions asked about a misheard word, and
whether the participant said they wanted to stop. This is the final state, not a replayable
sequence of task events.

Staff, and linked caregivers and researchers, read `/api/chatsession/<id>/task-history/`; participants cannot
read this private view, and it is not in the ordinary session serializer. The response is
`{recorded, view}`. When `recorded` is false, an older session may identify the current
materials for its registered variant, but its results (path and replies, decisions, or
threads) remain unknown. The admin task details page labels these as current materials, never
as an archived outcome. Fields added to a snapshot later are absent from the ones saved before.

Staff open a task chat's history from its completed-chat page, through a button styled like its
chat type, on the task details page (`frontend/src/pages/admin/AdminTaskDetails.tsx`). Each
chat type has its own view (`frontend/src/pages/admin/components/task_details/`):

| Chat type | What its task details show |
|---|---|
| `map_task` | How far from the finish the avatar stopped, its path's length against the route, how the task ended, the turns by kind and the replies by act, how the intro went, both maps as one, and each map with what differs |
| `cooperative_planning`, `negotiation` | The items agreed, each side's ideas and turned-down ones, the avatar's constraints it mentioned, how the intro went, both sides' materials, and each decision with who suggested what |
| `speech_elicitation` | The threads and follow-ups, the participant's average answer, the held replies (from each reply's saved timing), the replies by kind, each thread, and the topic |
