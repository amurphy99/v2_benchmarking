"""
What every planning chat type runs: two sides working out a plan, item by item.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.planning.harness`

A planning chat type (`cooperative_planning`, `negotiation`) names its variants,
loads its scenarios, and gives its own words (`PlanningStyle`, `prompts.py`).
Everything else it does is here, the same for each of them.

The two sides agree on one choice for each item of a scenario (a starter, a main
course, and a dessert for a dinner party), and each has private constraints the
other learns only by being told. A scenario also gives each side its brief: who
it is and the situation (two friends planning, or a hotel guest and the
receptionist). The chat opens with the shared intro (`features/intro/`): what
the task is in the scenario's own words, and how the task works for anyone new
to it, then the scenario's first line; without the intro, the avatar opens with
the scenario's opening line. An answer to the intro that already offers an idea
goes straight to the planning. Each turn is answered by the pipeline
`config.PLANNING_PIPELINE` names (`pipelines.py`). The changes it proposes are
applied in code (`plan_state.py`): a yes to the other side's idea puts it on the
card at once, and the new plan takes effect only once the reply is saved, so a
reply cut off by newer speech never writes on the card. The reply that agrees
the last open item reads the whole plan back with the chat type's recap question
(`prompts.recap_line`), and the user's yes to it ends the chat with the
scenario's closing line.

Every reply to finished speech goes through the reply gate
(`features/reply_gate/`), which holds it while the user seems mid-thought, or
asks about a likely misheard word instead, in the conditions those checks run
in. A planning call of its own writes that question (`planning_api.clarify`):
it says back what the user seems to mean, with the flagged words read as the
avatar guesses, so their yes or no settles what they meant, not just the word.
If that call fails, the check's own question goes out instead.

What the user says over a reply is weighed by the shared overlap feature
(`features/overlap/`): the avatar lets its reply play, pauses it, or gives up
the turn. A reply cut off partway had already changed the plan, so the plan is
worked out again from what the user heard of it: their own changes and the
avatar's yeses stand, and one more planning call (`planning_api.heard`) decides
which of the avatar's ideas, turn-downs, and constraints they had heard. A
read-back that was cut off is said again. If that call fails, the plan stays as
it was saved.

The avatar has a card of its own, at the level the chat's prop setting names
(`features/props/`). In use (where a chat with cues starts), it holds the card,
reads it over while it works out each reply, looks at it as the reply's behavior
has it, writes each settled choice in, and glances at an item the user names.
Shown (where a chat without cues starts), it only holds the card, lowered and
unread. With none, it has no card at all. With the `cues` condition every reply
also carries the reaction it picked (`behaviors.py`), and the cues run
(`cues.py`), including signs of listening at the user's pauses. Each plan goes
out with the parts its chat shows (`avatar.prop_plan`). Without cues and with the
card out of use, the reply calls still pick a behavior (it's logged), but each
plan goes out cut down to the conversation state it sets, so the avatar shows
nothing of it. A planning chat type can give its avatar another prop in the
card's place, with a set of plans of its own (`_prop_plans`): the Negotiation
avatar's laptop and its hologram screens are two (`negotiation/behaviors.py`).

The avatar's conversation state follows the turn in both conditions (the shared
`TurnState` cue, and each plan in `behaviors.py`). With the state lights on
(`features/state_lights/`), an avatar drawn with lights shows a light for it.

The participant's card goes out as a `task_card` frame when the chat starts and
whenever the plan on it changes. Once the chat ends, their client is shown the
avatar's brief and constraints, marking the ones it mentioned (`reveal_view`).

The chat runs in English, German, or Greek (`harnesses/languages.py`): each
scenario has a translation (`scenarios.py`), so the card, the avatar's own
materials, and every fixed line are in the chat's language, and every planning
call is told it. Choices go on the card as the calls write them, in that
language.

The card, the reveal, the history, and the background work a chat starts all
carry the chat type's own name, so two planning chat types never look alike to
a client or in the logs.

"""
from __future__  import annotations
from dataclasses import dataclass, replace
from functools   import partial
from typing      import Awaitable, Callable, TYPE_CHECKING

import asyncio, logging, time
logger = logging.getLogger(__name__)

from channels.db import database_sync_to_async as db_s2a

# From this project
from ....services.db_services         import ChatService
from ....services.llm.chat_utilities  import prepare_LLM_messages
from ....services.logging_utils       import RESET, BOLD, UNBOLD, LLM_MAIN
from  ...services.bg_helpers          import fire_and_log
from   ..avatar                       import prop_plan, send_avatar_plan, send_avatar_setup
from   ..base                         import ChatHarness, ResponseOutcome, TurnAttempt
from   ..cues                         import BackToListening, TurnState
from   ..features.intro.flow          import Intro, intro_after_cut_off, intro_record
from   ..features.overlap.cue         import Overlap
from   ..features.props.setting       import PROP_LEVELS_WITH_PROP, PropSetting
from   ..features.reply_gate.gate     import MisheardCheck, ReplyGate, TurnEndCheck
from   ..features.state_lights.lights import StateLights
from    .behaviors                    import PLANNING_INTRO_BEHAVIORS, CardPlans, setup_for
from    .config                       import PLANNING_HOLD_SEC, PLANNING_PIPELINE
from    .cues                         import ItemGlance, PlanningBackchannels, QuietNudge
from    .pipelines                    import PIPELINES, PlanningTurn
from    .plan_state                   import ChangeResult, PlanningState, apply_changes, initial_state, planning_history, planning_reveal, send_task_card
from    .planning_api                 import PlanningAPIError, get_planning_api
from    .prompts                      import behavior_names, intro_script, misheard_notes, recap_line
from    .response_models              import models_for_scenario

if TYPE_CHECKING:
    from ...consumers.consumers                 import ChatConsumer
    from  ..avatar                              import AvatarPlan
    from  ..base                                import CutOffReply, RevealView, SpeechRoute
    from  ..features.intro.flow                 import IntroMove, IntroState
    from  ..features.reply_gate.response_models import Clarify
    from  ..languages                           import ChatLanguage
    from   .behaviors                           import PropPlans
    from   .pipelines                           import PlanningReply, ProposedChanges
    from   .prompts                             import PlanningStyle
    from   .response_models                     import Behavior, ClarifyingQuestion, HeardChanges
    from   .scenarios                           import Scenario

# Languages a planning chat can run in (every scenario of every planning chat type has a translation for each)
PLANNING_LANGUAGES = ("en-US", "en-GB", "de-DE", "el-GR")

# The avatar's changes that count only once the user heard them (its yeses are on the card already)
PLANNING_SPOKEN_OPS = frozenset({"suggest", "reject", "reveal"})

# Work to start once a reply is saved
FollowUp = Callable[[], Awaitable[None]]


# One planning reply, with what the turn decided beyond the base outcome (for the logs and the notebook view)
@dataclass(frozen=True, slots=True)
class PlanningOutcome(ResponseOutcome):
    behavior  : Behavior | None          = None  # The behavior the reply picked (its plan goes out whole only with cues)
    results   : tuple[ChangeResult, ...] = ()    # Every change the exchange proposed, applied or refused
    follow_up : FollowUp | None          = None  # Tracking to start once the reply is saved (reply_then_track)


# ================================================================================
# Planning Harness
# ================================================================================
# Work out a plan with the user, one item at a time, and keep the participant's card up to date
class PlanningHarness(ChatHarness):
    """
    A planning chat type subclasses this with its `NAME` and `VARIANTS`, and the two
    things below. It is not a chat type itself, so the registry never lists it.
    """
    CONDITIONS  = ("cues", "no_cues")
    FEATURES    = (PlanningBackchannels.NAME, TurnEndCheck.NAME, MisheardCheck.NAME, Overlap.NAME, StateLights.NAME)
    PROP_LEVELS = PROP_LEVELS_WITH_PROP
    LANGUAGES   = PLANNING_LANGUAGES

    # What each planning chat type supplies
    STYLE     : PlanningStyle                   # Its own words: its instructions, fixed lines, and card labels
    SCENARIOS : dict[str, dict[str, Scenario]]  # Every one of its variants, by content language and then by variant

    # The avatar opens the chat itself, so the context starts empty
    CONTEXT_OPENER = None

    # The plan so far (each saved reply that changes it replaces this)
    state : PlanningState

    # --------------------------------------------------------------------------------
    # Load the scenario, its responses, intro, cues, reply gate, and their switches
    # --------------------------------------------------------------------------------
    def __init__(
        self,
        consumer : ChatConsumer,  # Connection this harness serves
        *,

        condition : str,           # Cue set it runs
        variant   : str,           # The scenario it plans
        language  : ChatLanguage,  # Language the whole chat runs in
        avatar    : str = "",      # The avatar the client shows ("" when it didn't say)
    ) -> None:
        super().__init__(consumer, condition=condition, variant=variant, language=language, avatar=avatar)
        self.scenario     = self.SCENARIOS[language.content][variant]
        self.models       = models_for_scenario(self.scenario.item_ids, self.scenario.avatar_constraint_ids, behavior_names(self.STYLE))
        self.intro        = Intro(self, intro_script(self.STYLE, self.scenario, language.content))
        self.state        = replace(initial_state(self.scenario), intro=self.intro.initial_state())
        self.with_cues    = (condition == "cues")
        self.state_lights = StateLights(self, self.send_setup)
        self.backchannels = PlanningBackchannels(self, self.state_lights)
        self.overlap      = Overlap(self)
        self.plans        = self._prop_plans()
        self.props        = PropSetting(self, held=self.plans.HELD, rests=self.plans.RESTS)
        self._tracking    : asyncio.Task[None] | None = None       # Work on the last saved exchange the next turn waits for (reply_then_track, or a cut-off reply)

        # The cues every chat has (a cancelled reply's plan goes out as the chat shows it), the glance at a
        # named item for a prop that has a place for each, and the nudge with cues
        self.cues = [TurnState(self), self.backchannels, self.overlap, BackToListening(self, self.plans.back, self.shown)]
        if self.plans.GLANCES: self.cues += [ItemGlance(self)]
        if self.with_cues:     self.cues += [QuietNudge(self)]

        # Every reply to finished speech is checked first (each check runs in its switch's conditions;
        # the misheard one reads the ideas on the table as it runs)
        self.reply_gate = ReplyGate(
            self,
            checks       = (TurnEndCheck(self, self.STYLE.turn_end_notes), MisheardCheck(self, lambda: misheard_notes(self.STYLE, self.scenario, self.state))),
            backchannels = self.backchannels,
            hold_sec     = PLANNING_HOLD_SEC,
        )

        # The shared features a command can switch partway through the chat, by name
        self.features = {feature.NAME: feature for feature in (self.backchannels, *self.reply_gate.checks, self.overlap, self.state_lights)}

    # The plans the avatar plays with its prop: the card's, unless the chat type gives its avatar another
    def _prop_plans(self) -> PropPlans:
        return CardPlans(self.scenario)

    # Connection ready: set the avatar up and start it idle, show the participant's card, open the chat
    # (it starts with the prop it holds through the chat, unless the chat's prop is set to none)
    async def start(self) -> None:
        await self.send_setup()
        await send_avatar_plan(self.consumer, self.shown(self.plans.start(self.props.used)))
        self.props.live = True
        await send_task_card(self.consumer, self.STYLE, self.scenario, self.state, self.language)
        self.request_turn()

    # The avatar's setup: its condition's settings, the signs' sound (even while they are off), and each state's
    # light while those are on (sent again when the state lights are switched partway through the chat)
    async def send_setup(self) -> None:
        await send_avatar_setup(self.consumer, setup_for(self.with_cues, await self.backchannels.sounds(), self.state_lights.table()))
        self.state_lights.live = True

    # --------------------------------------------------------------------------------
    # Answer one turn through the reply gate and the pipeline, and propose the plan its changes leave
    # --------------------------------------------------------------------------------
    async def generate(self, attempt: TurnAttempt) -> ResponseOutcome:
        # Wait for work on the last exchange (tracking, or a cut-off's re-read), so this turn sees its plan
        if (self._tracking is not None) and (not self._tracking.done()): await asyncio.wait({self._tracking})

        # The intro answers until the user is ready (an answer offering an idea goes on to the planning)
        intro = self.state.intro
        if (intro is not None) and intro.running:
            turn = await self.intro.take_turn(attempt, intro)
            if turn.message is not None: return self._outcome(turn.message, PLANNING_INTRO_BEHAVIORS[turn.move], None, replace(self.state, intro=turn.state), (), intro=turn.move)
            intro = turn.state

        # The opening line (without the intro), and the closing line once later tracking approved the plan
        if not attempt.context:            return self._outcome(self.scenario.opening_line, "smile", None, self.state, ())
        if self.state.stage == "approved": return self._outcome(self.scenario.closing_line, "delighted", None, self.state, ())

        # A turn of the avatar's own with every item agreed (a nudge, or after tracking) reads the plan back
        if (not attempt.user_text) and self.state.all_agreed: return self._read_back()

        # The reply waits while the user seems mid-thought, or gives way to a question about a misheard word
        return await self.reply_gate.run(attempt, partial(self._reply, intro=intro), partial(self._clarify, attempt))

    # Answer through the pipeline and propose the plan it leaves (the intro over, if it handed on)
    async def _reply(self, attempt: TurnAttempt, intro: IntroState | None) -> PlanningOutcome:
        # The avatar thinks while it works out the reply, at its prop while the prop is in use
        # (published from here, not from a cue, so it always goes out before the reply's own plan)
        await attempt.publish_plan(self.shown(self.plans.thinking(self.turn_number, self.props.used)))

        # Answer the turn (a failed call says the scripted line, whose plan still lowers the card)
        started  = time.monotonic()
        turn     = PlanningTurn(self.STYLE, self.scenario, self.models, self.state, prepare_LLM_messages(attempt.context), nudge=not attempt.user_text, language=self.language)
        pipeline = PIPELINES[PLANNING_PIPELINE]
        try: reply = await pipeline(get_planning_api(), turn)
        except PlanningAPIError:
            logger.exception(f"{LLM_MAIN}[Planning] The {PLANNING_PIPELINE} pipeline failed; asking the user to say it again.{RESET}")
            return self._outcome(self.STYLE.say_again[self.language.content], "sorry", None, replace(self.state, intro=intro), ())

        # Apply the changes; a plan they complete is read back after the reply, and the final check starts
        state, results = apply_changes(replace(self.state, intro=intro), reply.changes)
        message        = reply.message
        if (state.stage == "planning") and state.all_agreed:
            message = f"{message} {recap_line(self.STYLE, self.scenario, state, self.language.content)}"
            state   = replace(state, stage="final_check")
        _log_turn(reply, results, state, time.monotonic() - started)

        # An approved plan ends the chat with the scenario's closing line
        if state.stage == "approved": return self._outcome(self.scenario.closing_line, "delighted", None, state, results)
        follow_up = None if (reply.follow_up is None) else (lambda: self._track_after_reply(reply.follow_up))
        return self._outcome(message, reply.behavior, reply.about, state, results, follow_up)

    # The whole plan read back on a turn of the avatar's own (it waits for the user's yes, or a change)
    def _read_back(self) -> PlanningOutcome:
        return self._outcome(recap_line(self.STYLE, self.scenario, self.state, self.language.content), "glance_at_card", None, replace(self.state, stage="final_check"), ())

    # Ask about words the reply check thinks were misheard, saying back what the user seems to mean
    # (head tilted; the plan stays as it was, and a failed call asks the check's own question)
    async def _clarify(self, attempt: TurnAttempt, verdict: Clarify) -> PlanningOutcome:
        started = time.monotonic()
        turn    = PlanningTurn(self.STYLE, self.scenario, self.models, self.state, prepare_LLM_messages(attempt.context), nudge=False, language=self.language)
        try: question = await get_planning_api().clarify(turn, verdict.misheard, verdict.message)
        except PlanningAPIError:
            logger.exception(f"{LLM_MAIN}[Planning] The clarifying question failed; asking the reply check's own question.{RESET}")
            return self._outcome(verdict.message, "curious", None, self.state, ())

        _log_clarify(question, time.monotonic() - started)
        return self._outcome(question.message, "curious", None, self.state, ())

    # A reply's outcome: the plan it proposes, its avatar plan as this chat shows it, and the chat's end
    def _outcome(
        self,
        message   : str,                       # What the avatar says
        behavior  : Behavior,                  # How it acts while saying it
        about     : str | None,                # The item the behavior is about
        state     : PlanningState,             # The plan once the reply is saved
        results   : tuple[ChangeResult, ...],  # Every change the exchange proposed
        follow_up : FollowUp | None = None,    # Tracking to start once the reply is saved
        intro     : IntroMove | None = None,   # What the line does, for a line of the intro (its plan is the intro's own)
    ) -> PlanningOutcome:
        # A settled choice is marked on the prop only while the prop is in use, and a prop can show that the
        # reply brought up one of the avatar's own constraints
        used    = self.props.used
        settled = _settled(self.state, state) if used else []
        limit   = any((result.by == "avatar") and (result.change.op == "reveal") and (not result.refused) for result in results)
        built   = self.plans.reply(self.turn_number, behavior, about, settled, limit, used) if (intro is None) else self.plans.intro(self.turn_number, intro, used)
        plan    = self.shown(built)
        return PlanningOutcome(
            message       = message,
            task_snapshot = self.history_view(state),
            state         = state,
            close_after   = (state.stage == "approved"),
            avatar_plan   = plan,
            behavior      = behavior,
            results       = results,
            follow_up     = follow_up,
        )

    # A plan as this chat shows it: the cues' part with cues, and what the prop's level leaves of the prop
    def shown(self, plan: AvatarPlan) -> AvatarPlan:
        return prop_plan(plan, self.with_cues, self.props.level)

    # Freeze the scenario, private constraints, proposed or committed decisions, and the intro's record
    def history_view(self, state: PlanningState | None = None) -> dict[str, object]:
        saved = self.state if (state is None) else state
        return {**planning_history(self.STYLE, self.scenario, saved), "intro": intro_record(saved.intro)}

    # What the participant is shown once the chat ends: the avatar's brief and constraints, marking the ones it mentioned
    def reveal_view(self) -> RevealView:
        return planning_reveal(self.STYLE, self.scenario, self.state)

    # --------------------------------------------------------------------------------
    # Once a reply is saved: show the card it changed, and start any tracking it left
    # --------------------------------------------------------------------------------
    def on_reply_saved(self, outcome: ResponseOutcome) -> None:
        # The card shows the plan, so the intro's progress alone doesn't send it again
        before = self.state
        super().on_reply_saved(outcome)
        if replace(self.state, intro=None) != replace(before, intro=None): fire_and_log(send_task_card(self.consumer, self.STYLE, self.scenario, self.state, self.language), name=f"{self.NAME}::card")
        if isinstance(outcome, PlanningOutcome) and (outcome.follow_up is not None): self._tracking = fire_and_log(outcome.follow_up(), name=f"{self.NAME}::tracking")

    # Apply the saved exchange's changes once worked out (reply_then_track), then read back or close
    async def _track_after_reply(self, follow_up: Callable[[], Awaitable[ProposedChanges]]) -> None:
        started        = time.monotonic()
        state, results = apply_changes(self.state, await follow_up())
        _log_tracking(results, state, time.monotonic() - started)
        if state == self.state: return

        # The exchange has been heard already, so its changes apply at once
        settled    = _settled(self.state, state)
        await db_s2a(ChatService.save_task_snapshot)(self.consumer.session_id, self.history_view(state))
        self.state = state
        await send_task_card(self.consumer, self.STYLE, self.scenario, state, self.language)
        if self.props.used and settled: await send_avatar_plan(self.consumer, self.shown(self.plans.writing(self.turn_number, settled)))

        # A turn of the avatar's own: the closing line once approved, or the read-back once finished
        if (state.stage == "approved") or ((state.stage == "planning") and state.all_agreed): self.request_turn()

    # --------------------------------------------------------------------------------
    # Speech Over a Reply
    # --------------------------------------------------------------------------------
    # The overlap feature answers the pipeline's questions about speech over a reply
    def weighs_speech(self)            -> bool:        return self.overlap.weighing
    def route_speech (self, text: str) -> SpeechRoute: return self.overlap.route()

    # A reply cut off partway: work the plan out again from what the user heard (the next turn waits)
    def on_reply_cut_off(self, cut: CutOffReply) -> None:
        super().on_reply_cut_off(cut)
        outcome = cut.outcome
        if self.can_undo(cut) and (outcome.follow_up is None):
            self._tracking = fire_and_log(self._keep_what_was_heard(cut, outcome, self.state_before), name=f"{self.NAME}::cut_off")

    # The plan from before a cut-off reply, with only the changes that still stand
    async def _keep_what_was_heard(
        self,
        cut     : CutOffReply,      # How much of the reply the user heard
        outcome : PlanningOutcome,  # The reply, with every change its exchange made
        before  : PlanningState,    # The plan the reply replaced
    ) -> None:
        """
        The plan this leaves is never in its final check, so a read-back that was cut off
        is said again. If the planning call fails, the plan stays as it was saved.
        """
        applied = [result for result in outcome.results if not result.refused]
        spoken  = [result for result in applied if (result.by == "avatar") and (result.change.op in PLANNING_SPOKEN_OPS)]

        # 1) Which of the avatar's spoken changes the user heard (none when they heard no words at all)
        heard : set[int] = set()
        if cut.heard and spoken:
            started = time.monotonic()
            turn    = PlanningTurn(self.STYLE, self.scenario, self.models, before, prepare_LLM_messages(cut.attempt.context), nudge=not cut.attempt.user_text, language=self.language)
            try: reading = await get_planning_api().heard(turn, cut.heard, cut.unsaid, [result.change for result in spoken])
            except PlanningAPIError:
                logger.exception(f"{LLM_MAIN}[Planning] Working out what the user heard of a cut-off reply failed; the plan stays as it was saved.{RESET}")
                return
            heard = set(reading.heard)
            _log_heard(reading, len(spoken), time.monotonic() - started)

        # 2) The plan as it was, with each change that still stands (an unheard opening is said again)
        unheard  = {id(result) for number, result in enumerate(spoken, start=1) if number not in heard}
        kept     = [(result.by, result.change) for result in applied if id(result) not in unheard]
        state, _ = apply_changes(replace(before, intro=intro_after_cut_off(before.intro, self.state.intro, cut.heard)), kept)
        if state == self.state: return

        # 3) Save it, and show the card again when what is on it changed
        card_changed = replace(state, intro=None) != replace(self.state, intro=None)
        await db_s2a(ChatService.save_task_snapshot)(self.consumer.session_id, self.history_view(state))
        self.state = state
        if card_changed: await send_task_card(self.consumer, self.STYLE, self.scenario, state, self.language)


# The items whose choice went on the card between two plans, in order
def _settled(before: PlanningState, after: PlanningState) -> list[str]:
    return [item_id for item_id, item in after.items.items() if (item.agreed is not None) and (item.agreed != before.items[item_id].agreed)]


# --------------------------------------------------------------------------------
# Log a Turn
# --------------------------------------------------------------------------------
# Log the pipeline and its time, the reply's basis and behavior, each change, and the card
def _log_turn(reply: PlanningReply, results: tuple[ChangeResult, ...], state: PlanningState, elapsed_sec: float) -> None:
    logger.info(
        f"{LLM_MAIN}[Planning] Turn answered by {BOLD}{PLANNING_PIPELINE}{UNBOLD} in ({BOLD}{elapsed_sec:.2f}s{UNBOLD}):{RESET}\n"
        f"    {LLM_MAIN}{BOLD}Basis:    {UNBOLD}{reply.basis}{RESET}\n"
        f"    {LLM_MAIN}{BOLD}Behavior: {UNBOLD}{reply.behavior} (about: {reply.about}){RESET}\n"
        f"{_changes_lines(results)}"
        f"    {LLM_MAIN}{BOLD}Card:     {UNBOLD}{_card_line(state)}{RESET}"
    )

# Log what the avatar took the user to mean when it asked about misheard words, and the call's time
def _log_clarify(question: ClarifyingQuestion, elapsed_sec: float) -> None:
    logger.info(
        f"{LLM_MAIN}[Planning] Clarifying question written in ({BOLD}{elapsed_sec:.2f}s{UNBOLD}):{RESET}\n"
        f"    {LLM_MAIN}{BOLD}Understood: {UNBOLD}{question.understood}{RESET}"
    )

# Log which of a cut-off reply's spoken changes the user heard, and the call's time
def _log_heard(reading: HeardChanges, count: int, elapsed_sec: float) -> None:
    logger.info(
        f"{LLM_MAIN}[Planning] A cut-off reply's changes read again in ({BOLD}{elapsed_sec:.2f}s{UNBOLD}): the user heard {BOLD}{sorted(set(reading.heard))}{UNBOLD} of {BOLD}{count}{UNBOLD}{RESET}\n"
        f"    {LLM_MAIN}{BOLD}Basis: {UNBOLD}{reading.basis}{RESET}"
    )

# Log the changes worked out after a reply went out (reply_then_track)
def _log_tracking(results: tuple[ChangeResult, ...], state: PlanningState, elapsed_sec: float) -> None:
    logger.info(
        f"{LLM_MAIN}[Planning] Exchange tracked after its reply in ({BOLD}{elapsed_sec:.2f}s{UNBOLD}):{RESET}\n"
        f"{_changes_lines(results)}"
        f"    {LLM_MAIN}{BOLD}Card:     {UNBOLD}{_card_line(state)}{RESET}"
    )

# One log line per proposed change, with why a refused one was refused
def _changes_lines(results: tuple[ChangeResult, ...]) -> str:
    lines = [f"    {LLM_MAIN}{BOLD}Change:   {UNBOLD}{result.by} {result.change.model_dump_json()}{f' (refused: {result.refused})' if result.refused else ''}{RESET}\n" for result in results]
    return "".join(lines) or f"    {LLM_MAIN}{BOLD}Change:   {UNBOLD}none{RESET}\n"

# The card as one line ("starter: breadsticks, main: -, dessert: -; planning")
def _card_line(state: PlanningState) -> str:
    return ", ".join(f"{item_id}: {item.agreed or '-'}" for item_id, item in state.items.items()) + f"; {state.stage}"
