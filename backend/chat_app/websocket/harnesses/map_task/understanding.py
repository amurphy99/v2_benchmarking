"""
Read each user turn against the avatar's map: names, questions, and moves.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.map_task.understanding`

Runs in code, before any LLM call, on every turn. It finds the landmark names
the user said (including ones the avatar's map lacks), describes every landmark
from the avatar's current spot, and picks the route that decides which pipeline
replies (`pipelines.ROUTE_PIPELINES`).

The words it listens for are kept per content language
(`harnesses/languages.py`), and every one is searched in the turn as
`matching_text` leaves it: without case, or the accents on Greek letters. German
and Greek name a landmark in several forms ("Brücke", "Brücken"; "γέφυρα",
"γέφυρας"), so their map files list each form, and only English adds a plural
ending by rule.

NOTE: A German verb-first question ("haben Sie ...") counts only where a
      sentence starts: "dann haben Sie rechts eine Brücke" tells, it doesn't
      ask. Greek asks and tells with the same words, and its recognizer writes
      no question mark, so "έχετε", "βλέπετε", and "υπάρχει" count as asking.

"""
from __future__  import annotations
from dataclasses import dataclass
from typing      import Literal, TYPE_CHECKING

import re

# From this project
from ..languages import asks_question, matching_text
from  .geometry  import Direction, DistanceBand, direction, distance, distance_band, region

if TYPE_CHECKING:
    from ..languages import ChatLanguage
    from  .maps      import Landmark, Point, Scale, TaskMap

# Which kind of turn this is, for choosing its pipeline
Route = Literal["simple_question", "instruction", "mismatch", "other"]

# Asking about the avatar's map, by content language ("do you have", "is there", "where is")
MAP_TASK_QUESTION = {
    "en" : re.compile(r"\b(do you (have|see)|have you got|is there|are there|can you see|where('s| is| are))\b", re.IGNORECASE),
    "de" : re.compile(r"(?:^|[.!?,;:]\s*)(?:(?:und|aber|also|äh|ähm) )*(?:haben sie|hast du|sehen sie|siehst du|können sie|kannst du)\b|\b(?:gibt es|ist da|sind da|wo ist|wo sind|wo liegt|wo liegen|wo befindet|wo befinden)\b", re.IGNORECASE),
    "el" : re.compile(r"\b(?:εχετε|εχεις|βλεπετε|βλεπεις|υπαρχει|υπαρχουν|μπορειτε να δειτε|μπορεις να δεις|που ειναι|που βρισκεται|που βρισκονται)\b", re.IGNORECASE),
}

# Telling the avatar to move, by content language
MAP_TASK_MOVE_VERB = {
    "en" : re.compile(r"\b(go|going|move|head|turn|walk|keep|continue|come|follow|curve|pass|cross|travel)\b", re.IGNORECASE),
    "de" : re.compile(r"\b(geh(?:e|en|st|t)?|lauf(?:e|en|t)?|bieg(?:e|en|t)?|abbiegen|folg(?:e|en|t)?|komm(?:e|en|t)?|überquer(?:e|en|t)?|dreh(?:e|en|t)?|beweg(?:e|en|t)?|wander(?:e|n|t)?|fahr(?:e|en|t)?|weiter|vorbei|entlang)\b", re.IGNORECASE),
    "el" : re.compile(r"\b(πηγαιν\w*|πατε|πας|προχωρ\w*|στριψ\w*|στριβ\w*|συνεχι\w*|περπατ\w*|ακολουθ\w*|περν\w*|περασ\w*|ανεβ\w*|κατεβ\w*|κατευθυν\w*|κινηθ\w*|γυρισ\w*|γυρν\w*)\b", re.IGNORECASE),
}

# A plural ending a landmark name may carry, by content language (German and Greek list each form)
MAP_TASK_PLURAL = {"en": r"(?:e?s)?", "de": "", "el": ""}


# --------------------------------------------------------------------------------
# Turn Types
# --------------------------------------------------------------------------------
# One landmark name the user said
@dataclass(frozen=True, slots=True)
class Mention:
    name     : str              # The name heard, lowercase ("bridge")
    landmark : Landmark | None  # The avatar's landmark it names (None when the avatar's map has none)

# One landmark as seen from the avatar's spot
@dataclass(frozen=True, slots=True)
class LandmarkFact:
    landmark  : Landmark
    direction : Direction | None  # Which way it lies (None when the avatar is on it)
    distance  : DistanceBand      # How far it is, to its edge
    region    : str               # The part of the map it is in
    mentioned : bool              # The user named it this turn

# Everything the pipelines know about one turn
@dataclass(frozen=True, slots=True)
class TurnReading:
    text     : str                       # What the user said
    language : ChatLanguage              # The chat's language (its word lists read the turn, and every call is told it)
    task_map : TaskMap                   # The avatar's map (and the giver's names), named in that language
    position : Point                     # Where the avatar is
    path     : tuple[Point,        ...]  # Committed trail, for continuing the last direction
    mentions : tuple[Mention,      ...]  # Landmarks named, in the order said, each once
    missing  : tuple[str,          ...]  # Names said that aren't on the avatar's map
    facts    : tuple[LandmarkFact, ...]  # Every landmark: the named ones first, then nearest first
    question : bool                      # They asked something about the avatar's map
    movement : bool                      # They told the avatar to move
    route    : Route                     # Which kind of turn this is


# ================================================================================
# Read a Turn
# ================================================================================
# Find everything the pipelines need about one turn
def read_turn(
    text     : str,                    # The giver's latest words
    task_map : TaskMap,                # This session's paired maps
    position : Point,                  # The follower's current spot
    path     : tuple[Point, ...] = (),  # Committed waypoints, when reading a live turn
    *,

    language : ChatLanguage,  # The chat's language, which the maps are named in
) -> TurnReading:
    content  = language.content
    heard    = matching_text(text)
    mentions = spot_mentions(text, task_map, content)
    named    = [mention.landmark for mention in mentions if mention.landmark is not None]
    missing  = tuple(mention.name for mention in mentions if mention.landmark is None)
    question = bool(MAP_TASK_QUESTION[content].search(heard)) or asks_question(text.rstrip())
    movement = bool(MAP_TASK_MOVE_VERB[content].search(heard))

    # Named landmarks first (in the order said), then the rest from nearest to farthest
    named_ids = [landmark.id for landmark in named]
    others    = sorted((landmark for landmark in task_map.landmarks.values() if landmark.id not in named_ids), key=lambda landmark: distance(position, landmark.at, task_map.scale))
    facts     = tuple(_fact(landmark, position, task_map.scale, mentioned=(landmark.id in named_ids)) for landmark in (*named, *others))

    return TurnReading(
        text     = text,
        language = language,
        task_map = task_map,
        position = position,
        path     = path,
        mentions = mentions,
        missing  = missing,
        facts    = facts,
        question = question,
        movement = movement,
        route    = _route(len(named), missing, question, movement),
    )

# Pick the route (a name the avatar lacks is a mismatch; one landmark asked about is simple)
def _route(named_count: int, missing: tuple[str, ...], question: bool, movement: bool) -> Route:
    if missing:                                            return "mismatch"
    if question and (named_count == 1) and (not movement): return "simple_question"
    if movement or   named_count:                          return "instruction"
    return "other"

# Describe one landmark from the avatar's spot
def _fact(landmark: Landmark, position: Point, scale: Scale, *, mentioned: bool) -> LandmarkFact:
    return LandmarkFact(
        landmark  = landmark,
        direction = direction    (position, landmark.at, scale),
        distance  = distance_band(position, landmark,    scale),
        region    = region       (          landmark.at       ),
        mentioned = mentioned,
    )


# --------------------------------------------------------------------------------
# Spot Landmark Names
# --------------------------------------------------------------------------------
# Every landmark name in the text, each landmark once (the longest name wins where two overlap)
def spot_mentions(text: str, task_map: TaskMap, content: str) -> tuple[Mention, ...]:
    by_name = names_on_map(task_map)
    written = {matching_text(name): name for name in task_map.lexicon}  # Each name as its map file writes it

    # A landmark said by two of its names ("the rope bridge ... the bridge") counts once
    mentions, seen = [], set()
    for match in lexicon_pattern(task_map, content).finditer(matching_text(text)):
        heard    = match.group(1)
        landmark = by_name.get(heard)
        key      = landmark.id if landmark is not None else heard
        if key in seen: continue
        seen.add(key)
        mentions.append(Mention(name=written[heard], landmark=landmark))
    return tuple(mentions)

# Every landmark name on either map as one pattern, longest first (searched in `matching_text` text)
# (the name is group 1, and the content language's plural ending is matched too)
def lexicon_pattern(task_map: TaskMap, content: str) -> re.Pattern[str]:
    return re.compile(r"\b(" + "|".join(re.escape(matching_text(name)) for name in task_map.lexicon) + r")" + MAP_TASK_PLURAL[content] + r"\b", re.IGNORECASE)

# The avatar's landmark each of its names belongs to, by the name as `matching_text` leaves it
# (a name only the participant's map has is not here)
def names_on_map(task_map: TaskMap) -> dict[str, Landmark]:
    return {matching_text(name): landmark for landmark in task_map.landmarks.values() for name in landmark.names}
