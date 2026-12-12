"""
Cooperative planning: the user and the avatar plan something together.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.cooperative_planning.harness`

Two friends work out a plan (a dinner party, a day trip, an apartment to share),
agreeing on one choice for each item while each has private constraints the
other learns only by being told.

How a planning chat runs is shared with every planning chat type
(`harnesses/planning/harness.py`): the intro, each turn's pipeline, the reply
gate, the read-back, speech over a reply, and the participant's card. This chat
type gives it only what is its own: its name, its scenarios (`scenarios/`, with a
translation of each in `de/` and `el/`), and its words (`prompts.py`), which are
a friend's. `negotiation` is the same task between a customer and staff.

"""
from __future__ import annotations
from pathlib    import Path

# From this project
from ..planning.harness   import PLANNING_LANGUAGES, PlanningHarness
from ..planning.scenarios import load_scenarios
from  .prompts            import COOPERATIVE_STYLE

# Where this chat type's scenario files are (a translation's sits in its content language's folder)
COOPERATIVE_SCENARIOS_DIR = Path(__file__).parent / "scenarios"

# Scenarios a client can pick with `variant` (each one is `scenarios/<variant>.json`)
COOPERATIVE_VARIANTS = ("dinner_party", "day_trip", "birthday_party", "movie_night", "weekend_activity", "club_event", "house_party", "apartment_hunt", "camping_trip")

# Every scenario in every content language, loaded and checked when the backend starts
COOPERATIVE_SCENARIOS = load_scenarios(COOPERATIVE_SCENARIOS_DIR, COOPERATIVE_VARIANTS, PLANNING_LANGUAGES)


# ================================================================================
# Cooperative Planning Harness
# ================================================================================
# Plan an event with the user, one item at a time, in this chat type's scenarios and words
class CooperativePlanningHarness(PlanningHarness):
    NAME      = "cooperative_planning"
    VARIANTS  = COOPERATIVE_VARIANTS
    SCENARIOS = COOPERATIVE_SCENARIOS
    STYLE     = COOPERATIVE_STYLE
