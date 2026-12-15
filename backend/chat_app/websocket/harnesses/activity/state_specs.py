"""Runtime views of validated database specifications; no activity-specific goals."""
from dataclasses import dataclass
from chat_app.services.activity_services.schema import START_SCENARIO, CLOSE_SESSION_STATE, GoalActor


@dataclass(frozen=True)
class GoalSpec:
    """Define one required or optional goal assessed against quoted evidence.

    Attributes:
        id (str): Stable key used by planner claims and the progress ledger.
        description (str): Natural-language criterion presented to both agents.
        actor (Literal["user", "assistant"]): Speaker whose message must support it.
        required (bool): Whether this goal blocks normal progression.
    """

    id: str
    description: str
    actor: GoalActor
    required: bool = True


@dataclass(frozen=True)
class StateSpec:
    """Define goals and saved-assistant-reply limits for one published state.

    Attributes:
        goals (tuple[GoalSpec, ...]): Required and optional evidence goals.
        min_turns (int): Minimum replies for a goal-based exit; defaults to 1.
        max_turns (int): Reply count forcing an exit with unmet goals skipped;
            defaults to 5. Generation attempts do not themselves count as saved.
    """

    goals: tuple[GoalSpec, ...]
    min_turns: int = 1
    max_turns: int = 5


def state_spec(data: dict) -> StateSpec:
    """Convert one validated, published database contract into the runtime view."""
    from chat_app.services.activity_services.schema import StateDefinition, normalize_saved_definition

    normalized, _ = normalize_saved_definition(data, {})
    definition = StateDefinition.model_validate(normalized)
    return StateSpec(tuple(GoalSpec(**goal.model_dump()) for goal in definition.goals),
                     definition.min_turns, definition.max_turns)
