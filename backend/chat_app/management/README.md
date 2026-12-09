# Speech System // Data Seeding <br> `backend/chat_app/management/..`

On startup, Django runs `close_stale_sessions` and then `seed_demo`. The first command marks sessions orphaned by the earlier backend process inactive. The seed command safely ensures configured accounts, the study protocols every database starts with ("Seeded Study Protocols", below), and three optional categories of demo data exist:

|     | Path           | Source tag    | Used for                                                                  |
|-----|----------------|---------------|---------------------------------------------------------------------------|
| 1   | **transcript** | `transcript`  | A real, pre-recorded chat with audio + word-level timestamps + biomarker scores. Used as the **demo/reference data** for workshops and the Transcript Playback page. |
| 2   | sample         | `demo`        | Random sentences inserted as chats to fill the user-facing UI. Hidden from admin views. |
| 3   | analyzed       | `analyzed`    | Fixed text-only transcripts with post-chat analysis fields filled out. Copied from real test conversations. |

This README focuses on the **transcript** path, since that's the one we actually have to add source data files for. The other two run entirely from tracked data in the repo by default.

<br>

## How to Run

The seed command runs automatically when the backend container starts (via the entrypoint script), and is also runnable manually:

```sh
python manage.py seed_demo
```

Three values in `backend/.env` control which optional fixture datasets are ensured:
```text
SEED_UI_SAMPLE_DATA       = true   # creates missing random UI chats/reminders/RAG fixtures
SEED_ANALYZED_CHAT_DATA   = true   # creates the fixed analyzed chats when absent
SEED_TRANSCRIPT_CHAT_DATA = true   # creates each missing transcript/audio fixture
```

These are create-if-missing settings, not replacement switches. They are safe to leave enabled across restarts: existing profiles, chats, reminders, and recording objects are preserved. Set one to `false` when that environment should not contain the corresponding fixture dataset at all.

`seed_demo` does not provide an automatic deletion or replacement mode. During disposable development, deliberately reset the database if the entire fixture set needs to be rebuilt. Once real data matters, make any fixture replacement a separate, explicitly reviewed maintenance operation.

<br>

## Persistence and Reset Rules

| Data category | What startup may create or refresh | What startup never resets |
|---------------|------------------------------------|---------------------------|
| Primary and secondary admins | Missing Django users, configured names/permissions/passwords, and workshop caregiver access | Accounts, profiles they own or can access, chats, settings, and recordings |
| Workshop demo login | Missing user/account/profile and individually missing transcript fixtures | Existing webapp chats, transcript chats, and recording objects |
| Buddy robot login | Missing user/account/profile and configured credentials | Every chat, setting, and recording linked to Buddy |
| Random UI fixture owners | Missing user/account/profile, complete random-chat set when absent, and individually missing reminders/RAG rows | Existing sessions and later edits to reminders/RAG instructions |
| Analyzed fixture owner | Missing user/account/profile and complete analyzed-chat set when absent | Real `source="webapp"` chats and existing `source="analyzed"` fixtures |
| Study protocols | Each protocol in `seed_data/study_protocols.json` whose name no protocol has yet | Every saved protocol, including a seeded one that was changed, locked, or used by sessions since |

The only automatic startup state transition outside this table is `close_stale_sessions`: it marks `is_active=True` sessions from the previous backend process inactive because their WebSockets no longer exist. Each one ends when it was last used (`ChatSession.last_used_at`: its latest message, or its start with none), not at startup, which can come hours later. It does not delete those sessions or their messages/audio.

To deliberately rebuild everything while the database is still disposable, use the separately reviewed database-reset workflow. Do not add deletion back to `seed_demo`; a fixture flag is intentionally incapable of deleting production data.

<br>

## Code File Layout

```diff

backend/chat_app/management/
 ├── README.md                       # This file
 ├── __init__.py
 │
 ├── commands/
 │   ├── __init__.py
+│   └── seed_demo.py                # The "python manage.py seed_demo" entrypoint
 │
 └── seed_data/
     ├── __init__.py
     │
+    ├── transcript.py               # Loads a real chat (CSV transcript + WAV + biomarker CSVs)
+    ├── analyzed.py                 # Loads fixed text transcripts and runs post-chat analysis
+    ├── sample.py                   # Random demo data (chats, reminders, images, RAG, activities)
+    ├── study_protocols.json        # The study protocols every database starts with
     │
     └── transcript_data/
         ├── data.py                 # Constants (USERNAMES, BIOMARKERS, DEMO_MESSAGES, DEMO_IMAGES, etc.)
         ├── examples.json           # Fixed text transcripts consumed by analyzed.py
         │
         └── test_transcripts/
+            └── test_01/            # One folder per pre-recorded chat (see "Reference Data" below)

```

<details closed> <summary> What each file does: </summary>

| File | Responsibility |
|------|----------------|
| `commands/close_stale_sessions.py` | Startup recovery command. Marks sessions from the previous backend process inactive, each ending when it was last used, without mixing that behavior into data seeding. |
| `commands/seed_demo.py` | Non-destructive Django management command. Ensures persistent environment accounts, fixture owners, and any enabled create-if-missing datasets. |
| `seed_data/transcript.py` | Reads a folder under `test_transcripts/`, creates one `ChatSession` with messages/words/biomarkers, and persists its WAV through the configured local or GCS recording store. |
| `seed_data/analyzed.py` | Reads `examples.json`, creates one `ChatSession` per entry with messages, dummy biomarker scores, and runs `post_chat_analysis()` to fill summary / sentiment / risk fields. |
| `seed_data/sample.py` | Exports `seed_chats`, `seed_images`, `seed_reminders`, `seed_activities`, `seed_rag_instructions`. Random demo data populated from constants in `data.py`. |
| `seed_data/study_protocols.json` | The study protocols `seed_demo` creates when no protocol has their name: each one's `name`, `description` (the researcher's notes), `show_progress`, and `steps`. |
| `seed_data/transcript_data/data.py` | Shared constants. `BIOMARKERS`, `USERNAMES`, `DEMO_MESSAGES`, `DEMO_IMAGES`, `DEMO_RAG_*`. |
| `seed_data/transcript_data/examples.json` | Source data for the `analyzed.py` path. Array of `{date_offset_days, messages: [{role, content}, ...]}`. |

</details>

<br>

## Reference Data — Transcript Folder Layout

Each pre-recorded chat lives in its own folder under `seed_data/transcript_data/test_transcripts/`. The seed command auto-discovers files by name within the folder.

```diff

seed_data/transcript_data/test_transcripts/
 └── test_01/                          # <- name of the folder is passed to seed_transcript_chat()
+    ├── transcript_config.json        # Session metadata      (REQUIRED)
+    ├── me_test_01.csv                # Word-level transcript (REQUIRED)
+    ├── me_test_01.wav                # Audio recording       (REQUIRED)
     │
+    ├── biomarker_prosody.csv         # Pre-generated biomarker scores (OPTIONAL, one per type)
+    ├── biomarker_alteredgrammar.csv
+    ├── biomarker_<type>.csv          # ... and any other valid biomarker type
     │
     └── (any extra files in the folder are ignored)

```


### `transcript_config.json` 

<details closed> <summary> Details </summary>

Metadata for the session. Filenames must match the actual files in the folder.
```json
{
  "speaker_map"      : { "Guest-1": "user", "Guest-2": "assistant" },
  "trans_filename"   : "me_test_01.csv",
  "audio_filename"   : "me_test_01.wav",
  "chat_datetime"    : "March 27, 2026 2:56 PM",
  "date_offset_days" : 5,
  "post_chat_analysis": {
    "summary"     : "Summary of the conversation...",
    "topics"      : ["Family", "Gardening"],
    "sentiment"   : "Positive",
    "emotion"     : "Joy",
    "risk_rating" : 1,
    "risk_quotes" : [],
    "risk_reason" : "No concerning statements were identified."
  }
}
```
- `speaker_map` - maps each `speaker_id` value in the transcript CSV to `"user"` or `"assistant"`.
- `chat_datetime` - wall-clock time the chat occurred. Used as the session date and the `SessionAudio.started_at` playback anchor.
- `date_offset_days` - fallback if `chat_datetime` is omitted; places the chat that many days before today.
- `post_chat_analysis` - optional saved output from the post-chat analysis workflow.
  When supplied, all seven fields are required and seeding skips the post-chat LLM
  calls. When omitted, seeding runs the analysis normally so a new transcript can
  still be loaded before its result is copied into the config.

<hr>
</details>



### `<transcript>.csv` (word-level transcript)

<details closed> <summary> Details </summary>

One row per word. Columns:
```
speaker_id, word, start_time, end_time, confidence, uttID, full_text
```
- `start_time` / `end_time` — seconds from the start of the audio.
- `uttID` — utterance ID. Words sharing the same `uttID` are grouped into one `ChatMessage`.
- `full_text` — the full utterance with punctuation (used as `ChatMessage.content`). If absent, the words are joined with spaces.

**Required columns:** `speaker_id`, `word`, `uttID`. Every row must have these.

**Optional columns:** `start_time`, `end_time`, `confidence`, `full_text`. Missing
values are tolerated row-by-row:
- Missing word `start_time` / `end_time` are interpolated evenly between any
  surrounding words that DO have timestamps (utterance start / end are used as
  virtual anchors). If an entire utterance is untimed, it borrows its bounds
  from the previous / next utterance's timestamps.
- Missing `confidence` is stored as `NULL`.
- Missing `full_text` falls back to joining the row's `word` values with spaces.

Word-level click-to-seek still works for interpolated words — the seek time
is approximate, but the audio playback continues correctly from there.

<hr>
</details>



### `<audio>.wav`

<details closed> <summary> Details </summary>

The actual recording. Copied into Django media storage at `media/recordings/<filename>` and protected by the same admin/owner JWT check used for live recordings (see [`backend/media_view.py`](../../backend/media_view.py)).

<hr>
</details>



### `biomarker_<type>.csv` (optional, one per biomarker type)

<details closed> <summary> Details </summary>

Pre-generated biomarker scores from your offline analysis. Auto-discovered - drop in as many `biomarker_*.csv` files as you want.

**Filename convention** — the `<type>` part of the filename must be one of the valid biomarker keys defined in [`chat_app/models/chat.py`](../models/chat.py) `ChatBiomarkerScore.BIOMARKER_CHOICES`:

| Filename                       | `score_type` recorded |
|--------------------------------|----------------------|
| `biomarker_alteredgrammar.csv` | `alteredgrammar`     |
| `biomarker_anomia.csv`         | `anomia`             |
| `biomarker_pragmatic.csv`      | `pragmatic`          |
| `biomarker_pronunciation.csv`  | `pronunciation`      |
| `biomarker_prosody.csv`        | `prosody`            |
| `biomarker_turntaking.csv`     | `turntaking`         |
| `biomarker_perplexity.csv`     | `perplexity`         |

Unknown types are skipped with a warning in the logs.

**Columns:**
```
start_time, end_time, score
```
- `start_time` / `end_time` — seconds from the start of the audio (same time axis as the transcript CSV).
- `score` — float in `[0.0, 1.0]`, where **0.0 = worst (most severe)** and **1.0 = best (least severe)**.

Example:
```csv
start_time,end_time,score
0.50,1.80,0.42
3.20,4.10,0.71
8.10,9.50,0.18
```

<hr>
</details>



<br>

## Environment Variables

The seed command provisions persistent, environment-controlled users from `.env` (in [`backend/.env`](../../.env)):

```
ADMIN_USERNAME_0=...   # primary staff admin; can view all transcripts including the demo
ADMIN_PASSWORD_0=...

ADMIN_USERNAME_1=...   # secondary staff admin with the same workshop access
ADMIN_PASSWORD_1=...

DEMO_USERNAME_0=...    # owns the seeded transcript chat (workshop participant)
DEMO_PASSWORD_0=...

BUDDY_USERNAME=...     # owns an independent profile without seeded chat data
BUDDY_PASSWORD=...

STUDY_CAREGIVER_PASSWORD=...     # first password for the study's researcher login ("study_caregiver_1")
STUDY_PARTICIPANT_PASSWORD=...   # first password shared by the six study participant logins
```

The seeded transcript chat is attached to the **DEMO_USERNAME_0** user's profile. Both configured admin users always get a caregiver account, plus `Access` to that profile when it exists. The Buddy user gets a separate patient profile and no seeded chat sessions. Re-running `seed_demo` can refresh the configured identity fields and environment-managed passwords, but it never deletes data linked to any of these accounts.

The study usernames are fixed in [`seed_demo.py`](commands/seed_demo.py) (`STUDY_RESEARCHER`, `STUDY_PARTICIPANTS`, `STUDY_PROTOCOL_ACCOUNTS`); only their two passwords live in `.env`, and the group is skipped while either is blank. Unlike the other environment accounts, those passwords are set only when an account is first created: staff change them later on the admin Accounts page, and restarts keep that change. The admin, workshop, and Buddy passwords are reapplied from `.env` on every startup, so the Accounts page shows them as read-only.

The study's researcher login keeps the username it was first created with (`study_caregiver_1`, from when it was a caregiver) and has the `researcher` role, which is set on every startup, so a database where it is still a caregiver changes it on its next start. It is not staff, so the Monitor pages show it only its six linked participant logins. They come in two groups:

* **Free testing** (`STUDY_PARTICIPANTS`: `p1_english`, `p2_german`, `p3_greek`): regular accounts on the model defaults (the Smiley avatar, recording off, and English, `en-US`), for trying single chats and speech tasks.
* **Full study sessions** (`STUDY_PROTOCOL_ACCOUNTS`: `us-study-001`, `de-study-001`, `gr-study-001`): study accounts (`Profile.study_account`) that start in their own language (`en-US`, `de-DE`, `el-GR`), with post-chat analysis and recording off. The number leaves room for a second login per language, since an account runs one session at a time.

These settings are only applied when a row is first created, so changes made later on the admin pages survive restarts. Seeding never switches a study account on or off after that.

A caregiver or researcher account may hold `Access` links to any number of participants. Staff accounts (`is_staff`) see every participant without links. Outside of seeding, staff create accounts and change those links on the admin pages; there is no public signup.

The hardcoded `demo_patient` / `demo_caregiver` and `sample_user` / `sample_care` pairs own repository fixture data. Their fixture passwords are only assigned when the users are first created. Seeding does not reset their profiles or any conversations they later accumulate.

Audio file access (see [`backend/media_view.py`](../../backend/media_view.py)) is restricted to:
- Admins (`is_staff = True`), or
- The user who owns the `ChatSession`, unless theirs is a study account (participants share its login), or
- A caregiver or researcher linked to that profile through `Access`.

Any other authenticated user requesting `/media/recordings/<file>.wav?token=...` gets a `403`.

<br>

## What Happens Under the Hood

When the backend container starts, the management commands execute the following steps in order:

1. **`close_stale_sessions`** — marks any `is_active=True` sessions left by the earlier backend process inactive. A restarted process cannot retain the WebSockets that owned them. Each ends when it was last used, not at the restart.

2. **Reference images** — `seed_demo` uses `update_or_create()` for only the known fixture topics. Unrelated `AlbumImage` rows are untouched.

3. **`setup_environment_accounts()`** —
    - Creates or refreshes the two admins, workshop demo user, and Buddy user from `.env` without deleting linked records.
    - Makes the primary admin a Django superuser so it can use the `/cognibot-manage-dashboard/` admin site. Every other environment account is reset to non-superuser on each startup.
    - Gives both admins a caregiver account, links them to the workshop profile, and gives Buddy a separate empty profile.
    - If `SEED_TRANSCRIPT_CHAT_DATA`, calls `seed_transcript_chat()` for every configured source folder. Each importer hashes its WAV and skips that individual fixture when the same recording is already attached to the workshop profile.
    - `seed_transcript_chat` in turn:
      1. Reads `transcript_config.json` and parses the CSV into utterances grouped by `uttID`.
      2. Persists the audio through the configured local/GCS recording store.
      3. Creates the `ChatSession` and a separate `SessionAudio` metadata row for the copied WAV.
      4. Creates one `ChatMessage` per utterance + bulk-inserts `ChatWord` rows (word-level timestamps).
      5. Auto-discovers `biomarker_*.csv` files, parses each, and bulk-inserts `ChatBiomarkerScore` rows anchored at `started_at`.
      6. Loads `post_chat_analysis` from `transcript_config.json` when present;
         otherwise runs `post_chat_analysis()` normally. It then saves the summary,
         sentiment, topics, and risk fields through the standard session helper.

4. **`setup_study_accounts()`** — when both study passwords are set, ensures the study's researcher login and its six participant logins (three for free testing, three study accounts for full sessions), gives each a profile, and links all six to the researcher. Existing links and settings are kept.

5. **`setup_study_protocols()`** — creates each protocol in `seed_data/study_protocols.json` that no protocol has the name of yet, made by the researcher login from step 4 (no one, while the study passwords are blank). See "Seeded Study Protocols", below.

6. **`setup_ui_sample_data()`** — ensures `demo_patient` + `demo_caregiver` and their profile. If `SEED_UI_SAMPLE_DATA`, it creates random `source="demo"` chats only when none exist, adds individually missing named reminders, ensures the shared activity, and creates missing RAG instructions without overwriting later edits.

7. **`setup_analyzed_data()`** — ensures `sample_user` + `sample_care` and their profile. If `SEED_ANALYZED_CHAT_DATA`, it creates the complete `source="analyzed"` fixture set only when that set is absent. Real `source="webapp"` sessions are never selected or deleted.

8. **Temporary cleanup** — removes staff and superuser status from the hardcoded `AdnanSadi2` account, which an earlier version of `seed_demo` promoted. Delete this step once every deployed database has started once with it.

No user, Account, Profile, Access, ChatSession, SessionAudio, recording object, study protocol, or unrelated image is deleted by this workflow.

<br>

## Adding a New Pre-recorded Chat

1. Create a new folder under `seed_data/transcript_data/test_transcripts/` (e.g. `test_02/`).
2. Drop in the four required files (config JSON, transcript CSV, audio WAV) and any `biomarker_<type>.csv` files you have.
3. In [`commands/seed_demo.py`](commands/seed_demo.py), add the folder name to `TRANSCRIPT_FIXTURE_DIRS`. `seed_transcript_chat` receives each folder through its `test_dir` argument.
4. Set `SEED_TRANSCRIPT_CHAT_DATA=true` in `backend/.env` and restart the backend. It is safe to leave enabled: previously imported recordings are recognized by checksum and skipped.

<br>

## Seeded Study Protocols

`seed_data/study_protocols.json` holds the study protocols every database starts with, so a fresh or newly deployed database has them without anyone rebuilding them on the designer. No setting turns them off: every database gets them. The file is a list, and each protocol in it has a `name`, a `description` (the researcher's notes), `show_progress`, and its `steps`, in the shapes [`services/study/README.md`](../services/study/README.md) gives. For now it holds one protocol, "Two-round Test (cues first)".

- **A protocol's name is what identifies it.** `seed_demo` creates a protocol only when no protocol has its name, and never changes or deletes one that exists, so edits made on the designer survive restarts. A seeded protocol that is renamed or deleted comes back at the next startup.
- **Changing the file changes nothing in a database that already has the protocol.** To get a new version there, give it a new name, or delete the old protocol on the designer first (a protocol that is locked, or that a session was started from, can't be deleted).
- **Its steps are checked as the designer checks them** (`check_steps`). A step naming a questionnaire, text page, chat type, condition, or variant that no longer exists stops the startup with the designer's own refusal, and the seeding tests in `chat_app/tests/test_seed_data_safety.py` fail on it first. Update the file whenever a file or variant it names is renamed or removed.

To seed a protocol built on the designer, print it from the database and add the result to the list:

```sh
docker exec backend python manage.py shell -c "import json; from chat_app.models import StudyProtocol; p = StudyProtocol.objects.get(name='Two-round Test (cues first)'); print(json.dumps({'name': p.name, 'description': p.description, 'show_progress': p.show_progress, 'steps': p.steps}, indent=4))"
```
