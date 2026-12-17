"""
The speech elicitation chat type: one light question, then keep them talking.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.speech_elicitation.harness`

The avatar opens with the topic's question (`topics.py`), and every reply after
it reacts to what the user said and ends with a question of its own, so the turn
always goes back to them (`prompts.py`; the response schema refuses a reply that
doesn't). The opening question starts a thread, and so does each reply that
takes a new angle. The state keeps every thread with what each reply on it did,
so the reply digs into the current one before moving on, and the task history
and the participant's end view can list them (`reveal_view`). Code tells the
reply when the conversation is flagging: after short answers, or when the user
has gone quiet (`QuietPrompt`, in both conditions). There is nothing to finish:
the participant ends the chat from the client when they feel done. When they
say so out loud, the avatar thanks them, asks nothing, and stops speaking up
after silences.

Every reply to finished speech goes through the reply gate
(`features/reply_gate/`), which holds it while the user seems mid-thought, or
asks about a likely misheard word instead, in the conditions those checks run in.

What the user says over a reply is weighed by the shared overlap feature
(`features/overlap/`): the avatar lets its reply play, pauses it, or gives up
the turn. A reply cut off before its question never asked it, so its thread
record goes back to where it was.

With the `cues` condition the client's automatic looks run, every reply carries
an avatar plan for the behavior it picked (`behaviors.py`), and the avatar gives
signs of listening when the user pauses, most of them with a short sound in its
own voice (`cues.py`; the clips are synthesized once and sent in the setup).
With `no_cues` the reply still picks a behavior (it's logged), but each plan goes
out cut down to the conversation state it sets, so the avatar shows nothing of it.
The avatar has no prop in this task, so its prop setting has the one level `none`
(`features/props/`), which each chat records.

The avatar's conversation state follows the turn in both conditions (the shared
`TurnState` cue, and each plan here). With the state lights on
(`features/state_lights/`), an avatar drawn with lights shows a light for it.

A reply call that fails every attempt gets a scripted line that asks the user to
say more.

The chat runs in English, German, or Greek (`harnesses/languages.py`): the
topic's opening, the scripted line, and the listening sounds each have a
translation, and the reply call is told the language.

"""
from __future__  import annotations
from dataclasses import dataclass, replace
from typing      import Literal, TYPE_CHECKING

import logging, time
logger = logging.getLogger(__name__)

# From this project
from ....services.llm.chat_utilities  import prepare_LLM_messages
from ....services.logging_utils       import RESET, BOLD, UNBOLD, LLM_MAIN
from   ..avatar                       import condition_plan, send_avatar_plan, send_avatar_setup
from   ..base                         import ChatHarness, ResponseOutcome, TurnAttempt
from   ..cues                         import BackToListening, TurnState
from   ..features.overlap.cue         import Overlap
from   ..features.props.setting       import PROP_LEVELS_NO_PROP, PropSetting
from   ..features.reply_gate.gate     import MisheardCheck, ReplyGate, TurnEndCheck
from   ..features.state_lights.lights import StateLights
from    .behaviors                    import reply_plan, setup_for, start_plan, thinking_plan
from    .config                       import ELICITATION_HOLD_SEC
from    .cues                         import ElicitationBackchannels, QuietPrompt
from    .elicitation_api              import ElicitationAPIError, get_elicitation_api
from    .prompts                      import ELICITATION_TURN_END_NOTES, directive_for, offer_angles
from    .topics                       import ELICITATION_TOPICS, ELICITATION_VARIANTS

if TYPE_CHECKING:
    from ...consumers.consumers                 import ChatConsumer
    from  ..base                                import CutOffReply, RevealView, SpeechRoute
    from  ..features.reply_gate.response_models import Clarify
    from  ..languages                           import ChatLanguage
    from   .prompts                             import Directive
    from   .response_models                     import Behavior, ElicitationTurn, ReplyMove
    from   .topics                              import Topic

# What the avatar says when no reply could be made, by content language (it still asks a question)
MSG_SAY_MORE = {
    "en" : "Sorry, I lost my train of thought for a second. Could you tell me a little more about that?",
    "de" : "Entschuldigung, ich habe kurz den Faden verloren. Könnten Sie mir noch etwas mehr darüber erzählen?",
    "el" : "Συγγνώμη, έχασα για λίγο τον ειρμό μου. Μπορείτε να μου πείτε λίγα περισσότερα γι' αυτό;",
}

# What one reply on a thread did: its move (a new angle starts the next thread instead), or `fallback` for the scripted line
ThreadReply = Literal["follow_up", "share", "challenge", "wind_down", "fallback"]


# --------------------------------------------------------------------------------
# Conversation State
# --------------------------------------------------------------------------------
# One thread: the question that opened it, and what each reply on it did
@dataclass(frozen=True, slots=True)
class Thread:
    question : str                           # The topic's opening question, or the reply that took a new angle
    replies  : tuple[ThreadReply, ...] = ()  # Each saved reply on it after that, in order

# Where the conversation stands: every thread so far, whether the user wants to stop, and how it is flagging
@dataclass(frozen=True, slots=True)
class ElicitationState:
    threads        : tuple[Thread, ...] = ()     # Every thread so far, the current one last
    wound_down     : bool               = False  # The user has said they want to stop (the avatar stops speaking up after silences)
    short_answers  : int                = 0      # The user's short answers in a row
    clarifications : int                = 0      # Questions about a likely misheard word (they leave the thread where it was)

    # Replies on the current thread so far
    @property
    def follow_ups(self) -> int:
        return len(self.threads[-1].replies) if self.threads else 0


# One reply, with what it decided beyond the base outcome (for the logs and the notebook view)
@dataclass(frozen=True, slots=True)
class ElicitationOutcome(ResponseOutcome):
    behavior : Behavior | None = None  # The behavior the reply picked (its plan goes out whole only with cues)


# ================================================================================
# Speech Elicitation Harness
# ================================================================================
# Open with the topic's question, and answer every turn with a reaction and another question
class SpeechElicitationHarness(ChatHarness):
    NAME       = "speech_elicitation"
    CONDITIONS  = ("cues", "no_cues")
    VARIANTS    = ELICITATION_VARIANTS
    FEATURES    = (ElicitationBackchannels.NAME, TurnEndCheck.NAME, MisheardCheck.NAME, Overlap.NAME, StateLights.NAME)
    PROP_LEVELS = PROP_LEVELS_NO_PROP
    LANGUAGES   = ("en-US", "en-GB", "de-DE", "el-GR")

    # The avatar opens the chat itself, so the context starts empty
    CONTEXT_OPENER = None

    # Every chat starts with the user still talking (each saved reply replaces this)
    state : ElicitationState = ElicitationState()

    # Load this connection's topic in its language, and build its cues, reply gate, and their switches
    def __init__(
        self,
        consumer : ChatConsumer,  # Connection this harness serves
        *,

        condition : str,           # Cue set it runs
        variant   : str,           # The topic it opens with
        language  : ChatLanguage,  # Language the whole chat runs in
        avatar    : str = "",      # The avatar the client shows ("" when it didn't say)
    ) -> None:
        super().__init__(consumer, condition=condition, variant=variant, language=language, avatar=avatar)
        self.topic        = ELICITATION_TOPICS[language.content][variant]
        self.with_cues    = (condition == "cues")
        self.state_lights = StateLights(self, self.send_setup)
        self.backchannels = ElicitationBackchannels(self, self.state_lights)
        self.overlap      = Overlap(self)
        self.props        = PropSetting(self)
        self.cues         = [TurnState(self), QuietPrompt(self), self.backchannels, self.overlap]
        if self.with_cues: self.cues += [BackToListening(self)]

        # Every reply to finished speech is checked first (each check runs in the conditions its switch lists)
        self.reply_gate = ReplyGate(
            self,
            checks       = (TurnEndCheck(self, ELICITATION_TURN_END_NOTES), MisheardCheck(self)),
            backchannels = self.backchannels,
            hold_sec     = ELICITATION_HOLD_SEC,
        )

        # The shared features a command can switch partway through the chat, by name
        self.features = {feature.NAME: feature for feature in (self.backchannels, *self.reply_gate.checks, self.overlap, self.state_lights)}

    # The connection is ready: set the avatar up, start it idle, and open the chat
    async def start(self) -> None:
        await self.send_setup()
        await send_avatar_plan(self.consumer, condition_plan(start_plan(), self.with_cues))
        self.request_turn()

    # The avatar's setup: its condition's settings, the signs' sounds (even while they are off), and each state's
    # light while those are on (sent again when the state lights are switched partway through the chat)
    async def send_setup(self) -> None:
        await send_avatar_setup(self.consumer, setup_for(self.with_cues, await self.backchannels.sounds(), self.state_lights.table()))
        self.state_lights.live = True

    # --------------------------------------------------------------------------------
    # Replies
    # --------------------------------------------------------------------------------
    # Open with the topic's question, then answer each turn through the reply gate
    async def generate(self, attempt: TurnAttempt) -> ResponseOutcome:
        # Scripted opening question (it starts the first thread)
        if not attempt.context: return self._outcome(self.topic.opening, "smile", ElicitationState(threads=(Thread(question=self.topic.opening),)))

        # The reply waits while the user seems mid-thought, or gives way to a question about a misheard word
        return await self.reply_gate.run(attempt, self._reply, self._clarify)

    # Answer the turn with one call, digging into the current thread until it runs dry
    async def _reply(self, attempt: TurnAttempt) -> ElicitationOutcome:
        # The avatar thinks while it works out the reply, its eyes up and aside with cues
        # (published from here, not from a cue, so it always goes out before the reply's own plan)
        await attempt.publish_plan(condition_plan(thinking_plan(self.turn_number), self.with_cues))

        # What code asks of the reply, and whether it may change direction
        directive = directive_for(attempt.user_text, self.state.short_answers)
        angles    = offer_angles(self.state.follow_ups, directive)

        # Answer the turn (a failed call says the scripted line, which asks them to say more)
        started = time.monotonic()
        try: turn = await get_elicitation_api().reply(self.topic, prepare_LLM_messages(attempt.context), directive, angles, self.language)
        except ElicitationAPIError:
            logger.exception(f"{LLM_MAIN}[Elicitation] The reply call failed; asking the user to say more.{RESET}")
            say_more = MSG_SAY_MORE[self.language.content]
            return self._outcome(say_more, "curious", _next_state(self.state, directive, "fallback", say_more))

        _log_turn(turn, directive, angles, time.monotonic() - started)
        return self._outcome(turn.message, turn.behavior, _next_state(self.state, directive, turn.move, turn.message))

    # Ask the reply check's question about a word it thinks was misheard (the thread stays where it was)
    async def _clarify(self, verdict: Clarify) -> ElicitationOutcome:
        return self._outcome(verdict.message, "curious", replace(self.state, clarifications=self.state.clarifications + 1))

    # The outcome for a reply: the state it leaves (saved with it), and its avatar plan (whole with cues)
    def _outcome(self, message: str, behavior: Behavior, state: ElicitationState) -> ElicitationOutcome:
        plan = condition_plan(reply_plan(self.turn_number, behavior), self.with_cues)
        return ElicitationOutcome(message=message, state=state, avatar_plan=plan, task_snapshot=self.history_view(state), behavior=behavior)

    # --------------------------------------------------------------------------------
    # Speech Over a Reply
    # --------------------------------------------------------------------------------
    # The overlap feature answers the pipeline's questions about speech over a reply
    def weighs_speech(self)            -> bool:        return self.overlap.weighing
    def route_speech (self, text: str) -> SpeechRoute: return self.overlap.route()

    # A reply cut off partway never asked its question (it comes last), so its thread record goes back
    def on_reply_cut_off(self, cut: CutOffReply) -> None:
        super().on_reply_cut_off(cut)
        if self.can_undo(cut): self.state = replace(self.state, threads=self.state_before.threads, clarifications=self.state_before.clarifications)

    # --------------------------------------------------------------------------------
    # Task Views
    # --------------------------------------------------------------------------------
    # Freeze the topic and every thread so far (or the ones a reply proposes) for later review
    def history_view(self, state: ElicitationState | None = None) -> dict[str, object]:
        return elicitation_history(self.topic, self.state if (state is None) else state)

    # What the participant is shown once the chat ends: every thread, and the replies it got
    def reveal_view(self) -> RevealView:
        return {"kind": "speech_elicitation", "threads": [_thread_view(thread) for thread in self.state.threads]}


# --------------------------------------------------------------------------------
# State Changes and History
# --------------------------------------------------------------------------------
# The conversation once a reply is saved: a new angle starts a thread, and short answers add up until a longer one
def _next_state(
    state     : ElicitationState,                 # Where the conversation stood before the reply
    directive : Directive | None,                 # What code asked of the reply
    move      : ReplyMove | Literal["fallback"],  # What the reply did (`fallback` for the scripted line)
    message   : str,                              # What the avatar said (a new angle's question opens its thread)
) -> ElicitationState:
    # A new angle starts a thread, and so does a reply while none is open (the opening question never went out)
    if (move == "new_angle") or (not state.threads): return replace(state, threads=(*state.threads, Thread(question=message)), wound_down=(move == "wind_down"), short_answers=0)

    # Short answers add up (a silence leaves the count as it was)
    if   directive == "quiet":                        short_answers = state.short_answers
    elif directive in ("short_answer", "thread_dry"): short_answers = state.short_answers + 1
    else:                                             short_answers = 0

    # The reply joins the current thread
    current = replace(state.threads[-1], replies=(*state.threads[-1].replies, move))
    return replace(state, threads=(*state.threads[:-1], current), wound_down=(move == "wind_down"), short_answers=short_answers)

# Preserve the topic and every thread for completed-session history; None means an older unsaved state
def elicitation_history(topic: Topic, state: ElicitationState | None) -> dict[str, object]:
    return {
        "kind"           : "speech_elicitation",
        "opening"        : topic.opening,
        "angles"         : list(topic.angles),
        "threads"        : None if (state is None) else [_thread_view(thread) for thread in state.threads],
        "clarifications" : None if (state is None) else state.clarifications,
        "wound_down"     : None if (state is None) else state.wound_down,
    }

# One thread as the history and the reveal carry it
def _thread_view(thread: Thread) -> dict[str, object]:
    return {"question": thread.question, "replies": list(thread.replies)}


# --------------------------------------------------------------------------------
# Log a Turn
# --------------------------------------------------------------------------------
# Log the time taken, what code asked of the reply, and what the reply decided
def _log_turn(
    turn        : ElicitationTurn,   # The reply call's response
    directive   : Directive | None,  # What code asked of the reply
    angles      : bool,              # Whether the reply was offered the fresh angles
    elapsed_sec : float,             # How long the call took
) -> None:
    logger.info(
        f"{LLM_MAIN}[Elicitation] Turn answered in ({BOLD}{elapsed_sec:.2f}s{UNBOLD}):{RESET}\n"
        f"    {LLM_MAIN}{BOLD}Basis:    {UNBOLD}{turn.basis}{RESET}\n"
        f"    {LLM_MAIN}{BOLD}Move:     {UNBOLD}{turn.move} (directive: {directive}, fresh angles offered: {angles}){RESET}\n"
        f"    {LLM_MAIN}{BOLD}Behavior: {UNBOLD}{turn.behavior}{RESET}"
    )
