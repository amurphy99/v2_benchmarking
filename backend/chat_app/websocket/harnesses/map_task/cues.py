"""
The Map Task's cues: the avatar's eyes follow the directions as they are heard.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.map_task.cues`

They run beside the shared `BackToListening` (`harnesses/cues.py`), which lowers
the map when newer speech cancels a reply. Both glances are part of using the
map, so they run while the map is in use (`features/props/`). They react to
the user's words the moment they are recognized, and only while the avatar is
listening (their plans would cut a reply's plan short):

* `LandmarkGlance` glances at a landmark on the avatar's map as the user names
  it, or searches the map with a slight frown for one the avatar doesn't have.
* `DirectionGlance` looks from the avatar's spot toward a direction as the user
  says it ("go up", "to the right").

`MapTaskBackchannels` gives signs of listening when the user pauses mid-direction:
the shared feature (`features/backchannels/`) with this chat's neutral signs
(`behaviors.py`), on in the conditions its switch lists (with cues).

"""
from __future__ import annotations
from typing     import TYPE_CHECKING

import re

# From this project
from ...services.bg_helpers       import fire_and_log
from  ..avatar                    import send_avatar_plan
from  ..cues                      import KeywordCue
from  ..features.backchannels.cue import Backchannels
from   .behaviors                 import MAP_TASK_SIGNS, MAP_TASK_SOUNDS, direction_plan, landmark_glance_plan, search_plan
from   .understanding             import lexicon_pattern, names_on_map

if TYPE_CHECKING:
    from ..avatar  import AvatarPlan
    from  .harness import MapTaskHarness

# Direction words by content language, then by the way they point (as `matching_text` leaves a turn)
# (English "right" alone is too often "okay" to count; "rechts" and "δεξιά" mean only the side)
MAP_TASK_SPOKEN_DIRECTIONS = {
    "en": {
        "up"    : re.compile(r"\b(up|upwards?|north(wards?)?)\b",       re.IGNORECASE),
        "down"  : re.compile(r"\b(down|downwards?|south(wards?)?)\b",   re.IGNORECASE),
        "left"  : re.compile(r"\b(left|west(wards?)?)\b",               re.IGNORECASE),
        "right" : re.compile(r"\b((on|to) (the|your) right|(go|going|turn|turning|head|heading|move|moving|bear|veer|curve) right|right(-hand)? side|east(wards?)?)\b", re.IGNORECASE),
    },
    "de": {
        "up"    : re.compile(r"\b(hoch|rauf|hinauf|aufwärts|nach oben|norden|nördlich|nordwärts)\b",       re.IGNORECASE),
        "down"  : re.compile(r"\b(runter|hinunter|herunter|abwärts|nach unten|süden|südlich|südwärts)\b", re.IGNORECASE),
        "left"  : re.compile(r"\b(links|westen|westlich|westwärts)\b",                                    re.IGNORECASE),
        "right" : re.compile(r"\b(rechts|osten|östlich|ostwärts)\b",                                      re.IGNORECASE),
    },
    "el": {
        "up"    : re.compile(r"\b(πανω|επανω|βορεια|βορρα)\b", re.IGNORECASE),
        "down"  : re.compile(r"\b(κατω|νοτια|νοτο)\b",         re.IGNORECASE),
        "left"  : re.compile(r"\b(αριστερα|δυτικα)\b",         re.IGNORECASE),
        "right" : re.compile(r"\b(δεξια|ανατολικα)\b",         re.IGNORECASE),
    },
}


# Send a plan to the harness's client, as its chat shows it, without holding up the turn event
def _send_plan(harness: MapTaskHarness, plan: AvatarPlan, name: str) -> None:
    fire_and_log(send_avatar_plan(harness.consumer, harness.shown(plan)), name=f"map_task::{name}")


# --------------------------------------------------------------------------------
# Landmark Glance
# --------------------------------------------------------------------------------
# Glance at a landmark on the avatar's map as the user names it, or search for one it doesn't have
# (only while the map is in use)
class LandmarkGlance(KeywordCue):
    harness              : MapTaskHarness
    QUIET_WHILE_REPLYING = True

    # Listen for every landmark name on either map, the longest first (as a turn is read)
    def __init__(self, harness: MapTaskHarness) -> None:
        super().__init__(harness)
        self.PATTERNS   = {"landmark": lexicon_pattern(harness.task_map, harness.language.content)}
        self._landmarks = names_on_map(harness.task_map)  # The avatar's landmark for each of its names
        self._looks     = 0                               # Looks so far (in each plan's id)

    # Glance at the named landmark, or search for it when the avatar's map doesn't have it
    def on_match(self, name: str, match: re.Match[str]) -> None:
        if not self.harness.props.used: return
        self._looks += 1
        landmark = self._landmarks.get(match.group(1))
        plan     = search_plan(self._looks) if (landmark is None) else landmark_glance_plan(landmark, self._looks)
        _send_plan(self.harness, plan, "landmark_glance")


# --------------------------------------------------------------------------------
# Direction Glance
# --------------------------------------------------------------------------------
# Look from the avatar's spot toward a direction as the user says it (only while the map is in use)
class DirectionGlance(KeywordCue):
    harness              : MapTaskHarness
    QUIET_WHILE_REPLYING = True

    # Listen for the direction words of the chat's language, and start with no looks
    def __init__(self, harness: MapTaskHarness) -> None:
        super().__init__(harness)
        self.PATTERNS = MAP_TASK_SPOKEN_DIRECTIONS[harness.language.content]
        self._looks   = 0  # Looks so far (in each plan's id)

    # Look toward the direction just said, from where the avatar is now
    def on_match(self, name: str, match: re.Match[str]) -> None:
        if not self.harness.props.used: return
        self._looks += 1
        _send_plan(self.harness, direction_plan(self.harness.state.position, name, self._looks, self.harness.task_map.scale), "direction_glance")


# Signs of listening at pauses, with this chat's neutral sound, signs, and gestures (a smile could read as an answer)
class MapTaskBackchannels(Backchannels):
    SOUNDS   = MAP_TASK_SOUNDS
    SIGNS    = MAP_TASK_SIGNS
    GESTURES = ("nod", "tilt", "none")
