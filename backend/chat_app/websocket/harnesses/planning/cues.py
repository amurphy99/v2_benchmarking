"""
The planning harness's cues: reading the card, glancing at items, and nudging.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.planning.cues`

They run beside the shared `BackToListening` (`harnesses/cues.py`), which lowers
the card and looks back at the user when newer speech cancels a reply. The
harness itself sends the look that reads the card over while a reply is
prepared, through `publish_plan`, so it always goes out before the reply's own
plan. Each cue here reacts to the turn events with an avatar plan
(`behaviors.py`), or with a turn of the avatar's own:

* `ItemGlance` glances at an item's line on the card the moment the user names
  the item ("for dessert, maybe..."), while the avatar is listening. It is part
  of using the card, so it runs while the card is in use (`features/props/`).
* `QuietNudge` asks for a turn that invites the user to keep going after a long
  silence on their turn, a few times in a row at most. It is switched on by the
  `cues` condition.

A new plan drops every older plan's waiting steps, so the glance only fires
while no reply is being prepared or played (it would cut that reply's plan short).

`PlanningBackchannels` gives signs of listening when the user pauses mid-thought:
the shared feature (`features/backchannels/`) with this chat's neutral signs
(`behaviors.py`), on in the conditions its switch lists (with cues).

"""
from __future__ import annotations
from typing     import TYPE_CHECKING

import re

# From this project
from ...services.bg_helpers       import fire_and_log
from  ..avatar                    import send_avatar_plan
from  ..cues                      import KeywordCue, SilenceWatcher
from  ..features.backchannels.cue import Backchannels
from  ..languages                 import matching_text
from   .behaviors                 import PLANNING_SIGNS, PLANNING_SOUNDS, glance_plan
from   .config                    import PLANNING_MAX_NUDGES, PLANNING_NUDGE_AFTER_SEC

if TYPE_CHECKING:
    from ..base    import FinalUtterance
    from  .harness import PlanningHarness


# --------------------------------------------------------------------------------
# Item Glance
# --------------------------------------------------------------------------------
# Glance at an item's line on the card the moment the user names the item
# (never while a reply owns the avatar, and only while the card is in use)
class ItemGlance(KeywordCue):
    harness              : PlanningHarness
    QUIET_WHILE_REPLYING = True

    # Listen for each item's every name in the chat's language ("main course", "entree"), longest first
    def __init__(self, harness: PlanningHarness) -> None:
        super().__init__(harness)
        self.PATTERNS = {
            item.id: re.compile(r"\b(" + "|".join(re.escape(matching_text(name)) for name in sorted(item.names, key=len, reverse=True)) + r")\b")
            for item in harness.scenario.items
        }
        self._glances = 0  # Glances so far (in each plan's id)

    # Glance at the named item's line
    def on_match(self, name: str, match: re.Match[str]) -> None:
        if not self.harness.props.used: return
        self._glances += 1
        plan = glance_plan(self.harness.scenario, name, self._glances)
        fire_and_log(send_avatar_plan(self.harness.consumer, plan), name=f"{self.harness.NAME}::item_glance")


# --------------------------------------------------------------------------------
# Quiet Nudge
# --------------------------------------------------------------------------------
# Invite the user to keep going after a long silence on their turn (a few times in a row at most)
class QuietNudge(SilenceWatcher):
    harness        : PlanningHarness
    THRESHOLDS_SEC = (PLANNING_NUDGE_AFTER_SEC,)

    # Start with no nudges given
    def __init__(self, harness: PlanningHarness) -> None:
        super().__init__(harness)
        self._nudges = 0  # Nudges since the user last spoke

    # The user spoke: the count starts over
    def on_final(self, utterance: FinalUtterance) -> None:
        super().on_final(utterance)
        self._nudges = 0

    # Ask for a nudge turn (none once the plan is approved, or after too many in a row)
    def on_silence(self, seconds: float) -> None:
        if (self._nudges >= PLANNING_MAX_NUDGES) or (self.harness.state.stage == "approved"): return
        if self.harness.request_turn(): self._nudges += 1


# Signs of listening at pauses, with this chat's neutral sound, signs, and gestures (a smile could read as agreeing)
class PlanningBackchannels(Backchannels):
    SOUNDS   = PLANNING_SOUNDS
    SIGNS    = PLANNING_SIGNS
    GESTURES = ("nod", "tilt", "none")
