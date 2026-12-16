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
translation of each in `de/` and `el/`), its words (`prompts.py`), which are a
professional's and not a friend's, and its avatar's prop.

That prop depends on the avatar the client shows. One drawn with a laptop and
hologram screens (the Robot) works at one of them, as a member of staff at their
system (`behaviors.py`). `NEGOTIATION_PROP` names which: the laptop, which stays
beside the avatar like a front desk's computer, or the screens, kept as the
other choice. Any other avatar holds the card every planning chat type has. The
chat's prop setting works the same for each (`features/props/`).

"""
from __future__ import annotations
from pathlib    import Path
from typing     import TYPE_CHECKING

# From this project
from ..planning.harness   import PLANNING_LANGUAGES, PlanningHarness
from ..planning.scenarios import load_scenarios
from  .behaviors          import NEGOTIATION_PROP_AVATARS, NEGOTIATION_PROP_PLANS
from  .prompts            import NEGOTIATION_STYLE

if TYPE_CHECKING: from ..planning.behaviors import PropPlans

# Where this chat type's scenario files are (a translation's sits in its content language's folder)
NEGOTIATION_SCENARIOS_DIR = Path(__file__).parent / "scenarios"

# Scenarios a client can pick with `variant` (each one is `scenarios/<variant>.json`)
NEGOTIATION_VARIANTS = ("hotel_room", "flight_rebooking")

# The prop an avatar drawn with both works at: "laptop" or "hologram" (`NEGOTIATION_PROP_PLANS`)
NEGOTIATION_PROP = "laptop"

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

    # The plans with this chat type's own prop for an avatar drawn with it, and the card's for any other
    def _prop_plans(self) -> PropPlans:
        if self.avatar in NEGOTIATION_PROP_AVATARS: return NEGOTIATION_PROP_PLANS[NEGOTIATION_PROP]()
        return super()._prop_plans()
