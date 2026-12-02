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

Staff and researchers reach both from the admin **Studies** tab
(`frontend/src/pages/admin/study/`): the Protocols page and its designer, and the Library
page, which shows every file as a participant sees it in each language.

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
 │
+├── questionnaires/                # One file per questionnaire; its name is its id
 │   ├── sample_pre_session.json    # Made-up stand-ins for trying the study pages, one of each kind
 │   ├── sample_mid_session.json    #   (replace them once the approved questionnaires arrive)
 │   ├── sample_post_session.json
 │   ├── de/                        # The German translation of each file, under the same name
 │   └── el/                        # The Greek translation of each file
 │
+└── text_pages/                    # One file per page of text; its name is its id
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
reads, changes, copies, and deletes any of them.

Each step has a `kind`, and every kind has `gate`: when `true`, the participant's screen
asks them to wait before that step until the researcher releases it.

| `kind` | Its other keys |
|---|---|
| `questionnaire` | `questionnaire`: the id of a file in `questionnaires/` |
| `text_page` | `text_page`: the id of a file in `text_pages/` (instructions, or a break: the file says which) |
| `chat` | `chat_type`, `condition`, `variant`, `features`, `subtitles`, `avatar`, `show_reveal` (below) |

A `chat` step holds everything one chat runs with:

| Key | Meaning |
|---|---|
| `chat_type` | The chat type that runs: a name in `websocket/harnesses/registry.py` |
| `condition` | Its cue set, one of the chat type's `CONDITIONS` (`cues` or `no_cues`) |
| `variant` | Its task content, one of the chat type's `VARIANTS`: a map, a scenario, or a topic |
| `features` | Each of the chat type's shared features (`FEATURES`: backchannels, the two reply checks, overlap), `true` or `false`, as the chat starts. Each one is switched on its own, whatever the condition |
| `subtitles` | Whether the participant's page shows the caption |
| `avatar` | The avatar shown, one of `ChatRun.AVATAR_CHOICES`, or `""` for the account's own |
| `show_reveal` | Whether the participant is shown the task's reveal once the chat ends (the avatar's map and path, its card, or the threads) |

```json
[
    {"kind": "questionnaire", "questionnaire": "sample_pre_session", "gate": false},
    {"kind": "chat", "chat_type": "map_task", "condition": "cues", "variant": "hcrc_3",
     "features": {"backchannels": true, "turn_end": true, "misheard": true, "overlap": false},
     "subtitles": false, "avatar": "", "show_reveal": false, "gate": false},
    {"kind": "text_page", "text_page": "sample_break", "gate": true}
]
```

`check_steps` (`protocols.py`) is the one way steps are saved, and it returns each step
whole. It refuses with one sentence for each problem, naming its step ("Step 3: the
library has no text page `old_break`.", "Step 1, `gate`: Input should be a valid boolean."):

* a key it doesn't know, or a value of another type (`"true"` for `true`);
* a chat type, condition, variant, or avatar that doesn't exist, and a questionnaire or
  text page the library doesn't have;
* a chat step that leaves out its condition, its variant, or any of its chat type's
  features. Nothing a chat runs with is left to a default, so a saved step never changes
  meaning when a default does. (A chat type without conditions, variants, or features
  takes `""` and `{}`.)

Only `gate`, `subtitles`, `avatar`, and `show_reveal` have defaults (off, off, the
account's own, off).

**Locking.** A locked protocol refuses every change but its lock, and can't be deleted.
Locking is by hand: a researcher locks a protocol once it is final, and unlocks it, or
duplicates it and changes the copy, to make changes.

**Copying.** A duplicate has the same steps and settings, a name of its own ("Order A
(copy)"), no lock, and whoever copied it as its maker.

**A step whose file was removed** stays saved as it is. The designer flags it, and the
protocol can't be saved again until the step names a file the library has.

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
<!-- Questionnaire Files                                                              -->
<!-- -------------------------------------------------------------------------------- -->
## Questionnaire files

| Key | Meaning |
|---|---|
| `description` | What it is and where it comes from. Only researchers see it |
| `kind` | `pre_session`, `mid_session`, or `post_session`: when in a session it is meant for. The pickers group by it; several files may share a kind |
| `version` | A whole number. Raise it by one whenever a question, an option, or a scale changes, in the English file and every translation. Each saved set of answers records it |
| `title` | The heading participants see |
| `intro` | A paragraph under the heading (optional) |
| `sections` | One or more groups of questions |

A **section** has `items` (one or more questions), and optionally a `title`, a `text`
(a paragraph under the title), and a `scale` that its rating items share.

An **item** is one question. Every item has an `id` (what its answer is saved under,
different from every other id in the file) and a `type`, and may set `"required": false`.
Items need an answer unless they say otherwise.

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

The format has no "other, please say which" option and no questions that appear only
after a certain answer. Follow a choice with an optional `text` item instead.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Text Page Files                                                                  -->
<!-- -------------------------------------------------------------------------------- -->
## Text page files

A text page is a page of text. The participant's page adds the Continue button under it.

| Key | Meaning |
|---|---|
| `description` | What it is for. Only researchers see it |
| `kind` | `instructions` or `break`: what the page is. The study pages never say "text page": they name a page by its kind ("Instructions", "Break"), draw it with that kind's icon, and group the Library and the pickers by it |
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
  `required`, limits, a questionnaire's `version`, and a file's `kind`. Loading refuses a
  translation that differs, naming the file. Answers are saved by item and option id, so
  they mean the same in every language.
* **A missing translation is not an error when the backend starts.** The Library page
  flags the file, and `chat_app/tests/test_study_library.py` fails until every file has
  every language.
* The German and Greek address the participant formally (Sie, εσείς), like the chats.

NOTE: The German and Greek stand-ins were written alongside the code, not by a native
      speaker. Each file's `description` says so.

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
`low`, `high`, and `labels` (`null` when only its ends are named), whichever way the
file wrote it.

`frontend/src/api/models.ts` mirrors these shapes (`Questionnaire`, `QuestionItem`,
`RatingScale`, `StudyTextPage`, `StudyLibrary`), and
`frontend/src/components/study/` draws them.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Answers                                                                          -->
<!-- -------------------------------------------------------------------------------- -->
## Answers

A participant's answers to one questionnaire are one object, by item id. An item left
unanswered has no entry at all.

| Item `type` | Its answer | Example |
|---|---|---|
| `rating` | The point's number | `4` |
| `choice` | The option's id | `"weekly"` |
| `multi_choice` | A list of option ids, one or more, none repeated | `["phone", "car"]` |
| `text` | The words typed, not blank, at most `STUDY_ANSWER_MAX_CHARS` (2,000) characters | `"It was fun."` |
| `number` | The number typed, whole unless the item says otherwise, inside its limits | `67` |

`answer_errors(questionnaire, answers)` returns what is wrong, by item id, and nothing
when the answers are fine:

| Error | Meaning |
|---|---|
| `required` | The item needs an answer and has no entry |
| `invalid` | The entry isn't a real answer to that item (the wrong kind of value, an unknown option, a number outside the limits, blank text) |
| `unknown_item` | The entry's id isn't an item of this questionnaire |

The errors are codes, not messages: the participant's page words each one in their
language (`frontend/src/components/study/formText.ts`).

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Adding or Changing a File                                                        -->
<!-- -------------------------------------------------------------------------------- -->
## Adding or changing a file

1. Write the English file in `questionnaires/` or `text_pages/`, named for its id.
2. Add its German and Greek copies in `de/` and `el/`, under the same file name, with
   only the wording changed.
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
| `chat_app/tests/test_study_library.py` | Every shipped file has every language; what loading refuses (a translation that changes more than wording, an unknown key, a rating without a scale, a repeated id, a text page without a kind); what a client is sent; answer checking for each item type; and who may read the library |
| `chat_app/tests/test_study_protocols.py` | What a step may hold for each kind, and what `check_steps` refuses; who reaches protocols; saving one whole; locking; and copying |
| `chat_app/websocket/tests/test_chat_types.py` | Each chat type's `FEATURES` names exactly the shared features it builds |
