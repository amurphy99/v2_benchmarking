"""
The planning avatar's plans: its setup, its card, and each named behavior.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.planning.behaviors`

The reply calls pick a behavior by name (`response_models.Behavior`), and code
turns it into an avatar plan built from the Smiley's own names
(`HARNESS_PROTOCOL.md` §9): one of the avatar's two looks at its card, or one of
the shared reactions (`harnesses/reactions.py`). Every reply's plan starts with
the reply's audio: the card comes down, the avatar looks at the user (and is idle
once it stops talking), and the behavior plays on top. When the exchange
settled an item, the avatar then looks down at that item's line on its card and
nods, as if writing the choice in. The reactions with a hand are left out of a
planning chat type's menu, since the avatar's own hands fade while it holds the
card (Ponder keeps its look up and away, without the hand on the chin).

The avatar's own card has its constraints at the top, then a line for each
item. Each plan here is built whole, and the harness sends the parts its chat
shows (`avatar.prop_plan`): what the chat's prop setting leaves of the card
(`features/props/`: all of it in use, only the card held when it is shown, and
nothing with none), and the avatar's other cues, with the `cues` condition. A
plan with nothing left to show goes out cut down to the conversation state it
sets.
Card points are 0-1 across and down the card as the avatar reads it, from its
top-left corner (`HARNESS_PROTOCOL.md` §8.2).

The signs of listening at the user's pauses (`features/backchannels/`) stay
neutral here: nods, a tilt, and "mm-hm". "Yeah" in the middle of a proposal
would sound like the avatar had agreed to it.

The harness reaches every plan with the card through `CardPlans`, so a planning
chat type whose avatar has another prop can give it a set of its own in its
place (`PropPlans`; the Negotiation avatar's laptop and its hologram screens are
two, `negotiation/behaviors.py`).

"""
from __future__ import annotations
from typing     import Protocol, Sequence, TYPE_CHECKING

# From this project
from ..avatar                    import PROP_RESTS_LOWERED, THINKING_LOOK, listening_plan
from ..features.backchannels.cue import BACKCHANNEL_NOD, BACKCHANNEL_TILT, listening_sound
from ..reactions                 import reaction_steps

if TYPE_CHECKING:
    from ..avatar              import AvatarPlan, AvatarSetup, AvatarSounds
    from ..features.intro.flow import IntroMove
    from  .response_models     import Behavior
    from  .scenarios           import Scenario

# Session settings in each condition (with cues, the client's idle glances and listening sway run too;
# without them, not even the small changes of the eyes with the state)
PLANNING_SETUP_CUES    = {"rest": "Slightly Smiling Face", "auto": {"idle_glances": True,  "thinking_look": False, "speech_gaze": False, "listening_motions": True }}
PLANNING_SETUP_NO_CUES = {"rest": "Slightly Smiling Face", "auto": {"idle_glances": False, "thinking_look": False, "speech_gaze": False, "listening_motions": False, "state_eyes": False}}

# --------------------------------------------------------------------------------
# The Avatar's Card
# --------------------------------------------------------------------------------
PLANNING_CARD_CONSTRAINTS  = (0.50, 0.22)  # The middle of the avatar's constraints, at the top
PLANNING_CARD_LINES_TOP    = 0.56          # The first item's line
PLANNING_CARD_LINES_BOTTOM = 0.86          # The last item's line
PLANNING_CARD_LINE_X       = 0.60          # Where a choice is written along its line
PLANNING_CARD_READ_RADIUS  = 0.35          # How far the eyes wander while reading the card over

# --------------------------------------------------------------------------------
# Plan Timing
# --------------------------------------------------------------------------------
PLANNING_GLANCE_MS            = 700     # A glance at a spot on the card
PLANNING_READ_MS              = 900     # Reading the avatar's constraints before saying one
PLANNING_LOOK_BACK_MS         = 1_500   # Holding the user's gaze after looking away
PLANNING_WRITE_MS             = 900     # Looking at an item's line while "writing" a choice in
PLANNING_REPLY_PLAN_EXPIRE_MS = 45_000  # A reply's plan waits for the end of its audio, which can be long after it arrives

# Raised height of the card while the avatar reads it over (thinking) or reads its constraints
PLANNING_CARD_THINK_RAISE = 0.6
PLANNING_CARD_READ_RAISE  = 1.0

# The prop the avatar holds through the chat (a `prop.hold` name, `HARNESS_PROTOCOL.md` §9.4)
PLANNING_PROP = "card"

# How the avatar acts while saying each intro line (`features/intro/`)
PLANNING_INTRO_BEHAVIORS = {
    "opening"   : "smile",
    "ask_again" : "none",
    "explain"   : "glance_at_card",
    "answer"    : "nod",
    "wait"      : "nod",
    "start"     : "smile",
    "say_again" : "sorry",
}

# The nod while "writing" a settled choice in
PLANNING_WRITE_NOD = {"name": "Nod", "strength": 0.3}

# The avatar's listening sound by content language: the name a sign plays -> the words it says
PLANNING_SOUNDS = {
    "en" : {"mm_hm": "Mm-hm."},
    "de" : {"mm_hm": "Mhm."},
    "el" : {"mm_hm": "Αχά."},
}

# The signs of listening at pauses, in turn
PLANNING_SIGNS: tuple[dict[str, object], ...] = (
    {"move": BACKCHANNEL_NOD,  "sound": listening_sound("mm_hm")},
    {"move": BACKCHANNEL_TILT},
    {"move": BACKCHANNEL_NOD},
)


# ================================================================================
# Setup and Standing Plans
# ================================================================================
# Session settings for the chat's condition, with the signs' sound in either and each state's light while
# those are on (each setup replaces the last)
def setup_for(with_cues: bool, sounds: AvatarSounds, lights: dict[str, object]) -> AvatarSetup:
    setup = PLANNING_SETUP_CUES if with_cues else PLANNING_SETUP_NO_CUES
    return {**setup, "sounds": sounds, "lights": lights}

# Pick the card up as the chat starts, idle (a chat with no prop is sent only the state)
def start_plan() -> AvatarPlan:
    return {"id": "start", "steps": [{"prop": {"hold": PLANNING_PROP}, "state": "idle"}]}

# Raise the card and read it over while a reply is prepared (out of use: look up and aside)
def thinking_plan(turn: int, prop_use: bool) -> AvatarPlan:
    read_over = {"on": "card", "scan": {"around": [0.5, 0.55], "radius": PLANNING_CARD_READ_RADIUS}}
    look      = {"prop": {"raise": PLANNING_CARD_THINK_RAISE}, "gaze": read_over} if prop_use else {"gaze": THINKING_LOOK}
    return {"id": f"t{turn}-think", "turn": turn, "steps": [{"state": "thinking", **look}]}

# A quick look at an item's line on the card, the moment the user names it
def glance_plan(scenario: Scenario, item_id: str, count: int) -> AvatarPlan:
    return {"id": f"glance-{item_id}-{count}", "steps": [{"gaze": {"on": "card", "at": item_spot(scenario, item_id), "hold_ms": PLANNING_GLANCE_MS}}]}

# Where an item's choice is written on the avatar's card (its lines run down the card in order)
def item_spot(scenario: Scenario, item_id: str) -> list[float]:
    index = scenario.item_ids.index(item_id)
    count = len(scenario.items)
    share = (index / (count - 1)) if (count > 1) else 0.5
    return [PLANNING_CARD_LINE_X, PLANNING_CARD_LINES_TOP + ((PLANNING_CARD_LINES_BOTTOM - PLANNING_CARD_LINES_TOP) * share)]


# ================================================================================
# Reply Plans
# ================================================================================
# One reply's plan: card down and eyes on the user as it starts, its behavior, then writing in what it settled
def reply_plan(
    scenario : Scenario,       # The scenario (for where each item's line is)
    turn     : int,            # The harness's turn number (in the plan's id, and echoed in feedback)
    behavior : Behavior,       # The behavior the reply picked
    about    : str | None,     # The item it is about (None for none)
    settled  : Sequence[str],  # Items the exchange settled, in order
) -> AvatarPlan:
    # The behavior, then each settled choice written in once the reply has been said
    steps = [*_behavior_steps(scenario, behavior, about), *_writing_steps(scenario, settled, {"start_on": "reply_end"})]
    return {"id": f"t{turn}-reply", "turn": turn, "feedback": "end", "expire_ms": PLANNING_REPLY_PLAN_EXPIRE_MS, "steps": steps}

# Write choices in right away, for items settled after their reply went out (reply_then_track)
def writing_plan(scenario: Scenario, turn: int, settled: Sequence[str]) -> AvatarPlan:
    return {"id": f"t{turn}-write", "turn": turn, "steps": _writing_steps(scenario, settled, {})}

# Look down at each settled item's line and nod as if writing it in, then back at the user (no steps for none)
def _writing_steps(scenario: Scenario, settled: Sequence[str], moment: dict[str, object]) -> list[dict[str, object]]:
    if not settled: return []
    steps = [{"gaze": {"on": "card", "at": item_spot(scenario, item_id), "hold_ms": PLANNING_WRITE_MS}, "move": PLANNING_WRITE_NOD} for item_id in settled]
    steps[0].update(moment)
    return [*steps, {"gaze": {"on": "user", "hold_ms": PLANNING_LOOK_BACK_MS}}]

# The steps a behavior plays from the start of the reply's audio
def _behavior_steps(scenario: Scenario, behavior: Behavior, about: str | None) -> list[dict[str, object]]:
    # Every reply starts the same way: the card comes down, and the avatar is idle once it stops talking
    start   = {"start_on": "reply_audio", "state": "idle"}
    at_user = {"on": "user", "hold_ms": PLANNING_LOOK_BACK_MS}

    # A quick look at the item it is talking about (or the card's lines), then back to the user
    if behavior == "glance_at_card":
        spot = item_spot(scenario, about) if (about is not None) else [0.5, (PLANNING_CARD_LINES_TOP + PLANNING_CARD_LINES_BOTTOM) / 2]
        return [
            {**start, "prop": {"raise": 0}, "gaze": {"on": "user"}, "ms": 400},
            {"gaze": {"on": "card", "at": spot, "hold_ms": PLANNING_GLANCE_MS}},
            {"gaze": at_user},
        ]

    # Raise the card and read its constraints, then lower it and look back at the user
    if behavior == "check_card":
        return [
            {**start, "prop": {"raise": PLANNING_CARD_READ_RAISE}, "gaze": {"on": "card", "at": PLANNING_CARD_CONSTRAINTS, "hold_ms": PLANNING_READ_MS}},
            {"prop": {"raise": 0}, "gaze": at_user},
        ]

    # A shared reaction as the card comes down, beside looking at the user
    return reaction_steps(behavior, {**start, "prop": {"raise": 0}}, at_user)


# ================================================================================
# The Plans With a Prop
# ================================================================================
# Every plan a planning chat's avatar plays with its prop, each built whole (the harness cuts them)
class PropPlans(Protocol):
    HELD    : str | None        # The prop it holds through the chat (None for one that is out only for a turn)
    RESTS   : dict[str, float]  # How far a held prop is raised between turns, at each level it is out at
    GLANCES : bool              # It glances at an item on its prop as the user names the item (`cues.ItemGlance`)

    # As the chat starts (`prop_use`: the prop is in use, or only shown or not there)
    def start(self, prop_use: bool) -> AvatarPlan: ...

    # While a reply is worked out
    def thinking(self, turn: int, prop_use: bool) -> AvatarPlan: ...

    # One reply's plan, from the start of its audio
    def reply(
        self,
        turn     : int,            # The harness's turn number (in the plan's id, and echoed in feedback)
        behavior : Behavior,       # The behavior the reply picked
        about    : str | None,     # The item it is about (None for none)
        settled  : Sequence[str],  # Items the exchange settled, in order (none while the prop is out of use)
        limit    : bool,           # The reply brought up one of the avatar's own constraints
        prop_use : bool,           # The prop is in use
    ) -> AvatarPlan: ...

    # An intro line's plan, by what the line does
    def intro(self, turn: int, move: IntroMove, prop_use: bool) -> AvatarPlan: ...

    # Choices settled after their reply went out, marked right away
    def writing(self, turn: int, settled: Sequence[str]) -> AvatarPlan: ...

    # After a cancelled reply: the prop at rest, and the eyes free
    def back(self, turn: int) -> AvatarPlan: ...


# The plans with the card every planning chat's avatar has unless its chat type gives it another prop
class CardPlans:
    HELD    = PLANNING_PROP
    RESTS   = PROP_RESTS_LOWERED
    GLANCES = True

    # Keep the scenario, for where each item's line is on the card
    def __init__(self, scenario: Scenario) -> None:
        self.scenario = scenario

    # Each plan as the functions above build it (a reply's own behavior says how it uses the card, and the
    # card is picked up and an intro line is said the same way whether or not the card is in use)
    def start   (self, prop_use: bool)                             -> AvatarPlan: return start_plan()
    def thinking(self, turn: int, prop_use: bool)                  -> AvatarPlan: return thinking_plan(turn, prop_use)
    def intro   (self, turn: int, move: IntroMove, prop_use: bool) -> AvatarPlan: return reply_plan(self.scenario, turn, PLANNING_INTRO_BEHAVIORS[move], None, ())
    def writing (self, turn: int, settled: Sequence[str])          -> AvatarPlan: return writing_plan(self.scenario, turn, settled)
    def back    (self, turn: int)                                  -> AvatarPlan: return listening_plan(turn)

    # One reply's plan (the card comes down as it starts, whether or not it was raised)
    def reply(
        self,
        turn     : int,            # The harness's turn number
        behavior : Behavior,       # The behavior the reply picked (it alone says when the card is read)
        about    : str | None,     # The item it is about (None for none)
        settled  : Sequence[str],  # Items the exchange settled, in order
        limit    : bool,           # The reply brought up a constraint (the card isn't read for that by itself)
        prop_use : bool,           # The card is in use (the plan is built the same either way)
    ) -> AvatarPlan:
        return reply_plan(self.scenario, turn, behavior, about, settled)
