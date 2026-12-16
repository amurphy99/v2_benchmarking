"""
Contract for chat-type harnesses, their cues, and the turn events they hear.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.base`

A harness holds everything one chat type does differently from the others. The
chat consumer builds one per connection, and the shared pipeline tells it about
each stage of a turn: the user's speech, a reply starting, being saved or
cancelled, and its audio playing. The pipeline never checks which chat type it
is running.

Cues are the behaviors a condition switches on or off. The harness passes every
turn event to each of its cues, and a cue reacts with side effects only (avatar
frames, or a turn of its own). A reply proposes its effects in a
`ResponseOutcome` instead, and they apply only once that reply's exchange is
saved, so a reply cancelled by newer speech never leaves the chat in a state the
user never heard.

A reply is saved before its audio plays, so its audio can still be cut off
partway. The harness then hears how much of it the user heard
(`on_reply_cut_off`), and can undo what the unsaid part proposed. A harness can
also weigh the user's speech against the reply they are hearing
(`weighs_speech`, `route_speech`): the pipeline asks before it cancels that
reply, and before it answers what the user said over it.

A chat type with state worth watching gives the admin listener a view of it
(`monitor_view`): it goes to every listener whenever a saved reply changes the
state, and to each listener as it joins. A chat type with something to show the
participant once the chat ends (the avatar's map, its constraints, the threads
it followed) gives their client a view of it too (`reveal_view`): it goes out
just before the socket closes on every normal end (`ChatConsumer.end_chat`),
unless a study session's step keeps it from its participant.

"""
from __future__  import annotations
from abc         import ABC, abstractmethod
from dataclasses import dataclass
from datetime    import datetime
from typing      import Awaitable, Callable, Literal, Protocol, TYPE_CHECKING

import logging
logger = logging.getLogger(__name__)

# From this project
from ...services.logging_utils import RESET, CC_MAIN, CC_H, CC_R
from  ..services.bg_helpers    import fire_and_log
from   .avatar                 import AvatarPlan, ResponseMood

if TYPE_CHECKING:
    from ..consumers.consumers    import ChatConsumer
    from  .features.props.setting import PropSetting
    from  .languages              import ChatLanguage


# --------------------------------------------------------------------------------
# Reply Types
# --------------------------------------------------------------------------------
# Conversation turns as (role, text, timestamp), oldest first
ChatContext = list[tuple[str, str, float]]

# What asked for a reply: a finalized utterance, a `reply_now` command, or the harness itself
ResponseTrigger = Literal["automatic", "reply_now", "harness"]

# What the pipeline does with a finished utterance: answer it, hold it, or save it as a backchannel
SpeechRoute = Literal["reply", "hold", "backchannel"]

# Sends a robot mood before the reply (dropped if newer speech cancelled it)
MoodPublisher = Callable[[ResponseMood], Awaitable[None]]

# Sends an avatar plan before the reply (dropped if newer speech cancelled it)
PlanPublisher = Callable[[AvatarPlan], Awaitable[None]]

# What the admin listener's task panel shows about a chat, in the wire format (`task_monitor`)
MonitorView = dict[str, object]

# What the participant's client is shown about the task once the chat ends, in the wire format (`task_reveal`)
RevealView = dict[str, object]

# A shared feature a chat type uses (`features/`), switched on or off for each connection
class Feature(Protocol):
    NAME : str   # Its name in the `set_feature` command and the control state
    on   : bool  # Runs (the command can flip it partway through a chat)


# --------------------------------------------------------------------------------
# User Speech Events
# --------------------------------------------------------------------------------
# One interim STT result: the utterance so far, while the user is still speaking
@dataclass(frozen=True, slots=True)
class InterimSpeech:
    text       : str       # The whole utterance so far (later interims revise it)
    new_speech : bool      # Recognition moved past the previous interim (what cancels an automatic reply)
    stability  : float     # Google's estimate that this text won't change (0-1; 0 when it gives none)
    ended_at   : datetime  # Wall-clock end of the audio recognized so far (the word timestamps' time base)

# One finalized utterance, from STT or from a text client's `transcription`
@dataclass(frozen=True, slots=True)
class FinalUtterance:
    text  : str                            # The finalized text
    words : tuple[dict[str, object], ...]  # Word timings ("word", "start", "end"; empty from a text client)


# --------------------------------------------------------------------------------
# Reply Attempts and Outcomes
# --------------------------------------------------------------------------------
# Everything a harness gets for one reply attempt
@dataclass(frozen=True, slots=True)
class TurnAttempt:
    context      : ChatContext      # Conversation so far, ending with the staged user turn (if any)
    user_text    : str              # The staged user turn ("" for a harness turn with nothing staged)
    trigger      : ResponseTrigger  # What asked for this reply
    publish_mood : MoodPublisher    # Sends a robot mood now, before the reply text
    publish_plan : PlanPublisher    # Sends an avatar plan now, before the reply text (plan-driven chat types)

# One reply, and the effects to apply once its exchange is saved
@dataclass(frozen=True, slots=True)
class ResponseOutcome:
    message         : str                        # Spoken assistant reply
    state           : object            = None   # Harness state to enter once the exchange is saved (None keeps the current one)
    task_snapshot   : dict | None       = None   # Private task history, saved atomically with this reply
    pause_listening : bool              = False  # Stop the STT stream once the reply is saved
    close_after     : bool              = False  # Send `chat_ended` and close once the reply has gone out
    avatar_plan     : AvatarPlan | None = None   # Plan sent just before the reply's text, so its reply moments mean this reply

# One reply whose audio was cut off partway, and how much of it the user heard
@dataclass(frozen=True, slots=True)
class CutOffReply:
    attempt : TurnAttempt     | None  # The attempt that made it (None for a reply an admin supplied)
    outcome : ResponseOutcome | None  # What it proposed, already applied when it was saved (None for a supplied reply)
    heard   : str                     # The words the user heard ("" when they heard none)
    unsaid  : str                     # The rest of the reply, which was never said


# ================================================================================
# Chat Harness
# ================================================================================
# Everything one chat type does differently, built once per connection
class ChatHarness(ABC):
    """
    The first entry of `CONDITIONS` and of `VARIANTS` is the default a client gets
    when it leaves that parameter out; an empty tuple means the chat type takes none.
    A subclass builds the `cues` for its condition in its own `__init__`.

    `LANGUAGES` lists the languages a chat type has its spoken lines, word lists, and
    task files in (`languages.py`). A chat whose participant's profile is set to any
    other runs in US English, as a whole (`registry.build_harness`).

    `FEATURES` names the shared features a chat type builds into `self.features`, so
    whatever plans a chat ahead (a study protocol's steps) can be checked against
    them without building a harness. `PROP_LEVELS` does the same for the levels its
    avatar's prop can be set to (`features/props/`): every level for a chat type
    whose avatar has a prop, `none` alone for a task chat whose avatar has none, and
    nothing for a chat type without the setting.

    Every hook runs on the chat's event loop and must not block; start async work
    with `fire_and_log`. `generate` is the only hook a harness must write. The others
    pass the event on to each cue, so a subclass that overrides one calls `super()`.
    """
    NAME        : str                                   # `chat_type` value that selects this harness (saved on the session)
    CONDITIONS  : tuple[str, ...] = ()                  # Cue sets a client can pick with `condition`
    VARIANTS    : tuple[str, ...] = ()                  # Task content (a map, a scenario) a client can pick with `variant`
    FEATURES    : tuple[str, ...] = ()                  # Shared features it uses, by name (each connection's are in `self.features`)
    PROP_LEVELS : tuple[str, ...] = ()                  # Levels its avatar's prop can be set to (each connection's is in `self.props`)
    LANGUAGES   : tuple[str, ...] = ("en-US", "en-GB")  # Languages it can run in, by their tags (`languages.CHAT_LANGUAGES`)

    # Dialogue state every chat starts in (`on_reply_saved` replaces it on the instance)
    state : object = None

    # Unspoken assistant line the LLM context starts with (None starts it empty)
    CONTEXT_OPENER : str | None = "How can I help you today?"

    # Keep its connection, its options, language, and avatar, its cues, and its shared features
    def __init__(
        self,
        consumer : ChatConsumer,  # Connection this harness serves
        *,

        condition : str,           # Cue set it runs ("" for a chat type without one)
        variant   : str,           # Task content it runs ("" for a chat type without one)
        language  : ChatLanguage,  # Language the whole chat runs in (`registry.build_harness` picks it)
        avatar    : str = "",      # The avatar the client shows ("" when it didn't say)
    ) -> None:
        self.consumer                      = consumer
        self.condition                     = condition
        self.variant                       = variant
        self.language                      = language
        self.avatar                        = avatar  # For a chat type that fits its avatar's plans to the avatar shown
        self.cues     : list[Cue]          = []
        self.features : dict[str, Feature] = {}    # Shared features this chat type uses, by name (`set_feature` switches them)
        self.props    : PropSetting | None = None  # Its avatar's prop setting (`set_prop` sets its level; None for a chat type without one)
        self.turn_number                   = 0     # Reply attempts so far (avatar plans carry it as their `turn`)

        # The latest reply saved, and the state it replaced (a cut-off can undo only that reply)
        self.last_saved   : ResponseOutcome | None = None
        self.state_before : object                 = None

    # The level its avatar's prop is set to ("" for a chat type without the setting)
    @property
    def prop_level(self) -> str:
        return "" if (self.props is None) else self.props.level

    # --------------------------------------------------------------------------------
    # Replies
    # --------------------------------------------------------------------------------
    # Reply to the staged user turn (newer speech may cancel it at any await)
    @abstractmethod
    async def generate(self, attempt: TurnAttempt) -> ResponseOutcome: ...

    # Enter the state a reply proposed, now that its exchange is saved (the listeners see it), then tell the cues
    def on_reply_saved(self, outcome: ResponseOutcome) -> None:
        self.last_saved, self.state_before = outcome, self.state
        if outcome.state is not None:
            self.state = outcome.state
            self.publish_monitor_view()
        self._tell_cues("on_reply_saved", outcome)

    # Ask for a reply of the harness's own (an opening line, a re-prompt); False while another reply owns the turn
    def request_turn(self) -> bool:
        return self.consumer.request_harness_turn() is not None

    # --------------------------------------------------------------------------------
    # Speech Over a Reply
    # --------------------------------------------------------------------------------
    # Whether the user's speech is being weighed against the reply they are hearing
    # (while it is, newer speech doesn't cancel that reply: the chat type decides what stops it)
    def weighs_speech(self) -> bool:
        return False

    # What a finished utterance is to the pipeline: a turn to answer, words to hold, or a backchannel
    def route_speech(self, text: str) -> SpeechRoute:
        return "reply"

    # Whether a cut-off reply is the latest one this harness saved: the only one it can still undo
    # (an admin's reply proposed nothing, and a reply saved since has built on what this one left)
    def can_undo(self, cut: CutOffReply) -> bool:
        return (cut.outcome is not None) and (cut.outcome is self.last_saved)

    # --------------------------------------------------------------------------------
    # Connection
    # --------------------------------------------------------------------------------
    # The connection is ready: its session exists, and audio can arrive
    async def start(self) -> None:
        pass

    # The connection is closing: stop every cue, so nothing starts during teardown
    def stop(self) -> None:
        self._tell_cues("stop")

    # --------------------------------------------------------------------------------
    # Task Views
    # --------------------------------------------------------------------------------
    # What the admin listener's task panel shows about this chat now (None for a chat type without one)
    def monitor_view(self) -> MonitorView | None:
        return None

    # Private materials and committed state for completed-session history
    def history_view(self) -> dict[str, object] | None:
        return None

    # What the participant is shown about the task once the chat ends (None for a chat type with nothing to show)
    def reveal_view(self) -> RevealView | None:
        return None

    # Send the task panel's view to every admin listener (nothing for a chat type without one)
    def publish_monitor_view(self) -> None:
        view = self.monitor_view()
        if view is not None: fire_and_log(self.consumer.broadcast_task_monitor(view), name=f"{self.NAME}::monitor")

    # --------------------------------------------------------------------------------
    # Turn Events (each one is described on `Cue`)
    # --------------------------------------------------------------------------------
    # Pass each turn event on to every cue
    def on_interim        (self, speech:      InterimSpeech           ) -> None: self._tell_cues("on_interim",         speech            )
    def on_final          (self, utterance:   FinalUtterance          ) -> None: self._tell_cues("on_final",           utterance         )
    def on_reply_cancelled(self, attempt:     TurnAttempt, saved: bool) -> None: self._tell_cues("on_reply_cancelled", attempt,     saved)
    def on_reply_cut_off  (self, cut:         CutOffReply             ) -> None: self._tell_cues("on_reply_cut_off",   cut               )
    def on_playback       (self, response_id: int,         state: str ) -> None: self._tell_cues("on_playback",        response_id, state)

    # Number every reply attempt before the cues hear about it (their plans carry the number)
    def on_reply_started(self, attempt: TurnAttempt) -> None:
        self.turn_number += 1
        self._tell_cues("on_reply_started", attempt)

    # Hand one event to each cue in turn (a cue that raises is logged, and the rest still hear it)
    def _tell_cues(self, hook: str, *args: object) -> None:
        for cue in self.cues:
            try: getattr(cue, hook)(*args)
            except Exception: logger.exception(f"{CC_MAIN} Cue {CC_H}{type(cue).__name__}{CC_R} failed in {hook}.{RESET}")


# --------------------------------------------------------------------------------
# Cue
# --------------------------------------------------------------------------------
# One behavior a condition switches on or off; it hears every turn event its harness does
class Cue(ABC):
    """
    Override only the events a cue needs. A cue reacts with side effects (avatar frames,
    or a turn of its own through `self.harness.request_turn()`), and never changes the
    dialogue state.
    """
    # Keep the harness whose events this cue hears
    def __init__(self, harness: ChatHarness) -> None:
        self.harness = harness

    # The connection is closing (cancel anything still scheduled)
    def stop(self) -> None:
        pass

    # The user is speaking: the utterance so far
    def on_interim(self, speech: InterimSpeech) -> None:
        pass

    # The user finished an utterance (heard in order with the interims, before it is staged)
    def on_final(self, utterance: FinalUtterance) -> None:
        pass

    # A reply attempt started: the avatar is preparing to speak
    def on_reply_started(self, attempt: TurnAttempt) -> None:
        pass

    # Newer speech or a command cancelled a reply (`saved`: its text had already gone out)
    def on_reply_cancelled(self, attempt: TurnAttempt, saved: bool) -> None:
        pass

    # A saved reply's audio stopped partway, and this much of it was heard (it is no longer playing)
    def on_reply_cut_off(self, cut: CutOffReply) -> None:
        pass

    # A reply's exchange was saved, and its text goes out now
    def on_reply_saved(self, outcome: ResponseOutcome) -> None:
        pass

    # The client heard the reply's audio "started" or "finished" (`tts_playback`)
    def on_playback(self, response_id: int, state: str) -> None:
        pass
