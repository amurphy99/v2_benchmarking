"""
Structured LLM client for the planning calls.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.planning.planning_api`

Each method is one call a pipeline makes (`pipelines.py`), the question the
harness asks instead of a reply about words the reply check thinks were misheard
(`clarify`), or the call that decides which of a cut-off reply's changes the user
heard (`heard`). One client is shared by every planning chat of every chat type
(`get_planning_api`), and building it does not contact the endpoint. Each call
gets its chat type's words from the turn (`PlanningTurn.style`), and its
temperature and thinking switch are in `config.py`.

"""
from __future__ import annotations
from typing     import TYPE_CHECKING

# From this project
from ....services.llm.structured_api import StructuredAPI
from    .config                      import (
    PLANNING_TIMEOUT_SEC, PLANNING_MAX_RETRIES, PLANNING_RETRY_DELAY_SEC,
    PLANNING_TRACK_TEMP, PLANNING_REPLY_TEMP, PLANNING_COMBINED_TEMP, PLANNING_CLARIFY_TEMP, PLANNING_HEARD_TEMP,
    PLANNING_TRACK_THINKING, PLANNING_REPLY_THINKING, PLANNING_COMBINED_THINKING, PLANNING_CLARIFY_THINKING, PLANNING_HEARD_THINKING,
)
from    .prompts                     import HEARD_TASK, TRACK_EXCHANGE_TASK, TRACK_TASK, build_messages, clarify_task, combined_task, quick_reply_task, reply_task
from    .response_models             import ClarifyingQuestion, heard_model

if TYPE_CHECKING:
    from .pipelines       import PlanningTurn
    from .plan_state      import PlanningState
    from .prompts         import Directive
    from .response_models import Change, CombinedTurn, ExchangeUpdate, HeardChanges, PlanUpdate, QuickReply, SpokenTurn

# Process-wide client shared by every planning chat
_planning_api: PlanningAPI | None = None


# A planning call that failed every attempt
class PlanningAPIError(RuntimeError):
    pass


# ================================================================================
# Planning API
# ================================================================================
# The planning calls, each retried a set number of times before raising `PlanningAPIError`
class PlanningAPI(StructuredAPI):
    NAME  = "Planning"
    ERROR = PlanningAPIError

    # Build the client every planning call reuses
    def __init__(self) -> None:
        super().__init__(
            timeout_sec     = PLANNING_TIMEOUT_SEC,
            max_retries     = PLANNING_MAX_RETRIES,
            retry_delay_sec = PLANNING_RETRY_DELAY_SEC,
        )

    # Work out how the user's latest message changes the plan
    async def track(self, turn: PlanningTurn) -> PlanUpdate:
        return await self._request(
            label          = "track",
            response_model = turn.models.plan_update,
            messages       = build_messages(TRACK_TASK, turn.style, turn.scenario, turn.state, turn.history, None),
            temperature    = PLANNING_TRACK_TEMP,
            language       = turn.language,
            thinking       = PLANNING_TRACK_THINKING,
        )

    # Reply from a plan that already includes the user's latest message
    async def reply(self, turn: PlanningTurn, state: PlanningState, directive: Directive | None) -> SpokenTurn:
        return await self._request(
            label          = "reply",
            response_model = turn.models.spoken_turn,
            messages       = build_messages(reply_task(turn.style), turn.style, turn.scenario, state, turn.history, directive),
            temperature    = PLANNING_REPLY_TEMP,
            language       = turn.language,
            thinking       = PLANNING_REPLY_THINKING,
        )

    # Reply and work out both sides' changes in one call
    async def combined(self, turn: PlanningTurn, directive: Directive | None) -> CombinedTurn:
        return await self._request(
            label          = "combined",
            response_model = turn.models.combined_turn,
            messages       = build_messages(combined_task(turn.style), turn.style, turn.scenario, turn.state, turn.history, directive),
            temperature    = PLANNING_COMBINED_TEMP,
            language       = turn.language,
            thinking       = PLANNING_COMBINED_THINKING,
        )

    # Reply from the plan as it was before the user's latest message
    async def quick_reply(self, turn: PlanningTurn, directive: Directive | None) -> QuickReply:
        return await self._request(
            label          = "quick reply",
            response_model = turn.models.quick_reply,
            messages       = build_messages(quick_reply_task(turn.style), turn.style, turn.scenario, turn.state, turn.history, directive),
            temperature    = PLANNING_REPLY_TEMP,
            language       = turn.language,
            thinking       = PLANNING_REPLY_THINKING,
        )

    # Work out how the last exchange (the user's message, then the reply already said) changed the plan
    async def track_exchange(self, turn: PlanningTurn, reply: str) -> ExchangeUpdate:
        return await self._request(
            label          = "track exchange",
            response_model = turn.models.exchange_update,
            messages       = build_messages(TRACK_EXCHANGE_TASK, turn.style, turn.scenario, turn.state, [*turn.history, {"role": "assistant", "content": reply}], None),
            temperature    = PLANNING_TRACK_TEMP,
            language       = turn.language,
            thinking       = PLANNING_TRACK_THINKING,
        )

    # Ask about words the reply check thinks were misheard, saying back what the user seems to mean
    async def clarify(
        self,
        turn           : PlanningTurn,  # The turn the check flagged (its history ends with the user's message)
        misheard       : str,           # The words the check thinks were misheard
        check_question : str,           # The question the check would have asked
    ) -> ClarifyingQuestion:
        return await self._request(
            label          = "clarify",
            response_model = ClarifyingQuestion,
            messages       = build_messages(clarify_task(turn.style, misheard, check_question), turn.style, turn.scenario, turn.state, turn.history, None),
            temperature    = PLANNING_CLARIFY_TEMP,
            language       = turn.language,
            thinking       = PLANNING_CLARIFY_THINKING,
        )

    # Work out which of a cut-off reply's changes the user heard, by number
    async def heard(
        self,
        turn    : PlanningTurn,   # The turn the reply answered (its plan is the one from before the reply)
        heard   : str,            # The words of the reply the user heard
        unsaid  : str,            # The rest of it, which was never said
        changes : list[Change],   # The avatar's changes the reply made, in the order the response numbers them
    ) -> HeardChanges:
        numbered = "\n".join(f"{number}. {change.model_dump_json()}" for number, change in enumerate(changes, start=1))
        return await self._request(
            label          = "heard",
            response_model = heard_model(len(changes)),
            messages       = build_messages(HEARD_TASK.format(heard=heard, unsaid=unsaid, changes=numbered), turn.style, turn.scenario, turn.state, turn.history, None),
            temperature    = PLANNING_HEARD_TEMP,
            language       = turn.language,
            thinking       = PLANNING_HEARD_THINKING,
        )


# --------------------------------------------------------------------------------
# Return the shared client, building it on first use
# --------------------------------------------------------------------------------
def get_planning_api() -> PlanningAPI:
    global _planning_api
    if _planning_api is None: _planning_api = PlanningAPI()
    return _planning_api
