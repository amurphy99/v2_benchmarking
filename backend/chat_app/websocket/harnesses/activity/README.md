# Memory activity

The memory activity uses structured response plans, quoted goal evidence, and a
controlled closing workflow. The harness owns conversation state; the planner and
responder generate proposals without modifying the committed state.

The implementation roadmap and progress history are in
[ACTIVITY_PIPELINE_REFACTOR_PLAN.md](../../agents/ACTIVITY_PIPELINE_REFACTOR_PLAN.md).

## Responsibilities

| File | Responsibility |
|---|---|
| `harness.py` | Generate against a deep copy of connection state; adopt accepted state after saving |
| `pipeline.py` | Coordinate planner/responder calls, validate proposals, and prepare history and logs |
| `runtime.py` | Validate goal IDs, message roles, quotes, and transition eligibility |
| `state_specs.py` | Convert validated database specifications into runtime goal/reply-limit views |
| `repository.py` | Load a composed activity snapshot, with existing activity-owned states as a compatibility path |
| `history.py` | Group history, format conversations for summaries, and clean response text |
| `closing.py` | Handle summary offers, summary choices, final questions, and farewells |
| `../../agents/planner.py` | Define `PlannerMemory`, `ResponsePlan`, and the planner prompt/model call |
| `../../agents/responder.py` | Define the spoken-response prompt/model call |
| `../../agents/profile_retrieval.py` | Select profile tags and a focused query for a state or planner request |
| `../../services/similarity_search/text.py` | Rank existing profile vectors and recheck canonical memories |
| `../../services/similarity_search/profile_context.py` | Schedule background lookups and supply per-reply context |

Activity contracts and services live in `chat_app/services/activity_services/`:
`schema.py` owns state specifications and variable rendering, `composition.py`
resolves activity bindings, and `profile_schema.py` owns profile tags/validators.
The same package contains `activity_definitions.py`, `activity_composer.py`,
`activity_state_specs.py` for placement-specific goal review and durable adaptation,
`activity_compilation_runner.py`, `profiling.py`, and `profiling_runner.py`.
Importing its package initializer or schema modules does not load the models,
agents, or runners; service modules are imported explicitly by their callers.
Application code and existing profiling migrations import this package directly;
there is no root-level profile-schema compatibility module. The migration updates
change Python import paths without changing migration names or database operations.

Clients select a composed publication with `ws/chat/activity/<activity_name>/`.
`GET /api/activities/published/` returns authenticated clients the published names,
and titles without exposing drafts. `chat_type=activity` and the existing
`ws/chat/activity/` route retain the default `memory_activity`, including existing
activity-owned publications. Named routes require a composer publication.
The harness validates and pins the selected publication before accepting or replacing
a session. Missing, unpublished, or invalid selections are rejected with code `4006`.
Each new connection loads the latest published activity. As before, it uses those
loaded states for the conversation. The activity code stays on the harness and in
existing turn logs; selection adds no session fields or revision history.
State instructions come from the main database,
not semantic vector retrieval. Both agents receive their client/model through
constructor injection and use the existing configured IU-compatible clients.

## Conversation flow

1. The harness deep-copies `rag_state`, including nested history, goal progress,
   planner memory, counters, and closing flags.
2. Connection setup loads the activity's published instructions and specifications
   together and caches them for the connection. Direct harness callers can also
   prepare the publication on first generation. A composed activity
   starts at its first included state. Existing activity-owned sequences still start
   with `start_conversation`. Draft-only rows are excluded.
3. The planner receives the current state, goals, progress, recent context,
   saved-turn counts, current finalized user text, working memory, and available
   `PROFILE_CONTEXT`. The responder receives the same profile snapshot.
4. Its `ResponsePlan` proposes concrete reply guidance, quoted goal evidence,
   an exit reason/next state, and `updated_memory: PlannerMemory`.
5. The runtime validates evidence and selects an allowed transition or continued
   state. Normal progression follows database instruction order.
6. The responder answers for the current state using its instructions and the
   response plan. Both model calls are awaited sequentially.
7. The pipeline updates only the attempt-local copy. Accepted planner memory is
   stored in `rag_state["planner_memory"]` as a dictionary.
8. The shared chat pipeline saves the exchange, then invokes `on_reply_saved()`.
   The harness adopts the proposed state and schedules the turn log.

Cancellation before saving discards all proposed state changes. A saved reply can
still have its audio interrupted; persistence does not establish that the entire
reply was heard. Request failures are logged. Planner failure falls back to the
current instructions/goals; responder failure produces a clarification reply and
preserves the current state and prior goal progress.

## Live profile context

Profile extraction still runs after a chat. During an activity chat, retrieval is
read-only and runs beside the sequential planner/responder calls:

- At activity start, state entry, or a new planner `profile_query`, the retrieval
  agent reads the rendered instructions, goals, and recent conversation. It chooses
  tags from the shared catalog and a focused semantic query, or declines retrieval.
- During longer states, text similarity uses the latest six nonempty participant
  messages, with the newest first. This path needs an embedding call, not another
  LLM decision. Advancing conversation schedules a refresh; repeated unchanged
  context does not create an idle polling loop.
- Focused requests and state changes start immediately. Other changes share one
  delayed refresh after the minimum interval. A connection owns one search job;
  its two lookup paths may run concurrently and publish independently.
- Each lookup can return the configured number of candidates. The two pools are
  interleaved and deduplicated into the same limit for each reply, so callback
  matches do not crowd out incidental matches. Conversation matches must meet
  the configured cosine threshold. Focused searches rank tag-filtered entries and
  can fall back to canonical tag matches when indexing or the embedding service
  is unavailable. Fallback candidates have no similarity score.

The reply path never awaits a retrieval-agent or embedding call. It rechecks cached
IDs/revisions in the main database, then supplies both agents one JSON-compatible
snapshot. It also reads active avoidance boundaries and the latest available dated
completed-session summary directly. A missing or still-processing summary does not
block the chat. A search completing later becomes available to a subsequent reply.

The session fixes participant identity. Search rejects other participants' entries,
inactive memories/evidence, incompatible vectors, and stale embedding revisions.
Spontaneous callbacks use only normal-policy memories. Entries marked excluded or
participant-initiated-only are withheld; avoidance notes are supplied only as
boundaries, outside semantic ranking. Historical memories never count as current
goal evidence. The planner chooses whether a candidate helps and puts that choice
into its existing response guidance. Current corrections, uncertainty, and event
dates take precedence over a tempting callback.

Interruption, state changes, and disconnect cancel obsolete work; generation checks
also reject late results when a provider finishes after cancellation. Canonical
changes invalidate cached candidates at the next reply and schedule a refresh.
Only accepted saved replies can submit a planner's focused request. Conversation
progress remains in the existing exchange commit path, separate from search caches.

Settings are defined in `chat_app/services/activity_services/activity_chat_settings.py`
and imported directly by activity services. Environment names, defaults, and casts
are unchanged; these options are separate from `django.conf.settings`:

| Setting | Default | Meaning |
|---|---|---|
| `PROFILE_RETRIEVAL_ENABLED` | `true` | Enable background profile context for activity chats |
| `PROFILE_RETRIEVAL_LIMIT` | `10` | Maximum candidates in each lookup and the combined reply context |
| `PROFILE_RETRIEVAL_REFRESH_SEC` | `20` | Minimum interval for automatic conversation refreshes |
| `PROFILE_RETRIEVAL_MIN_SIMILARITY` | `0.55` | Initial cosine cutoff for incidental conversation matches |

The cutoff is provisional and needs study-data calibration; weak matches may yield
fewer than ten entries. Empty profiles need no embedding request. Inference uses
the existing configured clients/model and profile EmbeddingGemma provider. No schema,
index version, client protocol, or activity-authoring fields change. Routine logs
report IDs, counts, duration, cancellation, and failure type without private text.
Turn logs record candidate IDs supplied to the agents, not proof that a callback
was spoken or heard. Retrieval does not update `last_used_at` or mention counts.

## Interrupted delivery

`ActivityHarness` sets `ALLOW_SPEECH_INTERRUPTION=True`. The shared harness
default is false, so other chat types finish their TTS/playback when the user speaks.

The shared harness keeps `InterruptedReply` context containing the saved reply ID,
full generated text, and whether playback began. Both planner and responder receive
it as `INTERRUPTED_REPLIES`, so they can continue a relevant thought or follow the
user's new topic. There is no mandatory scripted apology.

The activity keeps interrupted text in history but marks its delivery incomplete.
It excludes that assistant entry from future goal observations and removes goal
evidence that depended on it. This is conservative: playback reports do not identify
the exact words heard. Saved replies and turn counters are not rolled back.

Delivery observations can arrive during a shielded database commit. The harness
reapplies pending observations to the proposed state before adopting it, preserving
events that occurred after the state copy was made. Cancelled attempts and responder
fallbacks retain their interruption context for a later successful response.

## Goal evidence and transitions

Goals identify an actor: user or assistant. Evidence must reference a supplied
message ID, use the matching speaker, and contain a quote present in that message
when case and whitespace are normalized. Semantic fulfillment is still judged by
the planner; matching a substring alone does not prove a goal was achieved.

Assistant evidence refers to previously saved responses. A proposed response does
not satisfy a goal merely because it intends to perform the required action.
Assistant actions are therefore normally assessed on a later turn. Evidence IDs
such as `3:user` are local turn identifiers, not `ChatMessage` primary keys.

Counters count saved replies rather than generation attempts. A normal transition
requires satisfied required goals, the minimum reply count, and a proposal for the allowed
successor. Explicit user exits require a supporting quote from the current user
text. Reaching a state's maximum reply count selects its ordered successor and
records unmet goals as skipped, with the reason `turn_limit`. Skipped goals are
not reported as satisfied.

Optional goals are assessed using the same grounded evidence, but do not block a
normal exit. Unmet optional goals are recorded as skipped on that exit. Conditional
goal execution and graph prerequisites are not implemented.

## Authoring and publishing state specifications

Staff use **Admin → Chat Activities → State library** (`/admin/chat/activities`) to write plain-language
instructions. Creating a state or changing its instructions/description queues a
durable `InstructionCompilationJob`. A dedicated agent proposes goals,
compatible reply limits, and duration defaults. Its JSON schema comes
from `chat_app/services/activity_services/schema.py`, which also validates manual edits and publications.

The editor provides Instructions, Goals & timing, Variables, and Preview views.
Researchers can edit generated goals and placeholder values using form controls, save a
manual specification, preview substituted instructions/goals, and explicitly publish
the reviewed draft. New states belong to the shared library rather than being assigned
to `memory_activity`. The Variables tab is available before the first save. Opening
it fills in placeholder names from the instructions, leaving their text values for
the researcher to enter. Empty text is allowed; activities can replace those values.
Source edits and compilation failures retain the last publication.
Concurrent editor revisions and stale/expired compiler leases cannot overwrite newer
work. The Django admin is read-only for instruction/job inspection; use the application
editor for writes so revision checks and compilation are preserved.

Variables contain only a placeholder name and text value. Write `{{topic}}` in the
instructions, then define `topic` with a value such as `childhood memories`. Enter
numbers as text and lists as multiline text. There are no variable types, display
labels, descriptions, required flags, or separate defaults. Before saving, the
backend checks that each placeholder has a matching name/text pair and rejects
unused definitions, invalid names, and expressions such as `{{topic.upper()}}`.
Reviewed/generated goals use the same validation. Substitution is one pass, without
executing code or treating replacement text as another template. A state supports
up to 20 variables, with at most 8,000 characters per value.

For example, instructions `Ask about {{topic}}.` and a goal `The participant shares
a detail about {{topic}}.` both use the same saved topic value. Values are currently
configured as state values, activity values, or overrides for one state binding.
Clients can select any composed publication using its named activity route. Default
routes select `memory_activity`; automatic assignment belongs to study scheduling.

Previously saved variable metadata is normalized when read. Existing explicit values
are retained; old defaults become the single saved value, and old numbers, booleans,
and lists retain their rendered text. Saving a draft removes its old metadata.
Already published rendered conversation text is preserved.

## Composing activities from shared states

The **Activities** tab displays activities as a grid of tiles. Select a tile to edit
an activity or choose **Create activity** to open a new draft in a modal. The editor
creates, duplicates, previews, and publishes activity definitions, with a scrolling
form and fixed action buttons. Add published states from the library, arrange them
with the move buttons. Each occurrence receives an internal unique state key. A shared state
can appear in several activities or more than once in one activity with different
keys. Progress is independent because the runtime uses those activity-local keys.

Shared library identifiers are unique across the library; state keys are unique
only within an activity. For example, a `week1_greeting` template and a different
memory-activity greeting can both use `start_conversation` in their respective
activities. Creating a separate template preserves both sets of instructions.
Existing activity-owned instruction names are scoped to their owning activity.
State selectors display instruction names; source revisions and internal keys remain
part of the backend's publication and progress tracking.

Use **Values for this state only** to set the placeholder text for each state.
Existing activity-wide values are carried into these controls when an old draft is loaded, 
so editing an activity preserves its content. New state controls override the published 
state values. The same values render instructions and goal descriptions.
Missing variables, unknown names, non-text values, duplicate/reserved keys, and
unpublished included templates prevent preview/publication.

Below the values, **Goals for this activity** shows the shared goals or the saved
custom specification. **Generate goals from these values** saves pending edits and
queues a durable adaptation job for that state placement. Its prompt compares the
original instructions/shared goals with the instructions and goals after substitution.
It preserves unaffected goal IDs and adapts goals whose meaning changes with the
values. Researchers can edit the proposed goals and pacing or choose **Use shared
goals** to remove the override. Changes affect only that placement in that activity.

Custom goals are checked against the exact published instructions and effective
values used to create them. Source/value edits flag outdated custom goals and reject
late compiler results. Included states with pending generation cannot be previewed
or published. A published activity freezes the final custom or shared specification;
the runtime loads it without making another compiler call. Duplicating an activity
copies its saved custom goals, and changing the copy's values requires a new review.

**Delete activity** asks for confirmation, then deletes its custom values/goals,
placements, publication, and adaptation jobs. Reusable state instructions remain in
the library. An old activity owning instructions referenced by another activity is
protected from deletion until those references are removed.

The checkbox beside each state's name omits a beat entirely, for example Day 1's callback or
Day 5's optional fun beat. Save the draft before previewing. The preview shows the
resolved text and the goals that will be used.
Publication checks those reviewed revisions again; a newly published shared state
requires another preview. Publishing an activity pins all resolved states as one
snapshot, so library edits do not silently alter an existing publication. Adopting
new state versions creates a new activity publication revision.

To reuse a Week 1 structure, configure `week1_day1`, then choose **Duplicate saved
activity**, change its identifier/title and topic values for Day 2, and preview it.
Both activities reference the same state IDs; neither copies or modifies the shared
instructions. These activities are authored by researchers, not seeded automatically.

Existing activity-owned states remain available in the library. An existing activity
without bindings offers **Use this activity's existing states** to copy
their references/order into a draft. Its current runtime behavior remains on the
compatibility path until a composed activity is published. Composed activities may
start with any included state key, while `close_session` remains reserved for the
Python-controlled closing workflow. The composer does not schedule participants or
add in-session activity switching.

The existing backend starts the compiler processor on HTTP/WebSocket traffic through
its ASGI wrapper. Database jobs survive process restarts, with bounded retries and
expired-lease recovery; no extra worker/container is needed. `USE_LLM=false` or
`ACTIVITY_COMPILER_ENABLED=false` leaves automatic jobs queued; manual specification
editing/publication is still available. Compiler defaults are high reasoning,
180 seconds, 8,192 output tokens, a 600-second lease, and three attempts. See the
`ACTIVITY_COMPILER_*` settings for overrides. Console logs report job/state IDs,
result counts, elapsed time, and failure categories without prompt bodies.

Staff-only endpoints supplement the existing `/api/rags/` CRUD routes:

| Endpoint | Behavior |
|---|---|
| `GET /api/rags/authoring-schema/` | Editor choices/defaults derived from the shared contract |
| `POST /api/rags/{id}/compile/` | Queue a replacement compiler draft |
| `POST /api/rags/{id}/preview/` | Render the saved draft and its variable values |
| `POST /api/rags/{id}/publish/` | Publish the reviewed draft for future connections |
| `GET/POST /api/activities/` | List/create activity drafts |
| `GET/PUT/PATCH /api/activities/{id}/` | Inspect/update a draft with its ordered bindings |
| `POST /api/activities/{id}/preview/` | Resolve published states with activity/binding values |
| `POST /api/activities/{id}/publish/` | Pin the reviewed resolved activity |
| `POST /api/activities/{id}/states/{binding_id}/compile/` | Queue goals adapted to one saved state placement |
| `DELETE /api/activities/{id}/` | Delete the current activity with its customizations and jobs |

Update/action requests require `expected_revision` from the fetched instruction or
activity, including deletion and adaptation requests. Activity publication also
requires the preview's `source_revisions`. Placement `custom_spec` accepts a reviewed
specification or
`null` to restore shared goals. Read-only `draft_spec`, `spec_current`, and compilation
status fields report customization progress. Stale revisions or changed source
versions return HTTP 409. New unpublished states do not affect live activity order.
Published instructions, goals, values, and order are frozen together for each connection;
publishing a revision does not refresh an existing conversation.

Normal Compose startup runs `makemigrations --noinput`, then applies migrations to
the main and vector databases before starting Daphne. Django generates the authoring
schema migration from the model changes; there is no handwritten migration or legacy
state-specification catalog to copy into the database.

Existing instruction rows receive the new fields' defaults and remain unpublished.
In the state library, generate a specification for each state you want to use, review
its goals/variables, and publish it. Then compose and publish the activity. Existing
activity-owned sequences still require `start_conversation` first. Schema
migration itself makes no LLM calls, deletes no saved instructions, and publishes
no activity definitions.

Focused authoring checks are `chat_app.tests.test_activity_imports` (lightweight
feature imports and canonical migration validator references), `chat_app.tests.test_activity_schema` (pure contracts,
rendering, optional-goal transitions, and a mocked compiler call),
`chat_app.tests.test_activity_composition` (pure reuse/override/omission checks),
`chat_app.tests.test_activity_composer` (database/API composition and publication), and
`chat_app.tests.test_activity_definitions` (database leases/revisions, publication,
staff API permissions, and published loading). Run them with the configured Django
test environment; hosted-model quality requires a separate real compilation review.

## Closing

`close_session` is a virtual entry to the Python-controlled closing workflow; no
`end_conversation` database row is required. A transition to closing activates the
workflow for the following user turn. The closing helper receives explicit context
and the same attempt-local state copy used by normal generation.

The workflow offers a summary, handles acceptance/refusal, and optionally answers
a final question. Its flags become current only after the corresponding reply is
saved. The shared chat handler consumes `close_after` to send `chat_ended` and close
the socket after response delivery.

## Provisional testing settings and current limitations

These are current implementation choices and limits. Their presence does not
establish conversational quality or improved response latency.

- Goals and reply limits are authored/generated as database drafts and explicitly
  published. Duration defaults are stored but do not yet govern live transitions;
  reply counts remain active until timed pacing is implemented.
- Goal wording and minimum/maximum reply counts are provisional testing settings.
  A saved clarification fallback increments the reply counter even though that
  failed response does not itself advance the state or apply planner progress.
- The planner runs before the responder. There is no interim-STT planner,
  shared request scheduler, serving-priority control, or reserved response capacity.
- The planner has a six-second outer deadline and 1,400 output tokens. The
  responder has twelve seconds and 256 tokens. These are provisional model-call
  budgets. Closing helpers retain their own existing client behavior.
- Agents share the configured model and existing Instructor/plain clients. They
  do not subclass `StructuredAPI` or a common agent base class.
- Evidence checks validate textual grounding and roles. They do not independently
  verify semantic quality, conditional goals, or every recurring response
  obligation.
- Goal progress and history live in memory. Accepted turn snapshots are logged
  asynchronously in `LLMTurnLog.agents_data`; that is not a durable state store
  or reliable retry queue. Reconnection does not resume activity progress.
- `_history` and `_chat_state` coexist for closing-summary compatibility. Their
  deep-copy cost grows with the conversation.
- Publications are pinned only in connection memory. Older published snapshots are
  not a full revision archive, and there is no persisted activity-run recovery yet.
- Turn-limit progression does not check target-state entry prerequisites. It can
  skip topic selection and reach a topic-discussion state without a chosen topic.
- Closing begins on another user turn. An explicit end request can still receive
  a current-state response before the closing offer. Complete-audio delivery is
  separate from state commitment.

## Post-session participant profiles

Completed, nonempty `chat_type=activity` sessions from live client sources queue a
durable `ProfilingJob`. Normal disconnect, reconnect closure, and startup recovery
all use the same queue helper. Session closure and enqueueing share a transaction;
the existing summary/sentiment/risk analysis runs independently. Other chat types
and demo/imported fixtures are excluded from automatic profiling.

Background processing in the existing backend reads saved messages, calls
`agents/profiling.py` for extraction and review, validates source quotes and
temporal structure, then reconciles existing
claims. Exact duplicate claims reuse their entry; ambiguous matches use an additional
bounded agent call. Reviewed batches and canonical commits are checkpointed, so an
embedding retry does not rerun extraction. Oversized outputs split into smaller
message batches; unsupported/invalid output is retried or reported as failed rather
than accepted as an empty profile.

Entries/evidence live in the main database. IU `embeddinggemma-300m` vectors live in
the vector database, with model/input/configuration versions and canonical revision
checks. Worker leases reject late results after recovery; jobs for the same participant
run one at a time. The worker periodically removes orphaned or stale vector rows.

The effective fallback timezone is `America/Indiana/Indianapolis` (EST in winter,
EDT in summer). A configured participant timezone takes precedence; sessions freeze
the chosen timezone and whether it was assumed. Message timestamps, not processing
time, anchor relative dates. UTC database storage remains unchanged.

Profiling requires `USE_LLM=true` and `PROFILING_ENABLED=true` in the backend
environment. The backend starts one background processor per event loop on its
first HTTP/WebSocket request, so previously queued jobs resume after a restart.
Session closing also ensures that processor is running before summary generation.
Profiling does not delay the request or depend on the summary call succeeding.
No manual worker startup, extra container, or Compose change is required.

The processor polls for queued work/retries while the backend is running. Database
leases coordinate competing backend processes, and checkpoints survive process
restarts. After an abrupt termination, an interrupted job becomes claimable when
its saved lease expires. The command below remains available for an explicit
one-time diagnostic run from `backend/`:

```bash
docker compose -f docker-compose.backend.yaml exec backend \
  python manage.py process_profiling_jobs --once --skip-checks
```

The command also supports `--session-id 42` (an eligible completed session),
`--retry-job 12` (resume/reset its attempts), `--reindex-job 12` (reuse committed
raw entries), and `--check-embedding` (synthetic IU compatibility check, no DB writes).
`--session-id` never closes an active conversation or includes an imported fixture.
See `/api/profile-entries/`, `/api/admin/profiling-jobs/`, or the read-only Django
admin to inspect results. These commands are optional diagnostics; normal activity
chats trigger processing automatically.

Console progress logs include the profiling job/session IDs, LLM call start and
success with elapsed time, database insertion start/commit, and a final new-entry
count. Queue and processing messages use the existing backend logger and cyan
color. A queued message means the session was scheduled, not that an LLM call has
started. Existing entries receiving more evidence do not
count as newly added profile entries.

Settings live under `PROFILING_*` in `services/activity_services/activity_chat_settings.py`
and are imported directly by the activity code; defaults enable queueing,
use the configured chat model with high reasoning effort, allow 180 seconds/8,192
output tokens per agent call, and bound retries/leases. Set `PROFILING_ENABLED=false`
to stop queueing/processing, or change `PROFILING_REASONING_EFFORT` for IU compatibility.
Reconciliation currently considers at most 60 recent overlapping-tag memories and
up to eight possible targets per candidate. This is a conservative study baseline;
evaluate paraphrase matching, ambiguity and extraction coverage on real conversations.
Live planner/responder use is described under [Live profile context](#live-profile-context).

## Run tests in Docker

Start Docker Desktop and run commands from the repository's `backend/` directory.
The Dockerfile uses Python 3.11 and the backend service mounts this source at `/app`.
Build if the image is missing or dependencies changed:

```bash
docker compose -f docker-compose.backend.yaml build backend
```

Normal backend startup generates and applies migrations automatically. The disposable
test command below overrides that startup, so its test database uses the local
migration files as they stand. To inspect pending model changes without writing migrations:

```bash
docker compose -f docker-compose.backend.yaml run --rm \
  -e USE_LLM=false \
  -e POSTGRES_HOST=db -e POSTGRES_PORT=5432 \
  -e VECTOR_DB_HOST=db_vector -e VECTOR_DB_PORT=5432 \
  backend python manage.py makemigrations chat_app --check --dry-run
```

A nonzero exit with a proposed migration means the migration history is behind
models. Generate the missing migration, inspect it, then rerun tests:

```bash
docker compose -f docker-compose.backend.yaml run --rm \
  -e USE_LLM=false \
  -e POSTGRES_HOST=db -e POSTGRES_PORT=5432 \
  -e VECTOR_DB_HOST=db_vector -e VECTOR_DB_PORT=5432 \
  backend python manage.py makemigrations chat_app --name sync_current_models
```

This optional test-setup command writes a migration through the source mount; it
does not apply it to the application database. Normal backend startup performs
generation/application automatically. The current `.gitignore` excludes the chat
app's migration files; retain the local migration history used by the database.

Run the focused suite in a disposable backend container:

```bash
docker compose -f docker-compose.backend.yaml run --rm \
  -e USE_LLM=false \
  -e POSTGRES_HOST=db -e POSTGRES_PORT=5432 \
  -e VECTOR_DB_HOST=db_vector -e VECTOR_DB_PORT=5432 \
  backend python manage.py test \
  chat_app.websocket.tests.test_activity_pipeline \
  chat_app.websocket.tests.test_chat_types \
  chat_app.websocket.tests.test_harness_hooks \
  chat_app.websocket.tests.test_reply_state \
  chat_app.websocket.tests.test_turn_taking \
  --verbosity 2
```

Compose starts database dependencies. Host overrides select the Compose databases;
other required settings come from the existing `.env`. The database user needs
permission to create Django's `test_...` database. The runner creates and migrates
that test database; applying migrations to the regular application database is not
required merely to run the suite. It may ask to replace an existing test database
left by a failed setup; confirm its test-database name before accepting.

`run` overrides normal backend startup, so it does not execute the startup command
that generates migrations, seeds demo data, and starts Daphne. `--rm` removes the
disposable test container; database services remain running. Code-only changes
are visible through the source mount and do not require rebuilding the image.

A missing-column error during test database creation means schema setup failed
before test assertions ran. If a field exists in models but no migration adds it,
generate the missing migration instead of bypassing serialization or faking it.
A later cursor error in that traceback can be secondary to the failed SQL query.

For only the activity module, omit the other test labels. Tests mock model
operations; `USE_LLM=false` does not verify real IU model outputs. See
[Docker's run reference](https://docs.docker.com/reference/cli/docker/compose/run/)
and [Django's migration documentation](https://docs.djangoproject.com/en/3.2/topics/migrations/).
