"""
The Negotiation avatar's props: every plan with its laptop or with its screens.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.negotiation.behaviors`

With an avatar drawn with them (the Robot), the member of staff the avatar plays
works at its system in place of a card. It has two props to work at, a laptop
and a pair of hologram screens, and a chat uses the one `NEGOTIATION_PROP` names
(`harness.py`). An avatar without them (the Smiley) keeps the card every
planning chat type has (`planning/behaviors.py`).

A turn reads the same way with either. The wait always looks the same, and the
first moment of the reply shows what kind of reply it is:

* **While a reply is worked out,** the avatar turns to its prop and works at it.
* **As the reply's voice starts,** it looks back at the user with the reply's
  reaction, and the prop closes a moment in.
* **When the exchange settled an item,** it is at its prop as the voice starts
  and nods, as if entering the choice, then looks up.
* **When the reply brings up one of its limits** (it mentions a constraint of its
  own, or picks the `check_card` behavior), it keeps reading its prop for the
  first moment of the reply, then looks up with the reply's reaction.
* **The intro's "how it works" line** opens the prop as it says it has things of
  its own, with one look at it, and closes it as the line ends.

Nothing here runs while the user talks: neither prop is looked at for a word
they say.

**The laptop** stays beside the avatar through the chat, like a front desk's
computer. Between turns its lid is half shut, and it opens all the way while the
avatar works at it. The typing needs no plan: the client types whenever the
avatar looks at its open laptop (`HARNESS_PROTOCOL.md` §3.3). With the prop only
shown, the laptop is out and open through the whole chat, and nothing moves it
or looks at it.

**The hologram screens** are never held. The right one (what the avatar can
offer) opens as it turns to it, and when the wait goes on the left one (the
customer's booking) opens too, and it goes from one to the other (the reply's
plan drops the turns still waiting). A choice is entered on the booking. With
the prop only shown, a screen still opens while the avatar works out its reply
and closes into the reply, and the avatar never turns to it.

Each plan is built whole, and the harness sends the parts its chat shows
(`avatar.prop_plan`). With the prop out of use the avatar's eyes go up and aside
while it thinks, away from its prop. With no prop, nothing comes out.

The timings come from the prop preview page, where these turns were tuned first
(`frontend/src/pages/avatar_demo/prop_preview/utils/negotiationTurns.ts` shows
the same frames).

"""
from __future__ import annotations
from typing     import Sequence, TYPE_CHECKING

# From this project
from ..avatar             import PROP_RESTS_LOWERED, THINKING_LOOK
from ..planning.behaviors import PLANNING_INTRO_BEHAVIORS, PLANNING_REPLY_PLAN_EXPIRE_MS
from ..reactions          import REACTIONS, reaction_steps

if TYPE_CHECKING:
    from ..avatar                   import AvatarPlan
    from ..features.intro.flow      import IntroMove
    from ..planning.response_models import Behavior

# Avatars drawn with a laptop and hologram screens
# (each avatar whose `plans.props` names them in the frontend's `avatar/avatarRegistry.tsx`)
NEGOTIATION_PROP_AVATARS = frozenset({"robot"})

# The eyes while it thinks with its prop out of use: up and aside, away from the side its prop is on
NEGOTIATION_THINKING_LOOK = {"on": "user", "offset": [-THINKING_LOOK["offset"][0], THINKING_LOOK["offset"][1]]}

# The small nod as a choice just agreed is entered
NEGOTIATION_ENTER_NOD = {"name": "Nod", "strength": 0.3}

# --------------------------------------------------------------------------------
# Reply Timing (from the start of a reply's audio)
# --------------------------------------------------------------------------------
NEGOTIATION_LOOK_BACK_MS   = 1_500  # Holding the user's gaze once the avatar looks up
NEGOTIATION_CLOSE_MS       = 1_600  # The prop closes: the laptop's lid goes back to half, or the screens close
NEGOTIATION_READ_OUT_MS    =   900  # Reading a limit off the prop before looking up
NEGOTIATION_ENTER_NOD_MS   =   500  # Entering an agreed choice: the nod
NEGOTIATION_ENTER_BACK_MS  = 1_300  # ...the look up
NEGOTIATION_ENTER_CLOSE_MS = 2_000  # ...and the prop closing (later, so it is still open as the avatar looks up)

# --------------------------------------------------------------------------------
# The Intro's "How It Works" Line
# --------------------------------------------------------------------------------
NEGOTIATION_SHOW_AT_MS    =   700  # The prop opens this far into the line
NEGOTIATION_SHOW_LOOK_MS  =   900  # How long the avatar looks at it
NEGOTIATION_SHOW_BACK_MS  = 1_900  # It is back on the user this far in
NEGOTIATION_SHOW_CLOSE_MS =   300  # The prop closes this long before the line ends

# --------------------------------------------------------------------------------
# The Laptop's Lid (a `prop.raise`: 0 is shut, 1 is open)
# --------------------------------------------------------------------------------
NEGOTIATION_LAPTOP_OPEN_RAISE = 1    # While the avatar works at it, and all through a chat that only shows it
NEGOTIATION_LAPTOP_REST_RAISE = 0.5  # Between turns while it is in use: half shut (the client hides the hands below 0.55)

# The lid open and the avatar turned to the laptop, where it types and reads
NEGOTIATION_LAPTOP_AT_WORK = {"prop": {"raise": NEGOTIATION_LAPTOP_OPEN_RAISE}, "gaze": {"on": "laptop"}}

# --------------------------------------------------------------------------------
# The Hologram Screens
# --------------------------------------------------------------------------------
# The screens' gaze frames, in the order it turns to them: what it can offer, then the booking
NEGOTIATION_SCREEN_FRAMES = ("hologram_right", "hologram_left")

# How long the avatar stays on each screen while a reply is worked out, in turn (ms)
NEGOTIATION_SCREEN_STAYS_MS = (2_700, 2_500, 2_800, 2_600, 2_700, 2_500)


# ================================================================================
# The Plans With Either Prop
# ================================================================================
# What both props' plans share: a reply's plan, an intro line's, and a choice entered late
class _DeskPlans:
    """
    Each prop subclasses this with the pieces below and the two plans that are its
    own: the chat's first, and the one while a reply is worked out. It is not a set
    of plans itself.
    """
    GLANCES = False  # Neither prop is looked at for a word the user says

    # What each prop supplies
    HELD  : str | None         # The prop it holds through the chat (None for one that is out only for a turn)
    RESTS : dict[str, float]   # How far a held one is raised between turns, at each level it is out at
    ENTER : dict[str, object]  # A step's actions that open it and turn to where a choice is entered
    SHOW  : dict[str, object]  # ...and that open it for the intro's "how it works" line, with one look at it
    CLOSE : dict[str, object]  # The `prop` action that closes it again

    # One reply's plan: the eyes back on the user with its reaction, and the prop closed a moment in
    # (in use, a settled item is entered first, and a limit is read off the prop first)
    def reply(
        self,
        turn     : int,            # The harness's turn number (in the plan's id, and echoed in feedback)
        behavior : Behavior,       # The behavior the reply picked
        about    : str | None,     # The item it is about (neither prop has a line for one)
        settled  : Sequence[str],  # Items the exchange settled (none while the prop is out of use)
        limit    : bool,           # The reply brought up one of the avatar's own constraints
        prop_use : bool,           # The prop is in use
    ) -> AvatarPlan:
        reads = limit or (behavior == "check_card")
        if   prop_use and settled: steps = self._enter_steps(behavior)
        elif prop_use and reads:   steps = self._limit_steps(behavior)
        else:                      steps = [*_look_back_steps(behavior, {"state": "idle"}), *self._close_steps(NEGOTIATION_CLOSE_MS, prop_use)]
        return _reply_plan(turn, steps)

    # An intro line's plan: its reaction, or the prop shown for the "how it works" line
    def intro(self, turn: int, move: IntroMove, prop_use: bool) -> AvatarPlan:
        shows = (move == "explain") and self._moves(prop_use)
        steps = self._show_steps() if shows else _look_back_steps(PLANNING_INTRO_BEHAVIORS[move], {"state": "idle"})
        return _reply_plan(turn, steps)

    # Choices settled after their reply went out: entered right away, with the same nod and look up
    def writing(self, turn: int, settled: Sequence[str]) -> AvatarPlan:
        steps = [
            {**self.ENTER,                                                "ms": NEGOTIATION_ENTER_NOD_MS},
            {"move": NEGOTIATION_ENTER_NOD,                               "ms": NEGOTIATION_ENTER_BACK_MS  - NEGOTIATION_ENTER_NOD_MS},
            {"gaze": {"on": "user", "hold_ms": NEGOTIATION_LOOK_BACK_MS}, "ms": NEGOTIATION_ENTER_CLOSE_MS - NEGOTIATION_ENTER_BACK_MS},
            {"prop": self.CLOSE},
        ]
        return {"id": f"t{turn}-write", "turn": turn, "steps": steps}

    # After a cancelled reply: the prop closed and the eyes free at once
    def back(self, turn: int) -> AvatarPlan:
        return {"id": f"t{turn}-listen", "turn": turn, "steps": [{"prop": self.CLOSE, "gaze": "release"}]}

    # Whether the prop moves with the turn: one in use does, and so does a shown one that is never held
    def _moves(self, prop_use: bool) -> bool:
        return prop_use or (self.HELD is None)

    # Close the prop this far into a reply's audio (no step for a prop that doesn't move with the turn)
    def _close_steps(self, wait_ms: int, prop_use: bool) -> list[dict[str, object]]:
        return [{"start_on": "reply_audio", "wait_ms": wait_ms, "prop": self.CLOSE}] if self._moves(prop_use) else []

    # The exchange settled an item: at its prop as the voice starts, with a nod and then a look up
    def _enter_steps(self, behavior: Behavior) -> list[dict[str, object]]:
        return [
            {"start_on": "reply_audio", "state": "idle", **self.ENTER, "ms": 0},
            {"start_on": "reply_audio", "wait_ms": NEGOTIATION_ENTER_NOD_MS, "move": NEGOTIATION_ENTER_NOD, "ms": 0},
            *_look_back_steps(behavior, {"wait_ms": NEGOTIATION_ENTER_BACK_MS}),
            *self._close_steps(NEGOTIATION_ENTER_CLOSE_MS, True),
        ]

    # The reply brings up a limit: the avatar reads it off its prop as it starts to speak, then looks up
    def _limit_steps(self, behavior: Behavior) -> list[dict[str, object]]:
        return [
            {"start_on": "reply_audio", "state": "idle", "ms": 0},
            *_look_back_steps(behavior, {"wait_ms": NEGOTIATION_READ_OUT_MS}),
            *self._close_steps(NEGOTIATION_CLOSE_MS, True),
        ]

    # The intro's "how it works" line: the prop opens as it is mentioned, and closes as the line ends
    def _show_steps(self) -> list[dict[str, object]]:
        return [
            {"start_on": "reply_audio", "state": "idle", "gaze": {"on": "user"}, "ms": 0},
            {"start_on": "reply_audio", "wait_ms":  NEGOTIATION_SHOW_AT_MS,    **self.SHOW, "ms": 0},
            {"start_on": "reply_audio", "wait_ms":  NEGOTIATION_SHOW_BACK_MS,  "gaze": {"on": "user", "hold_ms": NEGOTIATION_LOOK_BACK_MS}, "ms": 0},
            {"start_on": "reply_end",   "wait_ms": -NEGOTIATION_SHOW_CLOSE_MS, "prop": self.CLOSE},
        ]


# --------------------------------------------------------------------------------
# The Laptop
# --------------------------------------------------------------------------------
# Every plan with the laptop, which stays beside the avatar through the chat
class LaptopPlans(_DeskPlans):
    HELD  = "laptop"
    RESTS = {"shown": NEGOTIATION_LAPTOP_OPEN_RAISE, "used": NEGOTIATION_LAPTOP_REST_RAISE}
    ENTER = NEGOTIATION_LAPTOP_AT_WORK
    SHOW  = {"prop": {"raise": NEGOTIATION_LAPTOP_OPEN_RAISE}, "gaze": {"on": "laptop", "hold_ms": NEGOTIATION_SHOW_LOOK_MS}}
    CLOSE = {"raise": NEGOTIATION_LAPTOP_REST_RAISE}

    # Bring the laptop out as the chat starts, its lid as far open as it rests at its level
    def start(self, prop_use: bool) -> AvatarPlan:
        rest = self.RESTS["used" if prop_use else "shown"]
        return {"id": "start", "steps": [{"prop": {"hold": "laptop", "raise": rest}, "state": "idle"}]}

    # While a reply is worked out: the lid opens as it turns to the laptop, where it types and reads
    # (out of use, nothing moves, and the eyes go up and aside)
    def thinking(self, turn: int, prop_use: bool) -> AvatarPlan:
        look = NEGOTIATION_LAPTOP_AT_WORK if prop_use else {"gaze": NEGOTIATION_THINKING_LOOK}
        return {"id": f"t{turn}-think", "turn": turn, "steps": [{"state": "thinking", **look}]}


# --------------------------------------------------------------------------------
# The Hologram Screens
# --------------------------------------------------------------------------------
# Every plan with the screens, out only for a turn (right: what it can offer; left: the booking)
class ScreenPlans(_DeskPlans):
    HELD  = None
    RESTS = PROP_RESTS_LOWERED
    ENTER = {"prop": {"hold": "hologram", "screens": "both"}, "gaze": {"on": "hologram_left"}}
    SHOW  = {"prop": {"hold": "hologram"}, "gaze": {"on": "hologram_right", "hold_ms": NEGOTIATION_SHOW_LOOK_MS}}
    CLOSE = {"hold": None}

    # Start idle (there is nothing to pick up)
    def start(self, prop_use: bool) -> AvatarPlan:
        return {"id": "start", "steps": [{"state": "idle"}]}

    # While a reply is worked out: the right screen opens as it turns to it, then it goes between the two
    # (out of use, the screen still opens, and the eyes go up and aside)
    def thinking(self, turn: int, prop_use: bool) -> AvatarPlan:
        opening = {"state": "thinking", "prop": {"hold": "hologram", "screens": "right"}}
        if not prop_use: return {"id": f"t{turn}-think", "turn": turn, "steps": [{**opening, "gaze": NEGOTIATION_THINKING_LOOK}]}

        # Each stay, the first two of them with a screen opening
        steps    = [{"gaze": {"on": NEGOTIATION_SCREEN_FRAMES[place % 2]}, "ms": stay} for place, stay in enumerate(NEGOTIATION_SCREEN_STAYS_MS)]
        steps[0] = {**opening, **steps[0]}
        steps[1] = {"prop": {"hold": "hologram", "screens": "both"}, **steps[1]}
        return {"id": f"t{turn}-think", "turn": turn, "steps": steps}


# Each prop's set of plans, by the prop's name (`harness.NEGOTIATION_PROP` picks one)
NEGOTIATION_PROP_PLANS: dict[str, type[_DeskPlans]] = {"laptop": LaptopPlans, "hologram": ScreenPlans}


# --------------------------------------------------------------------------------
# Reply Steps
# --------------------------------------------------------------------------------
# A reply's plan around its steps (it can wait on the end of a long line, like the card's)
def _reply_plan(turn: int, steps: list[dict[str, object]]) -> AvatarPlan:
    return {"id": f"t{turn}-reply", "turn": turn, "feedback": "end", "expire_ms": PLANNING_REPLY_PLAN_EXPIRE_MS, "steps": steps}

# Look back at the user with a reply's reaction, from a moment in its audio
# (the last step lasts no time, so the prop's own moment after it comes when it should)
def _look_back_steps(behavior: Behavior, moment: dict[str, object]) -> list[dict[str, object]]:
    reaction = behavior if (behavior in REACTIONS) else "none"  # The card's two looks are no reaction
    steps    = reaction_steps(reaction, {"start_on": "reply_audio", **moment}, {"on": "user", "hold_ms": NEGOTIATION_LOOK_BACK_MS})
    return [*steps[:-1], {**steps[-1], "ms": 0}]
