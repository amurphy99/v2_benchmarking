"""
Shared cues: react to words in the user's speech, or to the user's silence.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.cues`

Building blocks a chat type subclasses for its own cues. `KeywordCue` fires once
for each new occurrence of a pattern while the user speaks, and `SilenceWatcher`
times the user's silence on their turn. Each subclass decides what the avatar
does when it fires.

Two more are whole cues every plan-driven chat type uses as they are.
`TurnState` tells the avatar which conversation state the turn is in (listening
while the user's words arrive, thinking once a reply is on its way, idle
otherwise), and `BackToListening` lowers the held prop when newer speech cancels
a reply. A chat type whose avatar has a prop builds that one in every chat, and
gives it how the chat shows a plan, so it sends what its cues and its prop's
level leave of that plan (and nothing when they leave nothing).

"""
from __future__  import annotations
from abc         import abstractmethod
from collections import Counter
from typing      import Callable, Literal

import asyncio, logging, re, time
logger = logging.getLogger(__name__)

# From this project
from ...services.logging_utils import RESET, CC_MAIN, CC_H, CC_R
from  ..services.bg_helpers    import fire_and_log
from   .avatar                 import AvatarPlan, listening_plan, send_avatar_plan, state_plan
from   .base                   import ChatHarness, Cue, CutOffReply, FinalUtterance, InterimSpeech, ResponseOutcome, TurnAttempt
from   .languages              import matching_text

# How long after the user's last new word the avatar still counts as listening, when no reply follows
TURN_LISTENING_TAIL_SEC = 2.0


# --------------------------------------------------------------------------------
# Keyword Cue
# --------------------------------------------------------------------------------
# React the moment a word or phrase is heard, once for each time it is said
class KeywordCue(Cue):
    """
    Each interim repeats the whole utterance so far, and later interims revise it,
    so a plain search would fire again on every interim after the word appears. This
    counts each pattern's occurrences in the current utterance and fires `on_match`
    only for new ones; a revision that drops a word and brings it back does not fire
    it twice. A final is checked as well (its last word may never have reached an
    interim), and then the count starts over for the next utterance.

    With `ON = "final"`, only finals are checked: later, but never on a misheard interim.

    Patterns are searched in the utterance as `languages.matching_text` leaves it
    (without case, or the accents on Greek letters), so a pattern is written that way too.

    With `QUIET_WHILE_REPLYING`, an occurrence heard while a reply is being prepared
    or its audio plays is counted but not reacted to: a cue's plan would drop the
    reply plan's waiting steps. Neither is one first heard in a final, because the
    reply starts right after it and its own plan takes the avatar over.

    NOTE: Only clients that send `tts_playback` (the web app) report a reply's audio,
          so with any other client the quiet ends once the reply's text is saved.
    """
    PATTERNS             : dict[str, re.Pattern[str]]  = {}         # Match name -> compiled pattern
    ON                   : Literal["interim", "final"] = "interim"  # The earliest result to react to
    QUIET_WHILE_REPLYING : bool                        = False      # Ignore occurrences while a reply owns the avatar

    # Start with nothing counted, and no reply under way
    def __init__(self, harness: ChatHarness) -> None:
        super().__init__(harness)
        self._fired     : Counter[str] = Counter()  # Occurrences already fired per name, in the current utterance
        self._preparing : bool         = False      # A reply attempt is running
        self._playing   : bool         = False      # A reply's audio is playing

    # React to one new occurrence (the match holds what was said; the subclass decides what the avatar does)
    @abstractmethod
    def on_match(self, name: str, match: re.Match[str]) -> None: ...

    # Check the utterance so far while the user is still speaking
    def on_interim(self, speech: InterimSpeech) -> None:
        if self.ON == "interim": self._check(speech.text, quiet=False)

    # Check the finished utterance (a quiet cue only counts it), then start counting the next one
    def on_final(self, utterance: FinalUtterance) -> None:
        self._check(utterance.text, quiet=self.QUIET_WHILE_REPLYING)
        self._fired.clear()

    # A reply owns the avatar from when it is prepared until its audio ends, is cut off, or is cancelled
    def on_reply_started  (self, attempt: TurnAttempt             ) -> None: self._preparing = True
    def on_reply_saved    (self, outcome: ResponseOutcome         ) -> None: self._preparing = False
    def on_playback       (self, response_id: int,     state: str ) -> None: self._playing   = (state == "started")
    def on_reply_cut_off  (self, cut: CutOffReply                 ) -> None: self._playing   = False
    def on_reply_cancelled(self, attempt: TurnAttempt, saved: bool) -> None: self._preparing, self._playing = False, False

    # Fire once for each occurrence beyond those already fired (a revision never lowers the count)
    def _check(self, text: str, *, quiet: bool) -> None:
        quiet = quiet or (self.QUIET_WHILE_REPLYING and (self._preparing or self._playing))
        text  = matching_text(text)
        for name, pattern in self.PATTERNS.items():
            matches = list(pattern.finditer(text))
            if not quiet:
                for match in matches[self._fired[name]:]: self.on_match(name, match)
            self._fired[name] = max(self._fired[name], len(matches))


# ================================================================================
# Silence Watcher
# ================================================================================
# React once the user has been silent this long on their turn
class SilenceWatcher(Cue):
    """
    Calls `on_silence(seconds)` as each of `THRESHOLDS_SEC` passes without speech.
    The clock starts when the client reports that the avatar's reply finished
    playing, and restarts from the end of any newer speech. It stops while a reply
    is being prepared or played, and nothing fires while listening is paused.

    The clock runs again after every reply, so a cue that speaks from `on_silence`
    (a re-prompt) counts its own turns to avoid prompting forever.

    NOTE: Only clients that send `tts_playback` (the web app) start the clock after
          a reply. The web app never reports "finished" for a reply whose audio was
          cancelled, so after a cancelled reply the user's next speech starts it.
    """
    THRESHOLDS_SEC : tuple[float, ...] = ()  # Seconds of silence at which `on_silence` runs, in order

    # Start with the clock stopped
    def __init__(self, harness: ChatHarness) -> None:
        super().__init__(harness)
        self._timers    = []     # Thresholds still waiting to fire (`asyncio.TimerHandle`s)
        self._preparing = False  # A reply attempt is running
        self._playing   = False  # A reply's audio is playing
        self._stopped   = False  # The connection is closing

    # React to the user's silence (the subclass decides what the avatar does)
    @abstractmethod
    def on_silence(self, seconds: float) -> None: ...

    # Newer speech restarts the clock from where that speech ended
    def on_interim(self, speech: InterimSpeech) -> None:
        if speech.new_speech: self._restart(speech.ended_at.timestamp())

    # A finished utterance restarts it from its last word (from now, for a text client)
    def on_final(self, utterance: FinalUtterance) -> None:
        if utterance.words: self._restart(utterance.words[-1]["end"].timestamp())
        else:               self._restart(time.time())

    # The avatar is preparing to speak: this isn't the user's silence
    def on_reply_started(self, attempt: TurnAttempt) -> None:
        self._preparing = True
        self._clear()

    # Its text went out; the clock waits for its audio to finish
    def on_reply_saved(self, outcome: ResponseOutcome) -> None:
        self._preparing = False

    # A cancelled reply: a saved one's audio was cut short, so it will never report "finished"
    def on_reply_cancelled(self, attempt: TurnAttempt, saved: bool) -> None:
        self._preparing = False
        if saved: self._playing = False

    # A reply the client dropped partway (a pause) is no longer playing either
    def on_reply_cut_off(self, cut: CutOffReply) -> None:
        self._playing = False

    # The clock runs only once the reply's audio has finished
    def on_playback(self, response_id: int, state: str) -> None:
        self._playing = (state == "started")
        if self._playing: self._clear()
        else:             self._restart(time.time())

    # Nothing may fire once the connection is closing
    def stop(self) -> None:
        self._stopped = True
        self._clear()

    # Schedule every threshold from the moment the silence began (epoch seconds)
    def _restart(self, silent_since: float) -> None:
        self._clear()
        if self._stopped or self._preparing or self._playing: return

        loop  = asyncio.get_running_loop()
        start = loop.time() - (time.time() - silent_since)  # The same moment on the loop's clock
        self._timers = [loop.call_at(start + seconds, self._fire, seconds) for seconds in self.THRESHOLDS_SEC]

    # Report one threshold, unless listening is paused
    def _fire(self, seconds: float) -> None:
        if self.harness.consumer.streaming_active: self.on_silence(seconds)

    # Cancel any thresholds still waiting
    def _clear(self) -> None:
        for timer in self._timers: timer.cancel()
        self._timers = []


# ================================================================================
# Turn State
# ================================================================================
# Tell the avatar which conversation state the turn is in: listening, thinking, or idle
class TurnState(SilenceWatcher):
    """
    The avatar is always in one conversation state (`HARNESS_PROTOCOL.md` §3.3), and
    the client gives each one its own look, motions, and light. This cue sets the
    states the pipeline's events decide:

    * `listening` as the first new words of an utterance arrive.
    * `thinking` as a reply attempt starts. The chat type's own thinking look comes
      with its thinking plan, which the reply gate holds for its verdict.
    * `idle` once nothing new has been heard for `TURN_LISTENING_TAIL_SEC` with no
      reply on its way.

    A cancelled or cut-off reply leaves the avatar `listening` if the user is still
    speaking, and `idle` if not. A reply's own plan sets `idle` as its audio starts
    (the client shows "speaking" until that audio ends), so the cue only notes it.

    Apart from `thinking`, it sends nothing from the start of a reply attempt until
    that reply's audio has ended: a plan then would drop the reply plan's waiting
    steps. Where the backend speaks the reply, that covers the moment between its
    text going out and its first audio being heard. It runs in both conditions,
    because an avatar's state lights follow the state in a chat without cues too
    (`features/state_lights/`).
    """
    THRESHOLDS_SEC = (TURN_LISTENING_TAIL_SEC,)

    # Start idle, as each chat's first plan leaves the avatar
    def __init__(self, harness: ChatHarness) -> None:
        super().__init__(harness)
        self._state        : str          = "idle"  # The state the avatar was last told (or a saved reply's plan will tell it)
        self._audio_due    : bool         = False   # A saved reply's audio is on its way and hasn't been heard yet
        self._heard        : float | None = None    # When the newest speech recognized so far ended (epoch seconds)
        self._listening_at : float | None = None    # When `listening` went out for the utterance now arriving (epoch seconds)

    # New words: the avatar is listening, unless a reply owns it (the tail's clock starts over either way)
    def on_interim(self, speech: InterimSpeech) -> None:
        super().on_interim(speech)
        if not speech.new_speech: return
        self._heard = speech.ended_at.timestamp()
        if self._preparing or self._audio_due or self._playing or (self._state == "listening"): return
        self._listening_at = time.time()
        self._show("listening")

    # The utterance is finished: log how long after its first word the avatar began to listen
    # (the number a faster voice detector would have to beat)
    def on_final(self, utterance: FinalUtterance) -> None:
        super().on_final(utterance)
        if (self._listening_at is not None) and utterance.words:
            lag = self._listening_at - utterance.words[0]["start"].timestamp()
            logger.info(f"{CC_MAIN} [State] Listening began {CC_H}{lag:.2f}s{CC_R} after the user's first word.{RESET}")
        self._listening_at = None

    # A reply attempt started: the avatar is thinking (dropped if newer speech has already cancelled the attempt)
    def on_reply_started(self, attempt: TurnAttempt) -> None:
        super().on_reply_started(attempt)
        self._state, self._audio_due = "thinking", False
        fire_and_log(attempt.publish_plan(state_plan("thinking", self.harness.turn_number)), name=f"{self.harness.NAME}::state_thinking")

    # Its text went out, and its own plan sets `idle` as its audio starts (which is still to come where the backend speaks it)
    def on_reply_saved(self, outcome: ResponseOutcome) -> None:
        super().on_reply_saved(outcome)
        self._state, self._audio_due = "idle", self.harness.consumer.use_backend_TTS

    # Its audio was heard: the reply's plan has set the state by now
    def on_playback(self, response_id: int, state: str) -> None:
        super().on_playback(response_id, state)
        self._audio_due = False

    # A cancelled reply gives the turn back
    def on_reply_cancelled(self, attempt: TurnAttempt, saved: bool) -> None:
        super().on_reply_cancelled(attempt, saved)
        self._after_reply()

    # So does a saved reply whose audio stopped partway
    def on_reply_cut_off(self, cut: CutOffReply) -> None:
        super().on_reply_cut_off(cut)
        self._after_reply()

    # Nothing new for the whole tail, and no reply on its way: the avatar is idle again
    def on_silence(self, seconds: float) -> None:
        if self._state == "listening": self._show("idle")

    # Listening while the user's newest words are within the tail (its clock then runs from them), idle otherwise
    def _after_reply(self) -> None:
        self._audio_due = False
        speaking        = (self._heard is not None) and ((time.time() - self._heard) < TURN_LISTENING_TAIL_SEC)
        self._show("listening" if speaking else "idle")
        if speaking: self._restart(self._heard)

    # Tell the avatar its state now
    def _show(self, state: str) -> None:
        self._state = state
        fire_and_log(send_avatar_plan(self.harness.consumer, state_plan(state, self.harness.turn_number)), name=f"{self.harness.NAME}::state_{state}")


# --------------------------------------------------------------------------------
# Back to Listening
# --------------------------------------------------------------------------------
# Lower the held prop and free the eyes when newer speech cancels a reply (for chat types that send plans)
class BackToListening(Cue):
    # Keep the plan it sends and how its chat shows a plan (unless given: the listening plan, sent whole)
    def __init__(
        self,
        harness : ChatHarness,                                       # The chat whose reply was cancelled
        plan    : Callable[[int], AvatarPlan] = listening_plan,      # Builds the plan, from the turn number
        shown   : Callable[[AvatarPlan], AvatarPlan] | None = None,  # Cuts a plan to the parts the chat shows
    ) -> None:
        super().__init__(harness)
        self._plan, self._shown = plan, shown

    # Newer speech cancelled the reply: the prop comes down and the eyes are free at once (`TurnState` sets the state)
    def on_reply_cancelled(self, attempt: TurnAttempt, saved: bool) -> None:
        plan = self._plan(self.harness.turn_number)
        if self._shown is not None: plan = self._shown(plan)

        # A chat that shows nothing of it (no cues, and its prop out of use) is sent nothing
        if plan["steps"]: fire_and_log(send_avatar_plan(self.harness.consumer, plan), name=f"{self.harness.NAME}::back_to_listening")
