# Speech System // Studies <br> `backend/chat_app/services/study/..`

What a study is built from, apart from the chats themselves.

* **The library** is what a study shows a participant besides the chats: its
  **questionnaires** and its **text pages** (a page of instructions, or a break). Each
  one is a JSON file in this folder, written and reviewed like code, so the repository's
  history records exactly what participants were shown. `library.py` loads and checks every file as the
  backend starts, and checks a participant's answers against the questionnaire they
  answer.
* **A protocol** is the ordered list of steps one study session runs: questionnaires and
  text pages from the library, and chats with everything they run with. Researchers build
  protocols on the designer page, and `protocols.py` checks every step before one is
  saved.
* **A session** is one participant going through a protocol on a study account. A
  researcher starts it, the participant's page shows one step at a time, and the
  researcher can release, skip, or restart a step, or end the session. `sessions.py`
  starts a session and makes every move through one, and `participant_view.py` builds
  what the participant's page is sent.

Staff and researchers reach all three from the admin **Studies** tab
(`frontend/src/pages/admin/study/`). Its own tabs are, in order: the Protocols page,
where it opens, which leads to each protocol's designer; the Study Materials page, which
shows every file in the library as a participant sees it in each language, and what every
speech task variant holds ("Speech task materials", below; the study pages, and the
refusals they show, call the library "the study materials"); and the
Study Sessions page, which lists every session and starts one, and leads to each
session's own page, which follows it live and steers it. A study account itself opens
one page, `/study` (`frontend/src/pages/study/`), which shows whatever step its session
is on ("The participant's page", below).

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Files                                                                            -->
<!-- -------------------------------------------------------------------------------- -->
## Files

```diff
backend/chat_app/services/study/
 ├── README.md                      # This file
 ├── __init__.py
+├── library.py                     # The file formats, loading and checking every file, client views, and answer checking
+├── protocols.py                   # A protocol step's shape for each kind, and the checks before one is saved
+├── sessions.py                    # Starting a session, where each step stands, and every move through one
+├── participant_view.py            # What a study account's page is sent about its session
+├── task_materials.py              # What every speech task variant holds, for the Study Materials page
 │
+├── questionnaires/                # One file per questionnaire; its name is its id
 │   ├── pre_session.json           # The study's own questionnaires, as drafts: long on purpose until the
 │   ├── mid_session.json           #   approved versions are settled, and English only so far (a German
 │   ├── post_session.json          #   or Greek session shows them in English: Translations, below)
 │   ├── sample_pre_session.json    # Made-up stand-ins from before those drafts, one of each kind, in all
 │   ├── sample_mid_session.json    #   three languages
 │   ├── sample_post_session.json
 │   ├── de/                        # The German translation of each file, under the same name
 │   └── el/                        # The Greek translation of each file
 │
+└── text_pages/                    # One file per page of text; its name is its id
     ├── round_1.json               # Placeholders for the page before each round of the study: one short
     ├── round_2.json               #   paragraph each, and English only so far
     ├── sample_break.json          # A made-up stand-in for a break between two rounds of tasks
     ├── sample_instructions.json   # A made-up stand-in for the instructions before a speech task
     ├── de/
     └── el/
```

A file's name, without `.json`, is its **id**: what a protocol refers to it by. Ids are
lowercase letters, digits, and underscores, starting with a letter.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Protocols                                                                        -->
<!-- -------------------------------------------------------------------------------- -->
## Protocols

A protocol is one `StudyProtocol` row (`chat_app/models/study.py`): a `name` (no two
share one), the researcher's own `description`, `show_progress` (whether the participant
sees "Part 3 of 10"), `locked`, who made it, and its `steps`, a JSON list in the order a
participant meets them. Protocols are one shared set: every researcher and staff member
reads, changes, copies, and deletes any of them. Every database starts with the protocols
in `management/seed_data/study_protocols.json`: startup creates each one no protocol has
the name of yet, and never changes one that exists (`management/README.md`, "Seeded Study
Protocols").

Each step has a `kind`, and every kind has `gate`: when `true`, the participant's screen
asks them to wait before that step until the researcher releases it.

| `kind` | Its other keys |
|---|---|
| `questionnaire` | `questionnaire`: the id of a file in `questionnaires/` |
| `text_page` | `text_page`: the id of a file in `text_pages/` (instructions, or a break: the file says which) |
| `chat` | `chat_type`, `condition`, `variant`, `features`, `prop`, `subtitles`, `avatar`, `show_reveal` (below) |

A `chat` step holds everything one chat runs with:

| Key | Meaning |
|---|---|
| `chat_type` | The chat type that runs: a name in `websocket/harnesses/registry.py` |
| `condition` | Its cue set, one of the chat type's `CONDITIONS` (`cues` or `no_cues`) |
| `variant` | Its task content, one of the chat type's `VARIANTS`: a map, a scenario, or a topic |
| `features` | Each of the chat type's shared features (`FEATURES`: backchannels, the two reply checks, overlap, and state lights), `true` or `false`, as the chat starts. Each one is switched on its own, whatever the condition |
| `prop` | The level its avatar's prop starts at, one of the chat type's `PROP_LEVELS`: `none` (no prop at all), `shown` (the avatar holds it or has it out, and never uses it), or `used` (it also raises it, reads it, and looks at it as the turn goes). A chat type whose avatar has a map or a card takes any of the three, whatever its condition; `speech_elicitation`, whose avatar has no prop, takes only `none` |
| `subtitles` | Whether the participant's page shows the caption |
| `avatar` | The avatar shown, one of `ChatRun.AVATAR_CHOICES`, or `""` for the account's own |
| `show_reveal` | Whether the participant is shown the task's reveal once the chat ends (the avatar's map and path, its card, or the threads) |

```json
[
    {"kind": "questionnaire", "questionnaire": "sample_pre_session", "gate": false},
    {"kind": "chat", "chat_type": "map_task", "condition": "cues", "variant": "hcrc_3",
     "features": {"backchannels": true, "turn_end": true, "misheard": true, "overlap": false, "state_lights": true},
     "prop": "used", "subtitles": false, "avatar": "", "show_reveal": false, "gate": false},
    {"kind": "text_page", "text_page": "sample_break", "gate": true}
]
```

`check_steps` (`protocols.py`) is the one way steps are saved, and it returns each step
whole. It refuses with one sentence for each problem, naming its step ("Step 3: the study
materials have no text page `old_break`.", "Step 1, `gate`: Input should be a valid
boolean."):

* a key it doesn't know, or a value of another type (`"true"` for `true`);
* a chat type, condition, variant, prop level, or avatar that doesn't exist, and a
  questionnaire or text page the library doesn't have;
* a chat step that leaves out its condition, its variant, any of its chat type's features,
  or its prop's level. Nothing a chat runs with is left to a default, so a saved step never
  changes meaning when a default does. (A chat type without conditions, variants, features,
  or a prop setting takes `""`, `{}`, and `""`.)

Because a step names every feature, a chat type that gains one needs a data migration that
adds the new switch to every saved chat step: in `StudyProtocol.steps`, and in each session's
own copy (`StudyStep.config`). `migrations/0015_state_lights_step_switch.py` is the worked
example. It adds the switch as off, so no protocol that was already designed changes.
`migrations/0018_prop_step_setting.py` does the same for a new key, `prop`, and it does
change one thing in a protocol that was already designed. A step with cues gets `used`, as
it ran before. A step without cues gets `shown`, where its avatar had no prop before the
setting existed: it now holds its map or card and leaves it alone. Set such a step to `none`
to run it exactly as it ran before.

Only `gate`, `subtitles`, `avatar`, and `show_reveal` have defaults (off, off, the
account's own, off).

**Locking.** A locked protocol refuses every change but its lock, and can't be deleted.
Locking is by hand: a researcher locks a protocol once it is final, and unlocks it, or
duplicates it and changes the copy, to make changes. A session keeps its own copy of the
steps it started with, so changing an unlocked protocol never changes a session that ran.

**Deleting.** A protocol a session was started from can't be deleted, locked or not.

**Copying.** A duplicate has the same steps and settings, a name of its own ("Order A
(copy)"), no lock, and whoever copied it as its maker.

**A step whose file was removed** stays saved as it is. The designer flags it, and the
protocol can't be saved again, or start a session, until the step names a file the
library has.

| Endpoint (`api/study/views.py`; staff and researchers) | Does |
|---|---|
| `GET /api/study/protocols/` | Every protocol, by name |
| `POST /api/study/protocols/` | A new protocol |
| `GET`, `PUT`, `PATCH`, `DELETE /api/study/protocols/<id>/` | Read one, save it whole, change part of it (such as its lock), or delete it |
| `POST /api/study/protocols/<id>/duplicate/` | An unlocked copy |

`frontend/src/api/models.ts` mirrors a protocol and its steps (`StudyProtocol`,
`ProtocolStep`). The designer offers the chat types, versions, and features the chat page
itself lists (`frontend/src/pages/chat/chatModes.ts`), which copies them from the
harnesses.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Sessions                                                                         -->
<!-- -------------------------------------------------------------------------------- -->
## Sessions

A session is one `StudySession` row (`chat_app/models/study.py`): the study account it
runs on, the protocol it was started from, the participant's ID as the researcher typed
it, a pilot mark, the researcher's notes, its language, and its status (`active`,
`completed`, or `ended_early`). Each of its steps is a `StudyStep` row holding the
session's own copy of that step (`config`), so a protocol changed later never changes a
session that ran.

### Starting one

A researcher starts a session on one of the study accounts linked to them (staff: on any
study account), from any protocol, with a participant ID. An ID can be used again: for a
returning participant, or a second try after a session that failed. `StudyService.start`
refuses, with one sentence for each reason, when:

* the account is already in a session (one participant at a time on an account);
* the protocol has no steps, or a step no longer passes `check_steps` (a file or a
  variant was removed since it was saved);
* a chat type in the protocol doesn't run in the account's language. An account set to a
  language no chat runs in can't run a session.

The session's language is the account's when it starts, and stays that for all of it: its
pages, its answers, and its chats, whatever the account is set to afterwards.

**A questionnaire or text page that isn't translated yet doesn't refuse a session**, so a
protocol can be tried in German or Greek before its files are (`sessions.shown_file`):

* The start form warns of it first, naming each such step, and the session's page marks
  each one "Shown in English". Starting is still allowed, pilot or not.
* Each such file is shown in English, under one line in the page's own language saying it
  isn't translated yet. Everything else is in the session's language: the page's own
  words, the files that are translated, and the chats.
* A questionnaire's answers record the language they were read in (`en-US`), not the
  session's.

TODO: This is for trying the German and Greek sessions while their files are still being
      translated. Before real data collection, refuse an untranslated file again (a pilot
      session excepted), in `sessions.runnable_steps` and `sessions.shown_file`.

### Where a step stands

A session is on its first step still `pending`. That step's state says what the
participant's page shows (`sessions.step_state`):

| State | Meaning |
|---|---|
| `gated` | Its `gate` is on, and the researcher hasn't released it. The page asks the participant to wait |
| `ready` | Open: a page of text or a questionnaire to show, or a chat to start |
| `running` | A chat step whose chat is going on |
| `ended` | A chat step whose chat ended normally, with the participant having spoken. The page offers Continue |
| `interrupted` | A chat step whose chat stopped any other way, or in which the participant never spoke. The page offers Try again |

Every other step is `waiting` (not reached yet), `completed`, or `skipped`. Once a session
is over it is on no step, so a step it left pending is `waiting`: it was never done.

### The participant's moves

| Move | Allowed when | Does |
|---|---|---|
| Continue (`complete`) | The step the session is on is a text page that is `ready`, or a chat step that is `ended` | Completes the step |
| Answers (`response`) | It is a questionnaire that is `ready` | Checks the answers (`answer_errors`). Any that are missing or not valid save nothing. Otherwise saves them as the step's `QuestionnaireResponse`, with the file's version and the language it was shown in (the session's, or English for a file not translated into it yet), and completes the step |

Completing the last step still to do finishes the session (`completed`).

### The researcher's moves

| Move | Allowed when | Does |
|---|---|---|
| Release | The step is still to do, has a gate, and hasn't been released. A later step can be released ahead of time | Opens the step as soon as the session is on it |
| Skip | The step is still to do, whether the session is on it yet or not | Marks it `skipped`, and ends a chat going on in it. Skipping the last step still to do finishes the session |
| Restart | The participant has reached the step: it is done, skipped, or the one the session is on | Puts it back as it was when the session began (below) |
| End chat | A chat is going on in the step | Ends that chat normally and leaves the step as it is: the participant continues from it if they spoke, and can try again if they didn't |
| End | The session is running | Marks it `ended_early`, and ends a chat going on in it. Its steps stay as they were |

A session that is over takes no move. Its participant ID, pilot mark, and notes can still
be corrected.

**Restart.** The step is to do again, so the session goes back to it, and afterwards on to
the next step still to do: steps the participant already finished stay finished. A step
with a gate waits for its release again. Restart refuses:

* a step the participant hasn't reached yet;
* a questionnaire whose answers were submitted (a submitted questionnaire is never
  reopened; one that was skipped can be put back);
* any step while a chat is going on in another one, which is the step the participant is
  on. End that chat first (End chat, above), then restart.

### A chat step's attempts

The participant's page opens a chat step's chat with the `study_step` query parameter in
place of a chat type, a condition, or a variant (`CLIENT_PROTOCOL.md` §1, Step 6). The
step supplies the chat type, the condition, the variant, every feature switch, and the
session's language (`StudyService.chat_for`), so the participant's browser is never told
the condition. A study account can open no other chat.

* **Each connection is one attempt.** The chat's `ChatRun` names the step
  (`ChatRun.study_step`), and a step's attempts are numbered in the order they began.
  Every attempt is kept, including one in which the participant never spoke: a chat
  without speech is otherwise deleted as it closes.
* **A step takes a new attempt** while it is `ready` or `interrupted`. One opened while
  another is `running` replaces it, as a new connection replaces an older one for any
  account. A step that is `gated` or `ended` refuses the connection.
* **What counts as done.** The step is `ended` when its latest attempt ended normally
  (`ChatSession.end_reason` is `client`, `task`, or `listener`) and holds a turn of the
  participant's (words said over the avatar only to show they were listening don't
  count). A normal end is saved the moment it happens, so Continue doesn't wait for the
  recording to be stored.
* **After a restart**, the earlier attempts stay on record and keep their numbers, but
  only attempts that began after it decide the step's state (`counts` in the API).
* **The run records what ran**: the step's condition, variant, switches
  (`ChatRun.features`), and prop level (`ChatRun.prop`), its `subtitles`, and its avatar
  (the one the client reports when the step leaves the avatar to the account). The chat
  never starts in debug mode, whatever the account's switch says.
* **The switches hold.** The `set_feature` and `set_prop` commands are refused in a study
  step's chat, from its own client and from an admin listener alike, so the chat runs as its
  step says from start to end. A listener is told which step the chat runs as (`session_info.study_step`),
  and the live chat page then shows the switches without letting them be changed.
* **The reveal.** A step with `show_reveal` off never sends the task's reveal
  (`task_reveal`) to the participant's browser.

Skipping or restarting a step, or ending its session, ends a chat going on in it: once
the move is saved, the chat's connection is told to end normally (`ws.end_chat` on the
chat's control group), and the chat records `listener` as how it ended. End chat sends the
same and changes nothing else. This reaches the chat because the REST API and the chat
sockets share one process's channel layer.

### Endpoints

For staff and researchers (`api/study/views.py`). A researcher reaches only the sessions
on study accounts linked to them (`Access`); staff reach every one.

| Endpoint | Does |
|---|---|
| `GET /api/study/sessions/` | The caller's sessions, newest first, each as a summary with `steps_total`, `steps_done`, and `current_step` |
| `POST /api/study/sessions/` | Start one: `{"profile", "protocol", "participant_code", "is_pilot", "notes"}` (the last two are optional) |
| `GET /api/study/sessions/<id>/` | One session whole: every step with its `config`, `status`, `state`, timestamps, `attempts`, `response`, and `untranslated` (its file has no copy in the session's language, so the English one is shown) |
| `PATCH /api/study/sessions/<id>/` | Correct its `participant_code`, `is_pilot`, or `notes` |
| `POST /api/study/sessions/<id>/end/` | End it early |
| `POST /api/study/sessions/<id>/steps/<step>/release/`, `skip/`, `restart/`, `end-chat/` | The researcher's moves on one step |

Everything but the list answers with the session whole, as the request left it. A move
that is refused is a 400 whose body is a list of sentences saying why.

A running session's `current_step` is the step it is on: `{"id", "position", "config",
"state"}`, enough for the Study Sessions table to say what the participant is doing and
whether they are waiting for the researcher. It is `null` once the session is over.

Each of a chat step's `attempts` is `{"number", "chat_session", "started_at", "ended_at",
"end_reason", "running", "spoke", "counts"}`, and `chat_session` is the id the admin chat
pages open. An answered questionnaire's `response` is `{"questionnaire", "version",
"language", "answers", "submitted_at"}`.

`frontend/src/api/models.ts` mirrors these (`StudySessionSummary`, `StudySession`,
`StudyStep`, `StudyAttempt`, `StudyResponse`), and
`frontend/src/pages/admin/study/sessionStates.ts` has the pages' words for each state and
each way a chat ends.

For the study account itself:

| Endpoint | Does |
|---|---|
| `GET /api/study/session/` | What its page shows now (below). The page asks every few seconds, so a release, a skip, or the next participant's session shows up without a reload |
| `POST /api/study/session/steps/<step>/complete/` | Continue from a text page, or from a chat that ended normally |
| `POST /api/study/session/steps/<step>/response/` | Hand in `{"answers": {<item id>: <answer>}}`. Answers that are missing or not valid are a 400 with `{"answers": {<item id>: <error>}}` |

Each answers with what the page shows next (`participant_view.py`):

```json
{"session": null, "content_language": "de"}
{"session": {"id": 12, "status": "completed", "ended_at": "2026-12-02T15:04:05Z"}, "content_language": "de"}
{"session": {"id": 12, "status": "active", "language": "de-DE", "progress": {"part": 3, "of": 10},
             "step": {"id": 87, "state": "gated"}},
 "content_language": "de"}
{"session": {"id": 12, "status": "active", "language": "de-DE", "progress": {"part": 3, "of": 10},
             "step": {"id": 87, "state": "ready", "kind": "chat",
                      "chat": {"chat_type": "map_task", "avatar": "", "subtitles": false, "show_reveal": false}}},
 "content_language": "de"}
{"session": {"id": 12, "status": "active", "language": "de-DE", "progress": {"part": 4, "of": 10},
             "step": {"id": 88, "state": "ready", "kind": "questionnaire", "untranslated": false,
                      "questionnaire": {"kind": "mid_session", "version": 1, "title": "...", "intro": "...", "sections": [...]}}},
 "content_language": "de"}
```

* `session` is `null` until a session has run on the account. A session that is over
  stays the answer, with only its id, how it ended, and when, until the next one starts.
* `progress` is `null` when the protocol's `show_progress` was off as the session started.
* A step waiting for its release carries only its id and state. An open one adds its
  `kind` and, under that kind's name, what the page draws: `text_page` (the file, in the
  session's language), `questionnaire` (as `questionnaire_view` sends it), or `chat`
  (how the chat is shown). The files' `description`, which is for researchers, is left
  out.
* A text page or a questionnaire also says whether it is `untranslated`: a file that
  has no copy in the session's language yet, sent in English (Starting one, above). `content_language` is still the session's.
* **It never carries a chat step's condition, variant, or feature switches.**
* The first time a step is sent open is saved as when the participant got it
  (`StudyStep.opened_at`).
* `content_language` is the content language (`en`, `de`, or `el`) the page's own words
  are in. It is the latest session's, running or over, so the thank-you is in the
  language the session ran in. Before any session has run on the account, it is the
  account's own, so the participant waits in their language. (An account set to a
  language no chat runs in gets `en`. No session can start on it.)

`frontend/src/api/models.ts` mirrors these (`StudyParticipantView`, `StudyShownSession`,
`StudyShownStep`, `StudyChatShown`, and `ContentLanguage`).

### The participant's page

`/study` (`frontend/src/pages/study/`) is all a study account can open. It asks
`GET /api/study/session/` every 3 seconds and shows what the answer says:

| The answer | The page |
|---|---|
| No session yet | Please wait. Log out is offered here, and only while no session is running |
| A step waiting for its release | Please wait for the researcher |
| A text page | The page, and Continue (`complete`) |
| A questionnaire | One section at a time, with Back and Next, and Submit on the last (`response`). Next checks that section's required questions first. Answers the backend refuses are marked on the first section that has one. A question that waits on an earlier answer appears once that answer is given, and what was answered to it is dropped if the earlier answer changes |
| A chat step | The chat page's own stage under the task's plain name ("Map task": never its research name, its variant, or its condition), with no setup, debug panel, or navigation. Its socket sends `study_step`, the avatar it shows, and the step's `subtitles` |
| A session that is over | A thank you, which stays until the next session starts |

* **Answers that aren't submitted yet live only in the page.** They stay while the session
  shows another step (a researcher restarting an earlier one), a reload loses them, and
  they are dropped the moment the session is over, since the next one is another
  participant's.
* **Once a chat closes, the page asks again at once** and follows the step's state:
  `ended` offers Continue, `ready` (a researcher restarted the step) gives the task a
  fresh start by itself, and anything else offers Try again. Each try opens a new
  connection, so it is a new attempt.
* **A page reloaded on a chat step** shows the stage again with Start, with a line saying
  the last try didn't finish when the step is `interrupted`. Reloaded on an `ended` step,
  it shows only Continue: nothing of the chat is left to show, including its reveal.
* **The page speaks one language**, the one `content_language` names. Three files hold
  the words the frontend adds around what the backend sends, each with one table per
  content language:

  | File (`frontend/src/`) | Its words |
  |---|---|
  | `pages/study/studyText.ts` | The page's own: please wait, thank you, its buttons, a task's plain name, the lines around a speech task, and the question before ending one |
  | `components/study/formText.ts` | The questionnaire form's: "optional", and what it says under a question that needs an answer or whose answer was refused. The Study Materials preview uses them too, in the previewed language |
  | `pages/chat/chatText.ts` | The chat stage's: its status and buttons, the caption, and each task panel's headings and legend. The study page hands the stage its language; the regular chat page hands it none, so there it stays English |

  German and Greek address the participant formally (Sie, εσείς), and a line that names
  a button uses that button's own word. A new content language needs a table in all
  three files and its code in `ContentLanguage` (`api/models.ts`). Nothing checks this,
  and a page asked for words it doesn't have fails rather than falling back to English.
* **Before its first answer the page doesn't know its language**, so it shows a spinner
  and no words. If the backend can't be reached at all, it says so in English.
* **A file that isn't translated yet** reaches the page in English (`untranslated`).
  The page shows it under one line of its own, in the session's language, saying so
  (`untranslated` in `studyText.ts`). Its buttons, and the form's own words, stay in the
  session's language.

NOTE: The page's German and Greek were written alongside the code, not by a native
      speaker, like the stand-in files (Translations, below). Have a native speaker
      review all three files before participants see them.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Questionnaire Files                                                              -->
<!-- -------------------------------------------------------------------------------- -->
## Questionnaire files

| Key | Meaning |
|---|---|
| `description` | What it is for, in a sentence or two. Only researchers see it, on the Study Materials page and the designer's picker |
| `kind` | `pre_session`, `mid_session`, or `post_session`: when in a session it is meant for. The pickers group by it; several files may share a kind |
| `version` | A whole number. Raise it by one whenever a question, an option, or a scale changes, in the English file and every translation. Each saved set of answers records it |
| `title` | The heading participants see |
| `intro` | A paragraph under the heading (optional) |
| `sections` | One or more groups of questions |

A **section** has `items` (one or more questions), and optionally a `title`, a `text`
(a paragraph under the title), and a `scale` that its rating items share. The
participant's page shows one section at a time.

An **item** is one question. Every item has an `id` (what its answer is saved under,
different from every other id in the file) and a `type`, and may set `"required": false`.
Items need an answer unless they say otherwise. An item may also carry `show_if`, to be
asked only after a certain answer (below).

| `type` | Asks for | Its other keys |
|---|---|---|
| `rating` | A point on a scale | `text` (the statement rated), `scale` (its own; without one it uses its section's) |
| `choice` | One option | `text`, `options`: two or more of `{"id", "label"}` |
| `multi_choice` | Any number of options | The same as `choice` |
| `text` | Words typed in | `text`, `long` (`true` for a box of several lines) |
| `number` | A number typed in | `text`, `min`, `max` (both optional), `whole` (`false` to allow decimals) |

A **scale** is written one of two ways:

```json
{"points": 5, "low": "Strongly disagree", "high": "Strongly agree"}
{"labels": ["Never", "Rarely", "Sometimes", "Often", "Always"]}
```

The first names only its two ends, and its points are numbered. The second names every
point. A scale has 2 to 11 points. Its first point's number is 1 unless the scale says
`"start": 0` (for a 0 to 10 scale).

A scale written either way may add `apart`: one more answer that is not a point, such as
"Didn't notice" or "Prefer not to say". It is drawn set apart from the points, and saved
as its id, never as a number, so it can't be averaged in with them:

```json
{"labels": ["Very distracting", "Somewhat distracting", "Neither", "Somewhat helpful", "Very helpful"],
 "apart": {"id": "didnt_notice", "label": "Didn't notice"}}
```

Ratings next to each other that share their section's scale are drawn as one grid, with
the scale's words once above the columns. A rating with a scale of its own is drawn on a
line of its own, between its two end words. Such a rating may leave out `text`: it is
then a pair of opposite words ("Unfriendly" to "Friendly"), and the scale's ends are the
whole question.

```json
{
    "title" : "The avatar",
    "text"  : "How much do you agree with each statement?",
    "scale" : {"points": 5, "low": "Strongly disagree", "high": "Strongly agree"},
    "items" : [
        {"id": "understood_me", "type": "rating", "text": "The avatar understood what I said."},
        {"id": "listened",      "type": "rating", "text": "The avatar seemed to be listening to me."},
        {"id": "cold_warm",     "type": "rating", "scale": {"points": 7, "low": "Cold", "high": "Warm"}},
        {"id": "comments",      "type": "text", "long": true, "required": false, "text": "Anything else?"}
    ]
}
```

**A question asked only after a certain answer** carries `show_if`: the `item` it waits
on, and `any_of` that item's options. It is asked once the participant has picked any one
of them, and not before. The item it waits on is a `choice` or a `multi_choice` that comes
earlier in the file, in any section.

```json
{"id": "problems",      "type": "choice", "text": "Did you have any technical problems?", "options": [{"id": "yes", "label": "Yes"}, {"id": "no", "label": "No"}]},
{"id": "problems_what", "type": "text",   "text": "What happened?", "long": true, "show_if": {"item": "problems", "any_of": ["yes"]}}
```

* `required` applies while the question is asked. One that isn't asked takes no answer,
  and the page drops what was answered to it when the earlier answer changes.
* "Other, please specify" is written this way: an `other` option, then a `text` item that
  waits on it.
* A condition is one earlier item and some of its options. There is no "and" between
  conditions, and none on a rating, on typed words, or on a number.
* Every section keeps at least one item without a condition, so its page always has a
  question to show.

Items are always shown in the file's order: the format has no random order.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Text Page Files                                                                  -->
<!-- -------------------------------------------------------------------------------- -->
## Text page files

A text page is a page of text. The participant's page adds the Continue button under it.

| Key | Meaning |
|---|---|
| `description` | What it is for. Only researchers see it |
| `kind` | `instructions` or `break`: what the page is. The study pages never say "text page": they name a page by its kind ("Instructions", "Break"), draw it with that kind's icon, and group the pickers by it. The Study Materials page lists both kinds under its Info Pages tab, grouped the same way |
| `title` | The heading participants see |
| `blocks` | One or more of: `{"type": "text", "text"}` (a paragraph), `{"type": "heading", "text"}` (a smaller heading), `{"type": "list", "items": [...]}` (a list of points) |

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Translations                                                                     -->
<!-- -------------------------------------------------------------------------------- -->
## Translations

The files in `questionnaires/` and `text_pages/` are the English ones. A translation is a
whole copy of its file in `<content language>/<id>.json` (`de/`, `el/`; the content
languages are the chats' own, `websocket/harnesses/languages.py`).

* **A translation changes only wording**: `description`, `title`, `intro`, every `text`
  and `label`, and a scale's `low`, `high`, and `labels`. Everything else must match the
  English file, in the same order: ids, types, options, each scale's size and start,
  `required`, each condition (`show_if`), limits, a questionnaire's `version`, and a
  file's `kind`. Loading refuses a translation that differs, naming the file. Answers are
  saved by item and option id, so they mean the same in every language.
* **A missing translation is not an error**, when the backend starts or in the tests: a
  file can go in before its translations are written. The Study Materials page flags the
  file, and a session in a language it lacks is shown the English file (Sessions,
  "Starting one").
* The German and Greek address the participant formally (Sie, εσείς), like the chats.

NOTE: The German and Greek stand-ins were written alongside the code, not by a native
      speaker. Each file's `description` says so. The study's own questionnaires
      (`pre_session`, `mid_session`, `post_session`) and round pages (`round_1`,
      `round_2`) are English only so far.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Speech Task Materials                                                            -->
<!-- -------------------------------------------------------------------------------- -->
## Speech task materials

A protocol's chat step names a chat type and one of its variants (a map, a scenario, a
topic). Those are not library files: each chat type keeps its own in its harness folder
(`websocket/harnesses/README.md`). The Study Materials page shows them beside the library,
from `GET /api/study/tasks/` (staff and researchers; `task_materials.py`):

```json
{"tasks": [
    {"chat_type": "map_task",             "variants": [{"id": "demo",         "translations": {"en": {...}, "de": {...}, "el": {...}}}]},
    {"chat_type": "cooperative_planning", "variants": [{"id": "dinner_party", "translations": {"en": {...}, "de": {...}, "el": {...}}}]},
    {"chat_type": "negotiation",          "variants": [{"id": "hotel_room",   "translations": {"en": {...}, "de": {...}, "el": {...}}}]},
    {"chat_type": "speech_elicitation",   "variants": [{"id": "pet_person",   "translations": {"en": {...}, "de": {...}, "el": {...}}}]}
]}
```

Variants are in the order clients pick them, each in every content language its chat type
runs in, as the chats loaded them when the backend started. What one holds depends on its
chat type:

| Chat type | One variant in one language |
|---|---|
| `map_task` | `description` (where the map comes from), `giver` and `follower` (the participant's map with its route, and the avatar's with its start, as clients draw them), and `lines` |
| `cooperative_planning`, `negotiation` | `description`, `card` (the participant's card exactly as a chat first sends it: a `task_card` frame's data, with a blank line per item), `avatar` (`brief` and `constraints`, which the participant never sees), `items` (each with its `label` and the other names it is heard as, `also_called`), and `lines` |
| `speech_elicitation` | `opening` (the avatar's first words) and `angles` (the fresh directions the reply prompt offers, which stay in English) |

`lines` are what the avatar opens the task with (`harnesses/features/intro/`): `about`
(what the task is), `rules` (how it works, for someone new to it), and `start` (the task's
own first line). A scenario's also has `closing`, its last line.

A new or changed map, scenario, or topic shows here once the backend has restarted with it.
This answer holds the avatar's map and its private constraints, so a participant's login is
refused, as is a caregiver's.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- What Clients Get                                                                 -->
<!-- -------------------------------------------------------------------------------- -->
## What clients get

`GET /api/study/library/` (staff and researchers; `api/study/views.py`) returns the whole
library:

```json
{
    "languages"      : ["en", "de", "el"],
    "questionnaires" : [{"id": "sample_pre_session", "kind": "pre_session", "version": 1, "translations": {"en": {...}, "de": {...}, "el": {...}}}],
    "text_pages"     : [{"id": "sample_break", "kind": "break", "translations": {"en": {...}, "de": {...}, "el": {...}}}]
}
```

A text page is sent as its file is written. A questionnaire goes through
`questionnaire_view`, which differs from the file in one way: **every rating carries the
scale it is rated on**, and `shared` says whether that scale is its section's (the
section's own `scale` key is left out). A scale is always sent with `points`, `start`,
`low`, `high`, `labels` (`null` when only its ends are named), and `apart` (`null` when
it has no answer apart from its points), whichever way the file wrote it. Every item is
sent with `show_if` (`null` when it is always asked).

`frontend/src/api/models.ts` mirrors these shapes (`Questionnaire`, `QuestionItem`,
`ShowIf`, `RatingScale`, `StudyTextPage`, `StudyLibrary`), and
`frontend/src/components/study/` draws them.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Answers                                                                          -->
<!-- -------------------------------------------------------------------------------- -->
## Answers

A participant's answers to one questionnaire are one object, by item id. An item left
unanswered, or never asked, has no entry at all.

| Item `type` | Its answer | Example |
|---|---|---|
| `rating` | The point's number, or the id of its scale's `apart` answer | `4`, `"didnt_notice"` |
| `choice` | The option's id | `"weekly"` |
| `multi_choice` | A list of option ids, one or more, none repeated | `["phone", "car"]` |
| `text` | The words typed, not blank, at most `STUDY_ANSWER_MAX_CHARS` (2,000) characters | `"It was fun."` |
| `number` | The number typed, whole unless the item says otherwise, inside its limits | `67` |

`answer_errors(questionnaire, answers)` returns what is wrong, by item id, and nothing
when the answers are fine:

| Error | Meaning |
|---|---|
| `required` | The item needs an answer and has no entry |
| `invalid` | The entry isn't a real answer to that item (the wrong kind of value, an unknown option, a number outside the limits, blank text), or the item wasn't asked |
| `unknown_item` | The entry's id isn't an item of this questionnaire |

The errors are codes, not messages: the participant's page words each one in their
language (`frontend/src/components/study/formText.ts`).

**Which questions were asked** follows from the answers themselves. An item with
`show_if` is asked when the answer to the item it waits on is, or includes, one of the
options it names (`library.is_asked`). `required` applies only then, and an entry for an
item that wasn't asked is refused. The form applies the same rule (`isAsked` in
`frontend/src/components/study/questionnaireAnswers.ts`), and drops an answer the moment
its question stops being asked, so it never hands one in.

Answers that pass are saved as they were sent, in the questionnaire step's
`QuestionnaireResponse.answers`, beside the file's id and `version` and the language it
was shown in. A choice is saved by its option id, and a rating by its point's number or
its scale's `apart` id, so an answer means the same in every language.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Adding or Changing a File                                                        -->
<!-- -------------------------------------------------------------------------------- -->
## Adding or changing a file

1. Write the English file in `questionnaires/` or `text_pages/`, named for its id.
2. Add its German and Greek copies in `de/` and `el/`, under the same file name, with
   only the wording changed. A file can go in without them: until they exist, a session
   in those languages shows the English file.
3. When changing a questionnaire that participants may already have answered, raise its
   `version` in all three files. A wording fix that changes what a question asks counts.
4. Restart the backend. A file it can't use stops the startup, naming the file and the
   key at fault.
5. Check each language on the admin Studies tab.
6. Run the tests (below).

A file's id is what protocols refer to it by, so renaming a file is the same as removing
it and adding another.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Tests                                                                            -->
<!-- -------------------------------------------------------------------------------- -->
## Tests

| File | Covers |
|---|---|
| `chat_app/tests/test_study_library.py` | No shipped translation is left in English; what loading refuses (a translation that changes more than wording, an unknown key, a rating without a scale, a repeated id, a condition that reads no earlier choice, a text page without a kind); what a client is sent; answer checking for each item type, for a question that wasn't asked, and for a scale's answer apart from its points; and who may read the library |
| `chat_app/tests/test_study_task_materials.py` | Every variant of the three task chat types is sent in each language; a map's two maps and opening lines; a scenario's starting card, the avatar's side, and its lines; a topic's opening and angles; and who may read them |
| `chat_app/tests/test_study_protocols.py` | What a step may hold for each kind, and what `check_steps` refuses; who reaches protocols; saving one whole; locking; and copying |
| `chat_app/tests/test_study_sessions.py` | Starting a session: what it copies, and what is refused (a busy account, an account that isn't the caller's study account, a protocol that can't run, a chat type missing the language); a session starting before its files are translated; who reaches sessions; and each of the researcher's moves |
| `chat_app/tests/test_study_participant.py` | What the participant's page is sent and never sent, in the session's language, an untranslated file coming in English with its answers saying so, which language the page's own words are in, and what each of the participant's moves needs |
| `chat_app/tests/test_study_chat_steps.py` | How a chat step's state follows its attempts (and a restart), a move ending the chat going on in its step, End chat, and which chat a connection may open as a step |
| `chat_app/tests/test_chat_end_reasons.py` | A chat's end reason is saved once and kept, and a chat without speech is deleted unless it is an attempt at a study step |
| `chat_app/websocket/tests/test_study_chat.py` | Real chat sockets: what a step's chat runs and records, what closes with `4005`, the reason each kind of end records, the reveal switch, the locked feature switches, and a session move or End chat ending the chat in its step (from the service, and from a researcher's own HTTP request) |
| `chat_app/websocket/tests/test_chat_types.py` | Each chat type's `FEATURES` names exactly the shared features it builds, and a step's switches replace the ones its condition sets |
