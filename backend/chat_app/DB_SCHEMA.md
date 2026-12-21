# Database schema

Updated December 20, 2026. This describes the Django model definitions, including
profiling, state authoring, and activity composition. A deployed database changes only when migrations run.

The **main database** (`default`, models in `chat_app/models.py`) owns the source
data. The **vector database** (`vector`, models in `rag_vectorstore/models.py`)
holds search indexes that can be rebuilt. The database router keeps them separate.

## Existing records

| Models | Relationship and main information |
| --- | --- |
| `User`, `Account` | One account per Django login; account role identifies patient, caregiver, or other roles. |
| `Profile` | One participant profile per account: location, birth date, language, recording preference, timezone, and memory revision. An empty timezone means unknown. |
| `Access` | Links another account to a participant with view/full permissions. A caregiver can hold several links; each account/participant pair is unique. |
| `ChatSession` | A participant's conversation: client source, chat type/condition/variant, start/end context, summary, topics, sentiment, emotion, and risk analysis. Only one active session per participant. Timezone fields will hold the session's frozen time context. |
| `ChatMessage`, `ChatWord` | User/assistant text with creation and optional spoken/playback times; individual recognized words with timing and confidence. |
| `ReplyNowEvent` | Session, request time, command source/ID, and requesting account for a manual reply. |
| `SessionAudio` | One recording's storage location, format, duration, size, and checksum per session. Audio bytes live outside the database. |
| `ChatBiomarkerScore` | A session's biomarker measurement, score type, and optional message/time interval. |
| `AlbumImage` | Topic image URL and photographer credit; sessions may reference one. These are not participant photo uploads. |
| `UserSettings`, `Goal`, `Reminder` | One settings row and conversation goal per participant; any number of calendar reminders. |
| `Activity`, `RAGInstructions` | Activity drafts/publications and reusable state templates. New library state names are unique; existing activity-owned state names remain unique within their activity. |
| `ActivityStateBinding` | Ordered reference to a shared state, with an activity-local key, values, optional custom specification, and generation status. |
| `InstructionCompilationJob` | Durable, source-revision-bound instruction compilation with leases/retries. |
| `LLMTurnLog` | Session/user, activity/state progress, latency, and structured planner/responder logs for a saved turn. |

## Activity authoring records

`RAGInstructions` retains its existing activity, identifier, description, source text,
and order for compatibility. New states have no owning activity and are reusable
library templates. Fields separate researcher drafts from live publications:

| Fields | Meaning |
|---|---|
| `revision`, `draft_spec`, `spec_revision` | Optimistic editor revision, validated structured draft, and the revision the specification matches. A stale specification cannot be published. |
| `variable_values` | Current draft's placeholder-name/text pairs, such as `{"topic": "childhood memories"}`. Empty text is allowed. |
| `compilation_status`, `compilation_error` | Queued/running/ready/failed status and concise diagnostic information. |
| `published_definition`, `published_revision` | Last reviewed state snapshot: source instructions/specification, name/text pairs, description, and order. Library publications retain placeholders for activity composition; activity-owned publications remain rendered for compatibility. |
| `published_at`, `published_by` | Publication timestamp and optional staff reviewer. Deleting the reviewer retains the publication. |

Specifications are versioned JSON validated by `services.activity_services.schema.StateDefinition`.
Version 2 contains goals and pacing settings; variable declarations are not part of
the specification. Goals include stable IDs, descriptions, evidence actors, and
required/optional flags. Variables live only in the `variable_values` name/text map.
Every placeholder in source instructions and reviewed goals must have a matching
entry before saving. Values are literal text, including numbers written as text and
multiline content. There are no variable types, labels, descriptions, required flags,
or separate defaults. Reply limits currently
control progression; minimum/target/maximum duration fields are metadata for timed
pacing. There is one retained publication per row, not a complete revision archive.

Older JSON definitions are normalized on read: previous explicit values take
precedence over old defaults, and previously stored numbers/booleans/lists become
their original rendered text. Old declaration metadata is omitted from API results
and removed from the draft when it is saved. Existing rendered publications retain
their text. This JSON contract change adds no model fields or migration files.

`Activity` adds `title`, `description`, and a retained activity-wide `variable_values` compatibility field, plus
`revision`, `published_definition`, `published_revision`, `published_at`, and
`published_by`. New fields have defaults or allow nulls for unattended generated
migrations. A publication freezes the complete ordered, rendered states and their
source IDs/revisions, values, goals, and timing metadata. State edits do not update
that snapshot automatically; adopting newly published state versions produces a new
activity revision. The reviewer foreign key uses SET_NULL.

`ActivityStateBinding` has an activity foreign key (CASCADE), instruction foreign key
(PROTECT), `key`, `instruction_order`, `enabled`, and `variable_values`. It also has
`revision`, `draft_spec`, `spec_fingerprint`, `compilation_status`, and
`compilation_error` for activity-specific goals and pacing. `draft_spec={}` uses the
shared specification. A custom specification is complete, independently editable,
and validated by the same `StateDefinition` contract. Its fingerprint identifies the
published source ID/revision, original instructions/specification, and effective
values/resolved text used to create it. Changed inputs require review or regeneration
before the custom specification can be published. Keys and
orders are each unique per activity. Binding IDs survive saves, reordering, and
renaming, preserving custom goals and queued jobs. Bindings are ordered draft data; disabled states
are omitted from the activity publication. Deleting a referenced state is blocked
until its bindings are removed. An old activity owning a state reused elsewhere is
also protected from cascading that deletion.

The composer edits values per state only. When loading an older activity, existing
activity-wide values are folded into the corresponding state controls and retained
on the next save. For existing API clients, values still resolve in this order:
published state value, retained activity-wide value, and binding override. Validation and literal rendering happen
before publication. A state can be referenced by several activities, and the same
state can appear twice within an activity with different keys and values. Bindings
store no participant progress. Existing activities without a composed publication
retain their activity-owned loading path; publishing a composed definition adopts
the new snapshot path. Study enrollment, scheduling, and durable runs are separate work.

`InstructionCompilationJob` always references an instruction and optionally an
activity-state `binding`. Shared-state jobs have a unique
`(instruction, source_revision)` pair where `binding IS NULL`. Adaptation jobs have
a unique `(binding, source_revision)` pair, using the binding revision. Shared-state
`source` freezes the name, instructions, description, previous specification, and
placeholder names. Adaptation `source` instead freezes the original template/goals,
resolved activity instructions/goals, actual values, source fingerprint, and target
IDs. Both use the same leased queue and high-reasoning client, with separate prompts.
`compiler_version`/`model_name` identify the
compiler. `status`, `attempt_count`, `available_at`, `lease_token`, and
`lease_expires_at` support retries/recovery; `error`, `created_at`, and `finished_at`
record diagnostics. Deleting a placement cascades its adaptation jobs; deleting an
instruction cascades its shared-state jobs. Activity deletion removes its placements,
custom values/goals, published snapshot, and adaptation jobs in one transaction.
Reusable library instructions are preserved. Old activity-owned instructions used
by another activity remain protected, with the deletion rolled back. Late results
cannot recreate deleted customizations. Compilers never publish
their output automatically and cannot commit results against an expired lease or a
newer editor revision. All records use the main database; no vector migration is needed.

## Participant profile records

```mermaid
flowchart LR
    Profile --> ChatSession
    ChatSession --> ChatMessage
    ChatSession --> ProfilingJob
    Profile --> ProfileEntry
    ProfileEntry --> ProfileEvidence
    ChatMessage --> ProfileEvidence
    ProfilingJob --> ProfileEvidence
    ProfileEntry -. scalar ID and revision .-> ProfileEntryEmbedding["ProfileEntryEmbedding (vector DB)"]
```

All four new models have an automatic `id`. Main-database relationships use foreign
keys. The vector table uses scalar IDs because relationships cannot be enforced
across the two databases.

### ProfileEntry — one useful memory

Table: `chat_app_profileentry`.

| Fields | Meaning |
| --- | --- |
| `profile`, `summary`, `tags`, `kind`, `subject` | Owner, self-contained normalized text, topic labels, memory type, and who/what it concerns. Types: fact, preference, story, routine, event, rapport, avoidance. |
| `certainty`, `status`, `revision`, `superseded_by` | Reported/uncertain assertion; active/disputed/superseded memory; revision and optional replacement entry. Replacements must belong to the same participant. |
| `use_policy` | Normal use, participant-initiated only, or excluded. An `avoid` tag is a topic label; this field controls conversational use. |
| `event_date_start`, `event_date_end` | Calendar date or date interval. A single-day event needs only the start date. |
| `event_start_at`, `event_end_at`, `event_timezone` | Optional exact event times and source timezone. Date-only events do not acquire an invented time. |
| `date_precision`, `event_status`, `recurrence_text` | How precisely the date is known; unknown/planned/completed/cancelled status; recurring routine wording. |
| `is_favorite`, `favorite_at`, `last_used_at` | Explicit favorite selection and later conversational use. Mention frequency alone does not establish a favorite. |
| `created_at`, `updated_at` | Record creation and last update, separate from when a memory was mentioned. |

Example: participant 7 has summary **“Plans to attend a wedding on December 15,
2026”**, tags `people` and `routine_plans`, kind `event`, start date `2026-12-15`,
timezone `America/Chicago`, precision `day`, and status `planned`. After that date,
the status remains planned until new evidence says otherwise.

The tag catalog is defined once in [activity_services.profile_schema.ProfileTag](services/activity_services/profile_schema.py).
It supplies the model choices, agent schema, prompt descriptions, and validation.
Each definition includes the stored value, display name, and meaning. One entry
can have several tags without being duplicated.

Activity contracts, literal rendering, composition, and profile-tag definitions live
under `chat_app/services/activity_services/`, alongside the activity authoring and
profiling services/runners. Application code and both database applications' existing
profiling migrations import validators directly from that package. Migration names,
dependencies, and database operations are unchanged; only the Python import paths
were updated. Generated validator references use the same canonical module.

### ProfileEvidence — the original supporting passage

Table: `chat_app_profileevidence`. One entry can accumulate evidence across sessions.

| Fields | Meaning |
| --- | --- |
| `entry`, `message`, `source_job` | The memory, persisted user message, and latest profiling run that validated this evidence. Session and participant follow these relationships. |
| `quote`, `quote_start`, `quote_end`, `context_message_ids` | Exact original wording, character positions (end exclusive), and optional same-session context such as the preceding question. |
| `tags`, `speaker`, `tone`, `life_period`, `is_active` | Per-observation classification and whether it still contributes to the profile. Speaker may be participant, care partner, or unknown. |
| `observed_at`, `timezone_name`, `timestamp_source` | When it was said, its timezone, and whether timing came from speech, message creation, or the original import. |
| `temporal_expression`, `temporal_reference_at`, `temporal_resolution` | Original date wording, reference time used to interpret it, and resolution explanation or remaining ambiguity. |
| `created_at` | When the evidence record was saved. |

For the wedding entry, the quote could be **“I have a wedding to attend in a
week.”**, with positions `0` through `37` (end exclusive), expression `in a week`, and reference
time on December 8. This remains separate from the normalized December 15 entry.

Tone is positive, neutral, negative, mixed, or unknown. Life period is childhood,
teens, young adult, midlife, recent, mixed, or unknown. Keeping these on each
observation preserves changes across conversations.

Mention statistics are calculated rather than incremented counters: distinct active
participant messages per entry, distinct sessions, and first/last mention times.
Multiple passages from one message count once. Care-partner/unknown observations
do not count as participant mentions. Later tag-level counts should use distinct
active participant message IDs per evidence tag, not the number of generated entries.

### ProfilingJob — durable processing state

Table: `chat_app_profilingjob`.

| Fields | Meaning |
| --- | --- |
| `session`, `transcript_hash`, `pipeline_version` | Identifies a run uniquely. Repeating the same transcript/configuration cannot create another job. |
| `schema_version`, `prompt_version`, `model_name` | Which extraction contract and model produced the result. |
| `timezone_name`, `timezone_assumed`, `base_profile_revision` | Frozen time context and the participant memory revision used for reconciliation. |
| `status`, `stage`, `attempt_count`, `available_at` | Queued/running/retry/succeeded/failed/superseded status, processing step, attempts, and next eligible time. |
| `lease_token`, `lease_expires_at`, `started_at`, `finished_at` | Worker claim, recovery, and timing information. |
| `reviewed_result`, `last_error`, `created_at`, `updated_at` | Validated-result checkpoint, failure detail, and record timestamps. |

Example: session 42, transcript hash A, pipeline `profile-v1`, stage `embedding`,
status `retry`. The worker retries embeddings using `reviewed_result` instead of
extracting the conversation again. Checkpoints retain the message-batch plan,
reviewed extractions, committed entry IDs, and the number of newly created entries.
Failed/expired work can resume safely without losing the committed new-entry count.

`Profile.memory_revision` advances with atomic profile commits and rejects stale
reconciliation. Sessions freeze the participant timezone or the configured
`America/Indiana/Indianapolis` fallback, marking the latter as assumed. Blank old
session timezones receive that recorded assumption when explicitly queued; profile
timezone fields remain blank until configured. Relative dates use original message
times in the frozen timezone, including Indiana's seasonal EST/EDT changes.

### ProfileEntryEmbedding — rebuildable semantic search

Table: `rag_vectorstore_profileentryembedding`, in the vector database.

| Fields | Meaning |
| --- | --- |
| `profile_id`, `entry_id`, `entry_revision`, `tags` | Canonical entry identity/revision and copied lookup labels. |
| `index_version`, `embedding_model`, `embedding_dimensions`, `embedding_config` | Versioned model, dimensions, and formatting/normalization configuration. |
| `input_text`, `input_hash`, `embedding` | Exact embedding input (including resolved event dates/status), its SHA-256 hash, and the vector. |
| `last_indexed_at`, `created_at`, `updated_at` | Indexing and record times. |

Example: entry 81, revision 1, index `embeddinggemma-v1`, model
`embeddinggemma-300m`, 768 dimensions, and text containing the normalized wedding
entry. There is one row per entry/index version. Another model/configuration can
build a separate version from retained text. Different dimensions require a schema
migration. The provider checks dimensions and finite values, then normalizes vectors.
An IU synthetic-input check confirmed the expected 768-dimensional output.

The legacy `RAGInstructionChunkEmbedding` table stays at 384 dimensions. Activity
instruction APIs no longer maintain it; its removal remains a later migration.

## Validation and inspection

Database constraints prevent duplicate jobs/evidence/index rows, invalid or empty
tag sets, reversed event bounds, invalid revisions, and self-replacements. Model
validation also checks exact quotes, matching participants/sessions, same-session
context, timezone names, and cross-participant replacement attempts. The profiling
write service calls `full_clean()` before accepting canonical entries/evidence;
ordinary Django `save()` and bulk writes do not perform that validation automatically.

- `GET /api/profile-entries/?profile_id=7&tag=people&status=active`: read entries
  visible to the owner, linked caregivers, or staff. Filters are optional.
- `GET /api/profile-entries/81/`: the same ownership check, with nested evidence.
- `GET /api/admin/profiling-jobs/?session_id=42&status=retry`: staff-only run status;
  reviewed-result payloads stay out of API responses.
- Django admin provides read-only inspection of all four models, including checkpoints.

These are inspection endpoints, not the future conversation-context selector:
they can show inactive evidence and restricted entries for review. There are no API
write endpoints for generated memories/jobs, and no raw-vector API.

Deleting a participant cascades through their main-database records; deleting a
source message/job removes its evidence. Vector rows have no cross-database cascade.
The worker periodically removes stale/deleted projections. Live conversational
retrieval in `websocket/services/similarity_search/text.py` rechecks ownership,
entry revision, usable evidence, and conversation policy in the main DB before
supplying cached candidates.

## Migrations and implementation boundary

Normal backend startup generates migrations from the current Django models and
applies them to both databases before starting Daphne:

```bash
python manage.py makemigrations --noinput
python manage.py migrate --database=default --noinput
python manage.py migrate --database=vector --noinput
```

The existing local profiling migrations are `chat_app/0007_participant_profiles` and
`rag_vectorstore/0003_participant_profiles`. Activity authoring relies on Django's
generated schema migration, with no handwritten data migration or legacy-state seed.
The current `.gitignore` excludes main-app migration files; retain the local migration
history used by the database. Existing instruction rows keep their source text and
receive unpublished draft defaults. Generate/review their specifications and publish
the desired states through the admin editor before using the activity. Schema
migration performs no inference, automatic publication, profile backfill, or deletion
of saved instructions.
Changing the catalog's stored tag values requires a new migration for the database
tag constraints; the existing migration files remain historical snapshots.
Completed live activity sessions now queue extraction/review/reconciliation and
vector indexing in the existing backend. `services/activity_services/profiling_runner.py` starts the
processor automatically on HTTP/WebSocket traffic and session closing. Agent prompts
are in `websocket/agents/profiling.py`; validated writes/recovery are in
`services/activity_services/profiling.py`. Live activity retrieval is read-only:
`websocket/agents/profile_retrieval.py` selects focused tags/queries, while
`websocket/services/similarity_search/` owns text ranking and connection-local
background caches. Profile creation and evidence statistics retain their existing lifecycle.
