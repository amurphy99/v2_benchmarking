# Speech System // Study Library <br> `backend/chat_app/services/study/..`

What a study protocol shows a participant besides the chats: its **questionnaires** and
its **screens** (instructions, breaks). Each one is a JSON file in this folder, written
and reviewed like code, so the repository's history records exactly what participants
were shown. `library.py` loads and checks every file as the backend starts, and checks
a participant's answers against the questionnaire they answer.

Staff and researchers see every file, as a participant sees it in each language, on the
admin **Studies** tab (`frontend/src/pages/admin/study/AdminStudyLibrary.tsx`).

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
 │
+├── questionnaires/                # One file per questionnaire; its name is its id
 │   ├── sample_pre_session.json    # Made-up stand-ins for trying the study pages, one of each kind
 │   ├── sample_mid_session.json    #   (replace them once the approved questionnaires arrive)
 │   ├── sample_post_session.json
 │   ├── de/                        # The German translation of each file, under the same name
 │   └── el/                        # The Greek translation of each file
 │
+└── screens/                       # One file per screen; its name is its id
     ├── sample_break.json          # A made-up stand-in for a break between two rounds of tasks
     ├── de/
     └── el/
```

A file's name, without `.json`, is its **id**: what a protocol refers to it by. Ids are
lowercase letters, digits, and underscores, starting with a letter.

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
<!-- Screen Files                                                                     -->
<!-- -------------------------------------------------------------------------------- -->
## Screen files

A screen is a page of text. The participant's page adds the Continue button under it.

| Key | Meaning |
|---|---|
| `description` | What it is for. Only researchers see it |
| `title` | The heading participants see |
| `blocks` | One or more of: `{"type": "text", "text"}` (a paragraph), `{"type": "heading", "text"}` (a smaller heading), `{"type": "list", "items": [...]}` (a list of points) |

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Translations                                                                     -->
<!-- -------------------------------------------------------------------------------- -->
## Translations

The files in `questionnaires/` and `screens/` are the English ones. A translation is a
whole copy of its file in `<content language>/<id>.json` (`de/`, `el/`; the content
languages are the chats' own, `websocket/harnesses/languages.py`).

* **A translation changes only wording**: `description`, `title`, `intro`, every `text`
  and `label`, and a scale's `low`, `high`, and `labels`. Everything else must match the
  English file, in the same order: ids, types, options, each scale's size and start,
  `required`, limits, and `version`. Loading refuses a translation that differs, naming
  the file. Answers are saved by item and option id, so they mean the same in every
  language.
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
    "screens"        : [{"id": "sample_break", "translations": {"en": {...}, "de": {...}, "el": {...}}}]
}
```

A screen is sent as its file is written. A questionnaire goes through
`questionnaire_view`, which differs from the file in one way: **every rating carries the
scale it is rated on**, and `shared` says whether that scale is its section's (the
section's own `scale` key is left out). A scale is always sent with `points`, `start`,
`low`, `high`, and `labels` (`null` when only its ends are named), whichever way the
file wrote it.

`frontend/src/api/models.ts` mirrors these shapes (`Questionnaire`, `QuestionItem`,
`RatingScale`, `StudyScreen`, `StudyLibrary`), and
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

1. Write the English file in `questionnaires/` or `screens/`, named for its id.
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
| `chat_app/tests/test_study_library.py` | Every shipped file has every language; what loading refuses (a translation that changes more than wording, an unknown key, a rating without a scale, a repeated id); what a client is sent; answer checking for each item type; and who may read the library |
