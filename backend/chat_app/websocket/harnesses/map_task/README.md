# Speech System // Map Task <br> `backend/chat_app/websocket/harnesses/map_task/..`

The Map Task is a game for two people with slightly different maps. The participant is the
**instruction giver**: their map has a route drawn on it, and they describe it. The avatar is
the **instruction follower**: it has its own map, where some landmarks are missing, extra, or
in a different place. It follows the directions, answers questions about its map, and says
when something doesn't match ("No, but I have a bus in the top right corner").

A client picks it with the `chat_type` query parameter, and the map with `variant`
(`CLIENT_PROTOCOL.md` §1):

```text
wss://<host>/ws/chat/?token=<access token>&source=webapp&chat_type=map_task&variant=demo
```

Both maps come from one hand-written file per variant: every landmark at an x,y spot, with a
picture and a name, and which map has it. The participant's map is drawn from it on the chat
page, and the harness keeps the avatar's map as coordinates, and where the avatar is on it.
Code describes the map for each turn. The LLM also receives its own position, landmark
centers and radii, paper proportions, and recent committed trail so it can draw paths through
open space. It never receives the giver's route or landmark coordinates.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Turn Flow                                                                        -->
<!-- -------------------------------------------------------------------------------- -->
## Turn flow

The chat opens with the shared intro (`features/intro/`; see the harnesses README): the
avatar says what the task is, in plain words, and asks whether the user has done one before,
telling anyone new to it how it works (`MAP_TASK_INTRO` in `prompts.py`). Its turns leave the
avatar where it is and aren't recorded as replies. An answer that already gives a direction
goes through the flow below, like every turn after the intro.

```text
finalized user text
    READ THE TURN (understanding.py, code only)
    -> spot landmark names: ones on the avatar's map, and ones only the giver's map has
    -> spot a question ("do you have", "is there", "where is", a "?") and move verbs
    -> describe every landmark from the avatar's spot: direction, distance, part of the map
    -> pick the route: simple_question, instruction, mismatch, or other

    CHECK (harnesses/features/reply_gate/, with cues; it starts alongside REPLY)
    -> wait: the user seems mid-direction, so a sign of listening, and REPLY waits 2 s for more
    -> clarify: a near-miss landmark name gets a question ("did you say the windmill?") instead
    -> reply: REPLY goes out as usual

    REPLY (pipelines.py, the pipeline ROUTE_PIPELINES gives the route)
    -> while its map is in use (with cues), the avatar raises it and reads it while this runs
    -> FollowerReply: the words, what they do (act), the move, and the look as it says them (reaction)
    -> while its map is in use, the reply carries a plan showing what it did on the map

    MOVE (geometry.py)
    -> to a landmark's nearest edge (or above, below, left of, or right of it),
       one direction by a small, medium, or large step, or a path through open space
    -> proposed in ResponseOutcome.state, and entered only once the reply is saved

    FINISH (finish.py; Ending the task, below)
    -> the move leaves the avatar at the finish: a closing line, and the chat ends
    -> act `finish` (the user says it's at the finish): it says where it is and asks,
       and a `finish` answering that question ends the chat on the user's word
```

Newer speech can cancel a reply at any point, like in every chat type. The move is entered
only when the reply's exchange is saved, so the avatar never moves for a reply that was never
saved. A saved reply whose audio is then cut off keeps its move: its text is trimmed to the
words the user heard, the next reply reads what they never heard, and a finish question it
never got to ask no longer counts as asked (the harnesses README, "A reply that was cut
off"). Consecutive repeated points are removed. A path that never leaves the current spot
adds nothing to the path; a loop returning to its start still records all its bends. Every
saved reply also joins the state's record of replies (the route, the act, and the waypoints
it added), which the task history keeps.

`path` moves carry 1–32 normalized `[x, y]` waypoints, excluding the current position.
The response schema rejects empty paths, nonfinite coordinates, and points outside the
paper. Every bend is kept in the committed trail, the avatar's gaze trace, and the admin
monitor. For example, “right a little, then up a little” traces two legs instead of a
diagonal jump. The prompt asks for multiple points around a landmark and clearance from
its radius; there is no automatic obstacle avoidance or collision correction. Interpreting
spoken directions and choosing those points remains the model's responsibility.

Each turn logs one block: its route, the pipeline, the time taken, the names heard, the
reply's reason, act, and reaction, and the move with the spot it reaches.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Ending the Task                                                                  -->
<!-- -------------------------------------------------------------------------------- -->
## Ending the task

The avatar never knows where the finish is, but code does: the last point of the
participant's route (`finish.py`). The task ends itself in one of two ways, and the reply
that ends it carries `close_after`, so the chat ends once its audio has gone out (the
harnesses README, The end of a chat):

- **At the finish.** A reply that leaves the avatar within `MAP_TASK_FINISH_RADIUS` (0.08 map
  units, in `config.py`) of the finish gets a closing line after its own words: "That's the
  finish! We made it. Thanks for guiding me."
- **On the user's word.** When the user says (or asks whether) the avatar has reached the
  finish, the reply's act is `finish`. The first time, the avatar says where it is on its own
  map and asks: "Alright, I'm in the bottom left corner, below the saloon bar. Is that the
  finish?" Where it is comes from code (`where_am_i`: the part of the map, and the nearest
  landmark when one is close by), so it always matches its real spot. A `finish` act answering
  that question takes the user's word for it and ends the chat ("Great, we made it! Thanks for
  guiding me."); any other reply carries on and drops the question.

How it ended (`reached_finish` or `giver_confirmed`) is kept in the state as `ended`, with
`finish_asked` while the avatar waits for an answer, and saved in the task history (`ended`,
null when the chat ended some other way). A closing line cut off by newer speech before the
close leaves `ended` set, so the next reply says it again and closes.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Routes and Pipelines                                                             -->
<!-- -------------------------------------------------------------------------------- -->
## Routes and pipelines

| Route | When | Pipeline |
|---|---|---|
| `mismatch` | The giver named a landmark the avatar's map doesn't have | `assess_then_reply` |
| `simple_question` | A question about exactly one landmark the avatar has, with no move verb | `draft_and_check` |
| `instruction` | A move verb, or any landmark named | `single_call` |
| `other` | Anything else ("okay", "right") | `single_call` |

The routes are checked in that order. Every pipeline takes the same inputs and returns a
`FollowerReply`, so changing which pipeline a route uses is a one-line edit to
`ROUTE_PIPELINES` in `pipelines.py`:

- **`draft_and_check`**: code drafts the answer from the map ("Yes, I have the bus, a long
  way to my right." or "The bus is a long way to my right."), and one short call confirms it
  or writes a correction. It never moves the avatar.
- **`single_call`**: one call writes the reply and picks the move and the reply's reaction.
- **`assess_then_reply`**: one call works out what the giver means, what doesn't match, and
  the move; a second call writes the reply from that assessment, with its reaction. It takes
  longer, which is why it is kept for mismatches.

Each call gets the follower instructions, its own task, and the map facts for this turn
(`prompts.py`). Every landmark is listed with its id, other names, direction and distance
from the avatar, and the part of the map it is in, with the ones just named first. Names the
avatar's map lacks are listed separately.
The last eight committed points establish the direction for “keep going”; without an
established direction the follower is instructed to ask. Questions and clarification replies
are instructed to stay put. Coordinates are internal and are never read aloud.

Each call's temperature and whether it lets the model think first are set in this directory's `config.py`
(`MAP_TASK_*_TEMP`, `MAP_TASK_*_THINKING`). Thinking is on only for the mismatch assessment.

A move's landmark can only be one of this map's ids: `response_models.models_for_map` builds
the move-carrying responses once per map, and the endpoint decodes against that schema. In
instructor's JSON_SCHEMA mode the model never sees the schema's field descriptions, so each
task in `prompts.py` describes the fields it fills in.

**When a call fails.** If a call still fails after its retries (`MapTaskAPIError`), the
avatar says "Sorry, could you say that again?" and stays where it is. Each failed attempt
logs a warning, and the final failure logs once with its traceback.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Map Files                                                                        -->
<!-- -------------------------------------------------------------------------------- -->
## Map files

Each variant is one file, `maps/<variant>.json`. Clients can pick it once its name is in
`MAP_TASK_VARIANTS`, both in `harness.py` and in `frontend/src/pages/chat/chatModes.ts` (the
chat page's copy). The first one listed is the default. Every listed file is loaded and
checked when the backend starts, so a broken file stops startup with the file and the field
at fault.

A file lists every landmark once, with the maps that have it. The route runs from the start
(on both maps) to the finish (only on the participant's).

```json
{
    "description": "Where the map comes from",
    "shape": "portrait",
    "route": [[0.30, 0.66], [0.66, 0.60], [0.36, 0.30], [0.14, 0.22]],
    "landmarks": [
        {"id": "bridge", "label": "bridge", "icon": "rope_bridge", "at": [0.14, 0.14], "also_called": ["rope bridge"]},
        {"id": "lake",   "label": "lake",   "icon": "lake",        "at": [0.84, 0.16], "radius": 0.07, "on": "follower"},
        {"id": "castle", "label": "castle", "icon": "castle",      "at": [0.40, 0.16], "on": "giver"},
        {"id": "tree",   "label": "tree",   "icon": "tree",        "at": [0.36, 0.86], "follower": {"at": [0.48, 0.88]}},
        {"id": "mill",   "label": "old mill", "icon": "windmill",  "at": [0.70, 0.30], "follower": {"label": "windmill"}}
    ]
}
```

| Field | What it is |
|---|---|
| `description` | Where the map comes from (credit the source here) |
| `shape` | Optional. The paper: `"landscape"` (the default, 210 wide by 148 tall, like the avatar's held map) or `"portrait"` (148 by 210, like the HCRC maps) |
| `route` | The route on the participant's map, at least two points: the first is the start (on both maps, and where the avatar starts), the last is the finish. Clients join the points with straight segments, so trace every bend and sample curves with enough points |
| `landmarks[].id` | Stable id the moves and the cues use: lowercase letters, digits, and underscores. It names the same landmark on both maps |
| `landmarks[].label` | What the participant's map calls it, written under its picture ("rope bridge") |
| `landmarks[].icon` | Its picture: one of the names in `map_icons.py` |
| `landmarks[].at` | Its center |
| `landmarks[].also_called` | Optional. Other names the participant might use: a head noun ("bridge" for "rope bridge"), a synonym, a likely speech-recognition spelling |
| `landmarks[].radius` | Optional. How far it reaches from its center, in lengths of the paper's longer side (default `0.04`). Distances and `to_landmark` moves with side `at` reach this edge. The shaded circular footprint is drawn at this exact radius, independently of the symbol's size |
| `landmarks[].on` | Optional. `"both"` (the default), `"giver"` (only the participant's map), or `"follower"` (only the avatar's) |
| `landmarks[].follower` | Optional, for a landmark on both maps. What is different on the avatar's copy: `at` (somewhere else), `label` (called something else), or `also_called`. A new `label` drops the participant's `also_called` unless it gives its own |

**Points** are `[x, y]`, each from 0 to 1, measured across and down from the top-left corner
of the paper. Up is a smaller `y`. This is the frame avatar gaze plans use
(`consumers/HARNESS_PROTOCOL.md` §8.2), so a plan can look at a landmark with no conversion.
**Distances and directions** are measured in the paper's real proportions, in map units where
1 is the paper's longer side (`TaskMap.scale`, `geometry.py`): a step up is as long as a step
right, on wide and tall maps alike.

Names are matched as whole words, ignoring case, longest first ("rope bridge" before
"bridge"). In English a plural `s` or `es` is matched without listing it. Every name on
either map is listened for: a name only the participant's map has (a landmark the avatar
lacks, or one it calls something else) is what makes a turn a mismatch.

**Translations.** A chat runs in English, German, or Greek (the harnesses README,
"Languages"), with both maps named in that language. The files in `maps/` are the English
ones. Each has a second, text-only file per translation, `maps/de/<variant>.json` and
`maps/el/<variant>.json`, which names every landmark by its id and changes nothing else, so
a translation can never move a landmark:

```json
{
    "description": "German names for demo.json.",
    "landmarks": {
        "bridge" : {"label": "Brücke",      "acc": "die Brücke",      "dat": "der Brücke",       "also_called": ["brücken"]},
        "mill"   : {"label": "alte Mühle",  "acc": "die alte Mühle",  "dat": "der alten Mühle",  "also_called": ["mühle", "alten mühle"],
                    "follower": {"label": "Windmühle", "acc": "die Windmühle", "dat": "der Windmühle"}}
    }
}
```

| Field | What it is |
|---|---|
| `landmarks.<id>` | One entry for every landmark id of the English file, and no others |
| `label` | What the map calls it in this language, written under its picture |
| `acc`, `dat` | Its name with its article, in the forms the avatar's own lines use (`MAP_TASK_NAME_FORMS` in `maps.py`): `acc` as the object of a sentence ("Ja, ich habe **die alte Mühle**"), and in German `dat` after a preposition of place ("unter **der alten Mühle**"). Greek gives only `acc` ("τον παλιό φάρο"), which must start with the article: "σε" is joined to it ("δίπλα **στον παλιό φάρο**") |
| `also_called` | Optional. The other forms a speaker might say. German and Greek nouns change form, and no plural ending is added by rule, so list them: a head noun ("mühle"), a plural ("brücken"), a case ending ("alten mühle"; "βράχο", "βράχου"), a synonym |
| `follower` | The avatar's own name for it (`label`, its forms, and optionally `also_called`). Needed exactly when the English file's `follower` gives a `label` or `also_called`, and refused otherwise |

A turn is read with the chat's own word lists: its question words and movement words
(`understanding.py`), its direction words (`cues.py`), and what asks where a landmark is
(`pipelines.py`). Everything is compared without case, or the accents on Greek letters. The
avatar's drafted answers, its closing lines, and where it says it is are fixed lines of the
chat's language (`pipelines.py`, `finish.py`). A German statement that only looks like a
question ("dann haben Sie rechts eine Brücke") isn't read as one: a verb-first question
counts only where a sentence starts. Greek asks and tells with the same words, and its
recognizer writes no question mark, so "έχετε", "βλέπετε", and "υπάρχει" count as asking.

**Icons.** `map_icons.py` lists every picture name a file may use (about 160: water, land,
plants, buildings, places, vehicles, animals, and things). The web app draws each with an icon
from the game-icons set (`frontend/src/components/map_task/mapTaskIcons.ts`). To add one, add
its name to both.

**Checking a map.** The **Study Materials** page (Studies tab, Speech Tasks, Map Task; staff
and researchers) draws both maps of every map in `MAP_TASK_VARIANTS`, rings the landmarks
that differ, and lists the differences, in each language the map has
(`services/study/task_materials.py`, behind `/api/study/tasks/`). It shows the maps as the
backend loaded them, so a new or edited file shows after a restart, once the map is in
`MAP_TASK_VARIANTS` and has its translations. A file that doesn't load stops the backend at
startup, with an error naming the file and what is wrong in it.

**The HCRC maps.** `hcrc_1` to `hcrc_4` are maps 1 to 4 of the HCRC Map Task Corpus
(Human Communication Research Centre, University of Edinburgh), whose maps are published under
CC BY 4.0 at https://groups.inf.ed.ac.uk/maptask/ (the giver and follower scans `map0g`/`map0f`
to `map3g`/`map3f`). They keep the corpus's portrait paper, every landmark's spot and name, the
route, and its designed differences: landmarks only one map has, landmarks named differently
on the follower's map (`white water` is `rapids`, `cliffs` is `sandstone cliffs`), and the
"2:1" landmarks the participant has twice (one by the route, one far off) while the avatar has
only the far one (`parked_van_2`, `poisoned_stream_2`, `stone_creek_2`, `wheatfields_2`). The
icons stand in for the original line drawings. Shaded circular footprints represent the
stored radii; lakes, bays, and coastlines do not reproduce the originals' irregular outlines.

They were traced from the corpus's full-size scans with scripts, not by eye: the route's thick
dashes were found and chained from the START cross to the FINISH cross, every landmark's
drawing was found as one blob of ink, the follower scan was lined up with the giver scan on
the shared landmarks, and each result was checked by drawing it back over both scans. The
scripts are in the `generation-tests` repository (`src/hcrc_maps/`), ready for maps 5 to 16.

**Entering a map by hand.** For each landmark, measure its center as a fraction of the
paper's width and height, pick the nearest icon, and give big landmarks a `radius`. Mark the
landmarks only one map has with `on`, and the ones placed or named differently with
`follower`. Trace the route as points at each bend. Then check it on the preview page, and add
the variant to `MAP_TASK_VARIANTS` here and in `chatModes.ts`.

`demo.json` is made up for testing. The avatar's map is the avatar demo page's map; the
participant's has a castle the avatar lacks, lacks the avatar's lake, and has the tree further
left.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Conditions, Plans, and Cues                                                      -->
<!-- -------------------------------------------------------------------------------- -->
## Conditions, plans, and cues

`condition` is `cues` (the default) or `no_cues`. The avatar has a map of its own, and what
it does with it is a setting of its own with three levels (`harnesses/features/props/`): used
as the turn goes, shown and never used, or not there at all. Each condition only names the
level a chat starts at (used with cues, shown without them), so the cues and the map can be
set apart (`harnesses/README.md`, "The prop setting").

**With cues** (`behaviors.py`), and its map in use:

- **As the chat starts,** it gets the Map Task's `avatar_setup` (its own idle glances on, the
  thinking look, speech gaze, and listening sway off, and its one listening sound, "mm-hm")
  and picks up its map.
- **While a reply is worked out,** it raises the map and reads it: all over with a slight frown
  for a landmark it was asked about or doesn't have, or around its own spot for a direction.
  This plan goes out through `publish_plan`, before any LLM call.
- **Each reply's plan** shows what the reply did, as soon as its text arrives: it traces its
  move from the old spot to the new one, locks onto a landmark it found (eyes widening), or
  makes one last sweep and shakes its head for one it doesn't have. As the reply's audio
  starts, the map comes down and it looks at the user, with a nod for a direction it took or a
  raised eyebrow for a question back.
- **The reply's reaction** goes on top as its audio starts. The calls that write the reply
  (`single_call`, and `assess_then_reply`'s second call) pick one of a few shared reactions
  (`harnesses/reactions.py`): a smile when the user says it's doing well, a laugh at a joke, a
  surprised look, a grimace when it went the wrong way, or, for most replies, none. A drafted
  answer has none (finding the landmark is the look). Code picks its own as the task ends (a
  delighted bounce), as the avatar asks whether it has reached the finish (a curious tilt),
  and for each intro line (a smile to say hello and to begin). The menu has no reaction with a
  hand, since the avatar's own hands fade while it holds its map.
- **The cues** (`cues.py`, and the shared `BackToListening`) react while the user speaks:
  `LandmarkGlance` glances at a landmark the moment it is named (or searches the map for one
  the avatar doesn't have), and `DirectionGlance` looks from the avatar's spot toward "up",
  "down", "left", or "to the right" as it is said ("right" on its own is too often "okay" to
  count). Neither fires while a reply owns the avatar. `BackToListening` lowers the map when
  newer speech cancels a reply.
- **Signs of listening** (`MapTaskBackchannels`, the shared feature in
  `harnesses/features/backchannels/`): a nod, a tilt of the head, or "mm-hm" when the user
  pauses partway through a direction. They stay neutral: "yeah" would sound like the avatar
  had found the landmark just named, and "right" like a direction.
- **Speech over a reply** (the shared overlap feature, `harnesses/features/overlap/`): the
  avatar lets its reply play through the user's signs of listening or a single word, pauses
  at a second word, and stops when they take the turn.
- **The reply check** (the shared reply gate, `harnesses/features/reply_gate/`) runs beside
  every reply to finished speech. When a direction breaks off before where it stops ("go down
  past the"), the reply waits up to 2 s for the rest, with a sign of listening. A word that
  sounds like a landmark name on either map but isn't one ("the wind meal") gets a question
  instead of a reply, even when the name is easy to guess: the turn is read in code, and code
  only knows a landmark by its exact name. A name the avatar's map lacks is never treated as
  misheard. The check's notes are in `prompts.py`.

**With `no_cues`**, and its map only shown, the avatar holds its map, lowered and unread,
and each plan goes out cut down to the conversation state it sets, so it only idles.
Everything else is the same: the same pipelines, the same moves, and the participant's map.

**In any other mix**, each plan goes out in part (`avatar.prop_plan`). With cues and the map
out of use, the avatar looks up and aside while it thinks, each reply keeps its nod, its
raised eyebrow, and its reaction, and nothing raises, lowers, or looks at the map: no trace,
no search, and no glance at what the user names. Shown, the map is still in its hands; with
none, it never picks one up. Without cues and the map in use, the map alone acts: it is
raised and read, the move is traced on it, and it comes down as the reply starts, with no
face, nod, or look at the user. Without cues and with no map, the avatar is sent only its
states, as it was before the map had levels.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- What the Clients Get                                                             -->
<!-- -------------------------------------------------------------------------------- -->
## What the clients get

- **The participant's map,** as a `task_card` frame of kind `map_task` when the chat starts
  (`consumers/HARNESS_PROTOCOL.md` §13): their landmarks and the route. The chat page draws it
  beside the avatar (`frontend/src/pages/chat/components/MapTaskMapPanel.tsx`). The avatar's
  map goes to the participant's client only once the chat ends.
- **The participant's reveal,** as a `task_reveal` frame just before the socket closes
  (`reveal_view` in `harness.py`, `consumers/HARNESS_PROTOCOL.md` §14): the avatar's map, and
  the path it took. The chat page's map panel then draws both maps as one: the participant's
  route and landmarks, the avatar's path, and the landmarks only one map has, ringed in green
  (the participant's) or purple (the avatar's)
  (`frontend/src/components/map_task/CombinedMap.tsx`).
- **The admin live chat page,** a `task_monitor` view (`monitor_view` in `harness.py`): both
  maps, where the avatar is, every committed waypoint, and each saved reply. It arrives as
  the page connects and after every saved reply, and shows in the side column's **Map** tab: the
  avatar's map with its path and the participant's route drawn faintly over it, the
  participant's map, and what differs between them.
- **The admin task details page,** for a completed chat, from its saved task history
  (`frontend/src/pages/admin/components/task_details/MapTaskDetails.tsx`): how far from the
  finish the avatar stopped and its path's length against the route (both measured in the
  paper's real proportions), how the task ended, the turns by kind and the replies by act, how
  the intro went, both maps as one, and each map with what differs.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Files                                                                            -->
<!-- -------------------------------------------------------------------------------- -->
## Files

```diff
+map_task/
 ├── harness.py               # MapTaskHarness: sends the maps out, reads each turn, replies through its route's pipeline, proposes the move
 ├── maps.py                  # Loads and checks the map files and their translations; Landmark, TaskMap, the names to listen for, and each map as clients draw it
 ├── map_icons.py             # Every landmark picture name a map file may use
+├── maps/
 │   ├── demo.json            # A made-up test map (landscape)
 │   ├── hcrc_<n>.json        # HCRC Map Task Corpus maps 1-4 (portrait, CC BY 4.0)
 │   ├── de/<variant>.json    # Each map's landmark names in German, with the forms the avatar's lines use
 │   └── el/<variant>.json    # The same in Greek
 ├── behaviors.py             # The avatar's setup, its map, the plan while thinking, each reply's plan, and its signs of listening
 ├── cues.py                  # LandmarkGlance, DirectionGlance, MapTaskBackchannels
 ├── geometry.py              # Directions, distances and distance bands, parts of the map, and where a move stops
 ├── finish.py                # Ending the task: at the finish, or on the user's word once the avatar says where it is (its lines in each language)
 ├── understanding.py         # Reads a turn in code with the chat's own word lists: names heard, question or move, the facts, and the route
 ├── pipelines.py             # draft_and_check, single_call, assess_then_reply, ROUTE_PIPELINES, and the drafted answers in each language
 ├── prompts.py               # The follower instructions, each call's task, the map facts block, and its notes for the reply check
 ├── response_models.py       # Moves, each call's structured response, and the per-map schemas
 ├── map_task_api.py          # MapTaskAPI: one method per call, on the shared StructuredAPI
 └── config.py                # Request limits, each call's temperature and thinking switch, the reply check's hold, and the finish radius
```

The distances that count as "right next to", "nearby", and "far away", and the step sizes,
are constants at the top of `geometry.py`.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Not Built Yet                                                                    -->
<!-- -------------------------------------------------------------------------------- -->
## Not built yet

- **Scoring** the avatar's path against the route. The admin task details page shows simple
  measures (how far from the finish it stopped, and its path's length against the route), not
  a score.
- **A per-turn research event log.** Both maps, the accumulated path, and each reply's route,
  act, and waypoints are saved in the chat's task snapshot (`TaskSnapshot`, on its `ChatRun`)
  with each committed reply and shown in completed-session history. A timeline of cues and
  plans is not saved yet.
- **HCRC maps 5 to 16.** Maps 1 to 4 are in; the rest of the corpus's 16 can be traced the same way.
