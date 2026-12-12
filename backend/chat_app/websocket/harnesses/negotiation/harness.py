"""
Negotiation: the user settles a problem with the avatar, who plays staff.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.negotiation.harness`

The user is a customer with a problem (a hotel guest with complaints about their
room, a traveler whose flight was cancelled), and the avatar is the member of
staff who holds the options and the limits. The two agree on one choice for each
item while each has private constraints the other learns only by being told.

How a planning chat runs is shared with every planning chat type
(`harnesses/planning/harness.py`): the intro, each turn's pipeline, the reply
gate, the read-back, speech over a reply, and the participant's card. This chat
type gives it only what is its own: its name, its scenarios (`scenarios/`, with a
translation of each in `de/` and `el/`), and its words (`prompts.py`), which are
a professional's and not a friend's.

"""
from __future__ import annotations
from pathlib    import Path

# From this project
from ..planning.harness   import PLANNING_LANGUAGES, PlanningHarness
from ..planning.scenarios import load_scenarios
from  .prompts            import NEGOTIATION_STYLE

# Where this chat type's scenario files are (a translation's sits in its content language's folder)
NEGOTIATION_SCENARIOS_DIR = Path(__file__).parent / "scenarios"

# Scenarios a client can pick with `variant` (each one is `scenarios/<variant>.json`)
NEGOTIATION_VARIANTS = ("hotel_room", "flight_rebooking")

# Every scenario in every content language, loaded and checked when the backend starts
NEGOTIATION_SCENARIOS = load_scenarios(NEGOTIATION_SCENARIOS_DIR, NEGOTIATION_VARIANTS, PLANNING_LANGUAGES)


# ================================================================================
# Negotiation Harness
# ================================================================================
# Settle a customer's problem with the user, one item at a time, in this chat type's scenarios and words
class NegotiationHarness(PlanningHarness):
    NAME      = "negotiation"
    VARIANTS  = NEGOTIATION_VARIANTS
    SCENARIOS = NEGOTIATION_SCENARIOS
    STYLE     = NEGOTIATION_STYLE
