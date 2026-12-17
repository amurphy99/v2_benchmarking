"""
The prop setting: whether the avatar has its prop, and whether it uses it.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.features.props.setting`

A task chat's avatar can have a prop of its own: its map, or its card. The
setting has three levels:

* `none`: no prop at all, just the avatar.
* `shown`: the prop is held or out, and never used. The avatar doesn't raise it
  or read it, and its eyes never go to it on purpose.
* `used`: the avatar also uses the prop with the turn. It raises it and reads it
  while a reply is worked out, looks at it as the reply shows what it did there,
  and glances at what the user names.

A chat starts at the level its condition names (`FEATURE_PROP_LEVELS`): in use
with cues, and only shown without them. A study step names its own level, and
the `set_prop` command sets another partway through a chat
(`consumers/processing/commands.py`).

The setting is not one of the on/off shared features. It has three levels, so it
is saved and sent on its own (`ChatRun.prop`, a study step's `prop`, the control
state's `prop`, each reply's timing), and a chat's record always names exactly
one of them.

The prop and the avatar's other cues are separate parts of each plan
(`avatar.prop_plan`), so each runs without the other: a chat without cues can
still use its prop, and a chat with cues can run with its prop only shown, or
with none.

A chat type opts in by listing the levels it takes in its `PROP_LEVELS`,
building the setting, and sending each of its plans through `prop_plan` with the
level. A chat type whose avatar has no prop (speech elicitation) lists `none`
alone, so its chats still record the level they ran at.

A prop held through the chat rests somewhere between turns, and a chat type can
say where at each level it is out at (`rests`): the map and the card are lowered
at both, and the Negotiation avatar's laptop has its lid open while it is only
shown and half shut between turns while it is in use.

NOTE: Set partway through a chat, the prop goes at once to where its new level
      leaves it, with a plan of its own. Like any newer plan, that one drops the
      waiting steps of a reply's plan still under way, so a change during a
      reply can cost that reply its last steps.

"""
from __future__ import annotations
from typing     import TYPE_CHECKING

# From this project
from ....services.bg_helpers import fire_and_log
from   ...avatar             import PROP_RESTS_LOWERED, prop_level_plan, send_avatar_plan
from    ..config             import FEATURE_PROP_LEVELS

if TYPE_CHECKING: from ...base import ChatHarness

# What a chat type's `PROP_LEVELS` lists: every level with a prop, and the one level left without one
# (`PROP_LEVELS` in `frontend/src/api/models.ts` and each mode's `propLevels` in `chatModes.ts` copy them)
PROP_LEVELS_WITH_PROP = ("none", "shown", "used")
PROP_LEVELS_NO_PROP   = ("none",)


# --------------------------------------------------------------------------------
# Prop Setting
# --------------------------------------------------------------------------------
# The level a chat's prop is set to: none, shown and never used, or in use
class PropSetting:
    # Start at the condition's level (a chat type whose avatar has no prop takes `none`)
    def __init__(
        self,
        harness : ChatHarness,                            # The chat whose prop this is
        held    : str | None       = None,                # The prop the avatar holds through the chat (None for no prop, or one out only for a turn)
        rests   : dict[str, float] = PROP_RESTS_LOWERED,  # How far a held prop is raised between turns, at each level it is out at
    ) -> None:
        start        = FEATURE_PROP_LEVELS[harness.condition]
        self.harness = harness
        self.held    = held
        self.rests   = rests
        self.live    = False                                                # The chat's first plan has gone out (its harness says so)
        self._level  = start if (start in harness.PROP_LEVELS) else "none"  # This connection's level

    # The level (the `set_prop` command sets another partway through a chat)
    @property
    def level(self) -> str:
        return self._level

    # Set once the chat has started, the prop goes at once to where its new level rests it
    # (put away for none; a study step's level is set before the chat starts)
    @level.setter
    def level(self, level: str) -> None:
        before, self._level = self._level, level
        plan = prop_level_plan(self.harness.turn_number, self.held, before, level, self.rests) if (self.live and (level != before)) else None
        if plan is not None: fire_and_log(send_avatar_plan(self.harness.consumer, plan), name=f"{self.harness.NAME}::prop_{level}")

    # Whether the avatar uses its prop with the turn
    @property
    def used(self) -> bool:
        return self._level == "used"
