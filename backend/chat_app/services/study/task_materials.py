"""
What every speech task variant holds, for the researcher's Study Materials page.
--------------------------------------------------------------------------------
`backend.chat_app.services.study.task_materials`

A protocol's chat step names a chat type and one of its variants: a map, a
scenario, or a topic. This gives the researcher pages what each variant holds,
as the chats loaded it when the backend started, in every content language its
chat type runs in:

    map_task               Both maps as a client draws them, and where the map comes from
    cooperative_planning   The participant's card as a chat first shows it, the avatar's own
                           brief and constraints, and the items the two agree on
    negotiation            The same as `cooperative_planning`, for its own scenarios
    speech_elicitation     The opening question, and the fresh angles the reply prompt offers

A Map Task map and a planning scenario also carry the lines the avatar opens
with (`harnesses/features/intro/`): what the task is, how it works, and the
task's own first line. A scenario adds its closing line. The two planning chat
types' scenarios have one shape (`harnesses/planning/`); each one's card and
lines carry its own words.

NOTE: This holds the avatar's map and its private constraints, which a
      participant must never see. Only staff and researchers get it
      (`api/study/views.py`).

"""
from __future__ import annotations
from functools  import partial
from typing     import Callable, TypeVar

# From this project
from ...websocket.harnesses.cooperative_planning.harness import CooperativePlanningHarness
from ...websocket.harnesses.features.intro.flow          import IntroScript
from ...websocket.harnesses.languages                    import CHAT_LANGUAGES, ChatLanguage
from ...websocket.harnesses.map_task.harness             import MAP_TASK_MAPS, MAP_TASK_VARIANTS
from ...websocket.harnesses.map_task.maps                import TaskMap, follower_view, giver_view
from ...websocket.harnesses.map_task.prompts             import MAP_TASK_INTRO
from ...websocket.harnesses.negotiation.harness          import NegotiationHarness
from ...websocket.harnesses.planning.plan_state          import card_frame, initial_state
from ...websocket.harnesses.planning.prompts             import PlanningStyle, intro_script
from ...websocket.harnesses.planning.scenarios           import Scenario
from ...websocket.harnesses.speech_elicitation.topics    import ELICITATION_TOPICS, ELICITATION_VARIANTS, Topic

# What one variant is loaded as: a map, a scenario, or a topic
Loaded = TypeVar("Loaded")

# The planning chat types, in the order the researcher pages list them
STUDY_PLANNING_CHAT_TYPES = (CooperativePlanningHarness, NegotiationHarness)


# ================================================================================
# Task Materials
# ================================================================================
# Every task chat type's variants as the researcher pages get them, in each language they have
def task_materials_view() -> dict[str, object]:
    planning = [_task_view(harness.NAME, harness.VARIANTS, harness.SCENARIOS, partial(_planning_materials, harness.STYLE)) for harness in STUDY_PLANNING_CHAT_TYPES]
    return {"tasks": [
        _task_view("map_task",           MAP_TASK_VARIANTS,    MAP_TASK_MAPS,      _map_materials        ),
        *planning,
        _task_view("speech_elicitation", ELICITATION_VARIANTS, ELICITATION_TOPICS, _elicitation_materials),
    ]}

# One chat type's variants, in the order clients pick them, each in every language it was loaded in
def _task_view(
    chat_type : str,                                          # The chat type (`harnesses/registry.py`)
    variants  : tuple[str, ...],                              # Its variants, the default first
    loaded    : dict[str, dict[str, Loaded]],                 # Each variant as loaded, by content language and then by variant
    materials : Callable[[Loaded, str], dict[str, object]],   # What one loaded variant holds, in one content language
) -> dict[str, object]:
    return {"chat_type": chat_type, "variants": [
        {"id": variant, "translations": {content: materials(by_variant[variant], content) for content, by_variant in loaded.items()}}
        for variant in variants
    ]}


# --------------------------------------------------------------------------------
# One Variant
# --------------------------------------------------------------------------------
# A Map Task map: where it comes from, both maps, and the avatar's opening lines
def _map_materials(task_map: TaskMap, content: str) -> dict[str, object]:
    return {
        "description" : task_map.description,
        "giver"       : giver_view(task_map),
        "follower"    : follower_view(task_map),
        "lines"       : _opening_lines(MAP_TASK_INTRO[content]),
    }

# A planning scenario: the card a chat starts with, the avatar's side, the items, and its lines
def _planning_materials(
    style    : PlanningStyle,  # Its chat type's own words (the card's labels, and how the task works)
    scenario : Scenario,       # The scenario, in one content language
    content  : str,            # That content language
) -> dict[str, object]:
    return {
        "description" : scenario.description,
        "card"        : card_frame(style, scenario, initial_state(scenario), _language_of(content))["data"],
        "avatar"      : {"brief": scenario.avatar.brief, "constraints": [constraint.text for constraint in scenario.avatar.constraints]},
        "items"       : [{"id": item.id, "label": item.label, "also_called": list(item.also_called)} for item in scenario.items],
        "lines"       : {**_opening_lines(intro_script(style, scenario, content)), "closing": scenario.closing_line},
    }

# A speech elicitation topic: its opening question and its fresh angles (the same in every language)
def _elicitation_materials(topic: Topic, content: str) -> dict[str, object]:
    return {"opening": topic.opening, "angles": list(topic.angles)}

# The lines the avatar opens a task with: what it is, how it works, and its own first line
def _opening_lines(script: IntroScript) -> dict[str, str]:
    return {"about": script.about, "rules": script.rules, "start": script.start}

# The first chat language written in one content language (the card is marked with its tag)
def _language_of(content: str) -> ChatLanguage:
    return next(language for language in CHAT_LANGUAGES.values() if language.content == content)
