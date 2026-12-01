"""
How a Map Task ends: at the finish, or on the user's word once the avatar checks.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.map_task.finish`

The avatar never knows where the finish is, but code does: the last point of the
participant's route. A reply that leaves the avatar within
`MAP_TASK_FINISH_RADIUS` of it ends the chat, with a closing line after the
reply's own words.

When the user says the avatar has reached the finish (or asks whether it has),
the reply's act is `finish`. The first time, the avatar says where it is on its
own map and asks whether that's the finish ("Alright, I'm in the bottom left
corner, below the saloon. Is that the finish?"). A `finish` act answering that
question takes the user's word for it and ends the chat; any other reply drops
the question. Every line is fixed, and where the avatar is comes from its map in
code, so the check always describes its real spot.

Each line, each part of the map, and each way of standing beside a landmark is
kept per content language (`harnesses/languages.py`). A line names a landmark
through the forms its map file gives it (`maps.Landmark.spoken`): its label in
English, and its name with the right article in German and Greek.

"""
from __future__  import annotations
from dataclasses import dataclass
from typing      import Literal, TYPE_CHECKING

# From this project
from .config   import MAP_TASK_FINISH_RADIUS
from .geometry import MAP_TASK_REGIONS, direction, distance, distance_band, region_cell

if TYPE_CHECKING:
    from .maps            import Point, TaskMap
    from .response_models import FollowerAct

# How the task ended: the avatar reached the finish, or the user confirmed it was there
MapTaskEnd = Literal["reached_finish", "giver_confirmed"]

# The avatar's closing lines and its check of where it is, by content language (`where`: its spot)
MSG_REACHED_FINISH = {
    "en" : "That's the finish! We made it. Thanks for guiding me.",
    "de" : "Das ist das Ziel! Wir haben es geschafft. Danke, dass Sie mich geführt haben.",
    "el" : "Αυτός είναι ο τερματισμός! Τα καταφέραμε. Σας ευχαριστώ που με καθοδηγήσατε.",
}
MSG_FINISH_CONFIRMED = {
    "en" : "Great, we made it! Thanks for guiding me.",
    "de" : "Prima, wir haben es geschafft! Danke, dass Sie mich geführt haben.",
    "el" : "Ωραία, τα καταφέραμε! Σας ευχαριστώ που με καθοδηγήσατε.",
}
MSG_FINISH_CHECK = {
    "en" : "Alright, I'm {where}. Is that the finish?",
    "de" : "Gut, ich bin {where}. Ist das das Ziel?",
    "el" : "Ωραία, είμαι {where}. Αυτός είναι ο τερματισμός;",
}

# Each part of the map as the avatar says it, by content language, then by row and column thirds
MAP_TASK_SPOKEN_REGIONS = {
    "en": MAP_TASK_REGIONS,
    "de": {
        (0, 0): "in der oberen linken Ecke",  (0, 1): "am oberen Rand",  (0, 2): "in der oberen rechten Ecke",
        (1, 0): "auf der linken Seite",       (1, 1): "in der Mitte",    (1, 2): "auf der rechten Seite",
        (2, 0): "in der unteren linken Ecke", (2, 1): "am unteren Rand", (2, 2): "in der unteren rechten Ecke",
    },
    "el": {
        (0, 0): "στην πάνω αριστερή γωνία", (0, 1): "στο πάνω μέρος", (0, 2): "στην πάνω δεξιά γωνία",
        (1, 0): "στην αριστερή πλευρά",     (1, 1): "στη μέση",       (1, 2): "στη δεξιά πλευρά",
        (2, 0): "στην κάτω αριστερή γωνία", (2, 1): "στο κάτω μέρος", (2, 2): "στην κάτω δεξιά γωνία",
    },
}

# Where the avatar is beside a close landmark, by content language, then by the way that one lies
# ("below the bridge"; each names the landmark in the form its preposition takes)
MAP_TASK_BESIDE = {
    "en": {
        "up"         : "below the {label}",
        "up_right"   : "below and to the left of the {label}",
        "right"      : "to the left of the {label}",
        "down_right" : "above and to the left of the {label}",
        "down"       : "above the {label}",
        "down_left"  : "above and to the right of the {label}",
        "left"       : "to the right of the {label}",
        "up_left"    : "below and to the right of the {label}",
    },
    "de": {
        "up"         : "unter {dat}",
        "up_right"   : "links unter {dat}",
        "right"      : "links neben {dat}",
        "down_right" : "links über {dat}",
        "down"       : "über {dat}",
        "down_left"  : "rechts über {dat}",
        "left"       : "rechts neben {dat}",
        "up_left"    : "rechts unter {dat}",
    },
    "el": {
        "up"         : "κάτω από {acc}",
        "up_right"   : "κάτω αριστερά από {acc}",
        "right"      : "αριστερά από {acc}",
        "down_right" : "πάνω αριστερά από {acc}",
        "down"       : "πάνω από {acc}",
        "down_left"  : "πάνω δεξιά από {acc}",
        "left"       : "δεξιά από {acc}",
        "up_left"    : "κάτω δεξιά από {acc}",
    },
}

# The same when the avatar is right by the landmark (Greek joins "σε" to the article: "στη γέφυρα")
MAP_TASK_BESIDE_HERE = {
    "en" : "right by the {label}",
    "de" : "direkt neben {dat}",
    "el" : "ακριβώς δίπλα σ{acc}",
}


# One reply as the task may end with it: the words, how the task ended, and whether it asks
@dataclass(frozen=True, slots=True)
class FinishStep:
    message : str                # What the avatar says
    ended   : MapTaskEnd | None  # How the task ends with this reply (None while it goes on)
    asked   : bool               # The reply asks whether the avatar is at the finish


# ================================================================================
# Finish Step
# ================================================================================
# Where one reply leaves the task: over (at the finish, or on their yes), checking, or going on
def finish_step(
    task_map : TaskMap,            # The session's maps (the finish is the route's last point)
    position : Point,              # Where the reply leaves the avatar
    act      : FollowerAct,        # What the reply does (`finish`: the user says it's at the finish)
    message  : str,                # The reply's own words
    asked    : bool,               # The last saved reply asked whether the avatar is at the finish
    ended    : MapTaskEnd | None,  # How the task already ended (its closing line was cut off before the close)
    content  : str,                # The chat's content language, which every fixed line is said in
) -> FinishStep:
    # 1) Over already, or at the finish now: the closing line (after the reply's own words, if any)
    if ended is not None: return FinishStep(MSG_REACHED_FINISH[content] if (ended == "reached_finish") else MSG_FINISH_CONFIRMED[content], ended, False)
    if at_finish(task_map, position):
        closing = MSG_REACHED_FINISH[content] if (act == "finish") else f"{message} {MSG_REACHED_FINISH[content]}"
        return FinishStep(closing, "reached_finish", False)

    # 2) A reply about something else goes out as it is (and drops a question the avatar asked)
    if act != "finish": return FinishStep(message, None, False)

    # 3) The user's yes to the avatar's check ends the task; otherwise the avatar checks where it is
    if asked: return FinishStep(MSG_FINISH_CONFIRMED[content], "giver_confirmed", False)
    return FinishStep(MSG_FINISH_CHECK[content].format(where=where_am_i(task_map, position, content)), None, True)


# --------------------------------------------------------------------------------
# The Finish and the Avatar's Spot
# --------------------------------------------------------------------------------
# The avatar is within the finish's radius
def at_finish(task_map: TaskMap, position: Point) -> bool:
    return distance(position, task_map.giver.route[-1], task_map.scale) <= MAP_TASK_FINISH_RADIUS

# Where the avatar is on its map, in the chat's language: the part of it, and a landmark close by
def where_am_i(task_map: TaskMap, position: Point, content: str) -> str:
    nearest = min(task_map.landmarks.values(), key=lambda landmark: distance(position, landmark.at, task_map.scale) - landmark.radius)
    band    = distance_band(position, nearest, task_map.scale)
    part    = MAP_TASK_SPOKEN_REGIONS[content][region_cell(position)]
    if band == "far": return part

    # Right by it, or on one side of it ("below the bridge")
    toward = direction(position, nearest.at, task_map.scale)
    beside = MAP_TASK_BESIDE_HERE[content] if ((band == "here") or (toward is None)) else MAP_TASK_BESIDE[content][toward]
    return f"{part}, {beside.format(**nearest.spoken)}"
