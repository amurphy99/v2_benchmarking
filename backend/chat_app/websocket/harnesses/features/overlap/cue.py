"""
Speech over the avatar's voice: let it play, pause it, or give up the turn.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.features.overlap.cue`

While the user hears a reply, what they say over it is weighed by how much it is:

* Words that only show they are listening ("yeah", "mm-hm", "oh okay") never
  stop the avatar. They are saved as a backchannel, and get no reply. A phrase
  still arriving ("oh I", on its way to "oh I see") counts until a word breaks it.
* One other word doesn't stop it either. It waits, and is answered once the
  reply has played.
* A second word pauses the avatar's voice. If no new word follows for
  `OVERLAP_YIELD_SEC`, or the utterance ends, the user has given the turn back:
  the voice goes on from where it stopped, and their words are answered once it
  has finished.
* A fourth word takes the turn. The reply's audio is dropped, the reply is
  trimmed to the words the user heard (`services/reply_cut_off.py`), and what
  they said is answered like any other turn.

The avatar's turn starts when its voice is heard (the client's `started`
report). Speech from before that was still the user's own turn, so the reply
gives way to it: any new word while the reply's audio is on its way, and any
speech recognized as ending within `OVERLAP_ONSET_SEC` of the voice starting
(the recognizer returns a word a moment after it was said).

A chat type opts in by adding the cue, and by answering the pipeline's two
questions with it (`ChatHarness.weighs_speech` and `route_speech`). It runs in
the conditions `FEATURE_OVERLAP_CONDITIONS` lists, only where the backend speaks
the reply, and never for a `reply_now` reply or one that ends the chat. Switched
off partway through a reply, it lets that reply play on.

NOTE: Words reach the backend a moment after they are said, so the avatar talks
      over the user's first two words for about that long before it pauses.

NOTE: Listening words count as a backchannel only when their final result
      arrives while the reply is still playing. The recognizer finalizes an
      utterance about a second after it ends, so a "yeah" over the reply's last
      words arrives once the audio has finished, and is answered as a turn of
      its own (it is usually an early answer to the avatar's question).

"""
from __future__  import annotations
from collections import deque
from dataclasses import dataclass
from typing      import Literal, TYPE_CHECKING

import asyncio, logging, re, time
logger = logging.getLogger(__name__)

# From this project
from .....services.logging_utils import RESET, CC_MAIN, CC_H, CC_R, USER_MSG
from  ....services.bg_helpers    import fire_and_log
from   ...base                   import Cue
from   ...languages              import matching_text
from    ..config                 import FEATURE_OVERLAP_CONDITIONS
from     .config                 import OVERLAP_CLAIM_WORDS, OVERLAP_LISTENING_PHRASES, OVERLAP_ONSET_SEC, OVERLAP_PAUSE_WORDS, OVERLAP_YIELD_SEC

if TYPE_CHECKING:
    from ...base import ChatHarness, CutOffReply, FinalUtterance, InterimSpeech, ResponseOutcome, SpeechRoute, TurnAttempt

# Where the reply the user may talk over is: none, audio on its way, voice playing, or voice paused
OverlapPhase = Literal["idle", "sent", "speaking", "paused"]

# One word of an utterance in any script, without case or punctuation ("Mm-hmm." is "mm" and "hmm")
OVERLAP_WORD = re.compile(r"[\w']+")


# What tells one language's listening phrases, over an utterance's words joined by single spaces
@dataclass(frozen=True, slots=True)
class ListeningPatterns:
    only   : re.Pattern[str]  # Listening phrases and nothing else: a finished utterance's
    so_far : re.Pattern[str]  # The same for one still arriving (its last phrase may be only started)

# One language's patterns, from its phrases as code compares text
def _listening_patterns(phrases: tuple[str, ...]) -> ListeningPatterns:
    # Each listening phrase, and each way one can start ("i see" also gives "i"), longest first
    phrases  = sorted({matching_text(phrase) for phrase in phrases}, key=len, reverse=True)
    openings = sorted({" ".join(phrase.split()[:count]) for phrase in phrases for count in range(1, len(phrase.split()) + 1)}, key=len, reverse=True)
    either   = "|".join(map(re.escape, phrases))
    return ListeningPatterns(
        only   = re.compile(f"(?:(?:{either})(?: |$))+"),
        so_far = re.compile(f"(?:(?:{either}) )*(?:" + "|".join(map(re.escape, openings)) + ")"),
    )

# Every content language's listening patterns
OVERLAP_LISTENING = {content: _listening_patterns(phrases) for content, phrases in OVERLAP_LISTENING_PHRASES.items()}


# ================================================================================
# Overlap
# ================================================================================
# Weigh what the user says over a reply: let it play, pause it, or stop it (they took the turn)
class Overlap(Cue):
    NAME = "overlap"  # Its name in `set_feature` and the control state

    # Start with no reply to weigh, switched on only in the conditions that use it
    def __init__(self, harness: ChatHarness) -> None:
        super().__init__(harness)

        # This connection's switch (`set_feature` flips it), and its language's listening phrases
        self._on        = (harness.condition in FEATURE_OVERLAP_CONDITIONS)
        self._listening = OVERLAP_LISTENING[harness.language.content]

        # The reply the user may talk over, and what they have said over it
        self._phase     : OverlapPhase               = "idle"   # Where the reply the user may talk over is
        self._attempt   : TurnAttempt     | None     = None     # The latest reply attempt to start
        self._outcome   : ResponseOutcome | None     = None     # The saved reply whose audio is on its way or playing
        self._reply_id  : int             | None     = None     # That reply's response ID, once its voice started
        self._voice_at  : float                      = 0.0      # When its voice started (epoch seconds, as word times are)
        self._paused_at : float                      = 0.0      # When its voice was last paused (monotonic seconds)
        self._seen      : int                        = 0        # Most words heard so far in the current utterance
        self._held      : bool                       = False    # Words are staged, waiting for the reply to finish
        self._routes    : deque[SpeechRoute]         = deque()  # What each finished utterance is, until the pipeline asks
        self._timer     : asyncio.TimerHandle | None = None     # Goes on with a paused reply once the user is quiet

    # --------------------------------------------------------------------------------
    # The Switch, and the Pipeline's Questions
    # --------------------------------------------------------------------------------
    # Whether the feature runs (the `set_feature` command flips it partway through a chat)
    @property
    def on(self) -> bool:
        return self._on

    # Switched off, a paused reply goes on, and newer speech is the pipeline's to handle again
    @on.setter
    def on(self, on: bool) -> None:
        self._on = on
        if (not on) and (self._phase == "paused"): self._resume("the feature was switched off")

    # Whether speech is being weighed against a reply the user hears (`ChatHarness.weighs_speech`)
    @property
    def weighing(self) -> bool:
        return self._on and (self._phase in ("speaking", "paused"))

    # What the utterance that just finished is (`ChatHarness.route_speech`; decided in `on_final`)
    def route(self) -> SpeechRoute:
        route = self._routes.popleft()
        if route != "hold": return route

        # Words can only wait for a reply still being heard (one that finished or was dropped
        # between their utterance finishing and the pipeline staging them leaves a turn to answer now)
        if not self.weighing: return "reply"
        self._held = True
        return "hold"

    # --------------------------------------------------------------------------------
    # The Reply Being Heard
    # --------------------------------------------------------------------------------
    # A reply attempt began (a reply still being weighed plays on by itself from here)
    def on_reply_started(self, attempt: TurnAttempt) -> None:
        if self._phase == "paused": self._resume("another reply began")
        self._reply_gone()
        self._attempt = attempt

    # Its text went out: where the backend speaks it, its audio is on its way
    def on_reply_saved(self, outcome: ResponseOutcome) -> None:
        if self._on and self.harness.consumer.use_backend_TTS and (self._attempt.trigger != "reply_now") and (not outcome.close_after):
            self._phase, self._outcome = "sent", outcome

    # Newer speech or a command dropped it, or its audio was cut off: nothing is left to weigh
    def on_reply_cancelled(self, attempt: TurnAttempt, saved: bool) -> None: self._reply_gone()
    def on_reply_cut_off  (self, cut: CutOffReply                 ) -> None: self._reply_gone()

    # Its voice started (the user's speech is weighed from here), or it played to its end
    def on_playback(self, response_id: int, state: str) -> None:
        if (state == "started") and (self._phase == "sent"):
            sent = self.harness.consumer._sent_replies.get(response_id)
            if (sent is not None) and (sent.outcome is self._outcome): self._phase, self._reply_id, self._voice_at = "speaking", response_id, time.time()
        elif (state == "finished") and (response_id == self._reply_id): self._reply_over()

    # The connection is closing: nothing may fire during teardown
    def stop(self) -> None:
        self._cancel_timer()

    # --------------------------------------------------------------------------------
    # The User's Speech
    # --------------------------------------------------------------------------------
    # The utterance so far: each new word is weighed against the reply
    def on_interim(self, speech: InterimSpeech) -> None:
        words = _words(speech.text)
        grew  = len(words) > self._seen
        if grew: self._seen = len(words)
        if (not grew) or (not self._on) or (self._phase == "idle"): return

        # 1) Speech from before the avatar's voice was still the user's turn, so the reply gives way
        if (self._phase == "sent") or self._before_voice(speech.ended_at.timestamp()): self._give_way(speech.text)

        # 2) Signs of listening never stop the avatar (a phrase may still be arriving), nor does one word
        elif self._only_listening(words, arriving=True) or (len(words) < OVERLAP_PAUSE_WORDS): return

        # 3) Enough words take the turn, and fewer pause the voice until the user goes on or goes quiet
        elif len(words) >= OVERLAP_CLAIM_WORDS: self._take_turn(speech.text, len(words))
        else:                                   self._pause    (speech.text, len(words))

    # The utterance is finished: decide what the pipeline does with it, before it asks
    def on_final(self, utterance: FinalUtterance) -> None:
        self._seen = 0
        self._routes.append(self._final_route(utterance))

    # What a finished utterance is: a turn to answer, words that wait for the reply, or a backchannel
    def _final_route(self, utterance: FinalUtterance) -> SpeechRoute:
        if (not self._on) or (self._phase == "idle"): return "reply"
        words = _words(utterance.text)

        # 1) Speech from before the avatar's voice was still the user's turn: the reply gives way to it
        #    (a final can come with no word times, and then only a reply not yet heard gives way)
        if (self._phase == "sent") or (bool(utterance.words) and self._before_voice(utterance.words[-1]["end"].timestamp())):
            self._give_way(utterance.text)
            return "reply"

        # 2) Enough words take the turn, even when they all arrived at once
        listening = self._only_listening(words)
        if (not listening) and (len(words) >= OVERLAP_CLAIM_WORDS):
            self._take_turn(utterance.text, len(words))
            return "reply"

        # 3) Otherwise the user has given the turn back: a paused reply goes on, and their words wait for it
        #    (or are saved as a sign of listening, which gets no reply)
        if self._phase == "paused": self._resume("their utterance ended")
        return "backchannel" if listening else "hold"

    # Whether speech that ended then had begun before the avatar's voice did (words arrive a moment late)
    def _before_voice(self, ended_at: float) -> bool:
        return ended_at < (self._voice_at + OVERLAP_ONSET_SEC)

    # Whether words are only signs of listening (`arriving`: the last phrase may be only started)
    def _only_listening(self, words: list[str], arriving: bool = False) -> bool:
        pattern = self._listening.so_far if arriving else self._listening.only
        return pattern.fullmatch(" ".join(words)) is not None

    # --------------------------------------------------------------------------------
    # What Happens to the Reply
    # --------------------------------------------------------------------------------
    # The user was still speaking as the reply came: drop it, heard or not
    def _give_way(self, text: str) -> None:
        # A reply not tracked yet is still being saved, and the pipeline's own cancel reaches it
        consumer = self.harness.consumer
        sent     = next((sent for sent in consumer._sent_replies.values() if sent.outcome is self._outcome), None)
        if sent is None: return

        logger.info(f"{CC_MAIN} [Overlap] The user was still speaking as the reply came, so it gives way: {USER_MSG}\"{text}\"{RESET}")
        self._reply_gone()
        consumer.cut_off_reply(sent.response_id)

    # The user took the turn: stop the reply (it is then trimmed to the words they heard)
    def _take_turn(self, text: str, count: int) -> None:
        logger.info(f"{CC_MAIN} [Overlap] The user took the turn with {CC_H}{count}{CC_R} words, {CC_H}{time.time() - self._voice_at:.2f}s{CC_R} into the reply: {USER_MSG}\"{text}\"{RESET}")
        reply_id = self._reply_id
        self._reply_gone()
        self.harness.consumer.cut_off_reply(reply_id)

    # A second word over the voice: pause it, and wait to see whether the user goes on
    def _pause(self, text: str, count: int) -> None:
        if self._phase == "speaking":
            self._phase, self._paused_at = "paused", time.monotonic()
            self._send("pause_audio")
            logger.info(f"{CC_MAIN} [Overlap] Paused the reply {CC_H}{time.time() - self._voice_at:.2f}s{CC_R} in, at {CC_H}{count}{CC_R} words: {USER_MSG}\"{text}\"{RESET}")

        # Each new word starts the wait over
        self._cancel_timer()
        self._timer = asyncio.get_running_loop().call_later(OVERLAP_YIELD_SEC, self._go_on)

    # No new word came in time: the user has given the turn back
    def _go_on(self) -> None:
        self._timer = None
        if self._phase == "paused": self._resume(f"no new word for {OVERLAP_YIELD_SEC}s")

    # Go on with a paused reply from where it stopped
    def _resume(self, why: str) -> None:
        self._cancel_timer()
        self._phase = "speaking"
        self._send("resume_audio")
        logger.info(f"{CC_MAIN} [Overlap] The reply goes on after a {CC_H}{time.monotonic() - self._paused_at:.2f}s{CC_R} pause ({why}).{RESET}")

    # The reply played to its end: words that waited for it get their reply now
    # (a pause that reached the client as its last audio played ends too, so no later audio is held)
    def _reply_over(self) -> None:
        if self._phase == "paused": self._resume("it had played to its end")
        held = self._held
        self._reply_gone()
        if held: fire_and_log(self.harness.consumer.answer_staged(), name=f"{self.harness.NAME}::overlap_answer")

    # There is no reply to weigh any more (words that waited for it are answered with what comes next)
    def _reply_gone(self) -> None:
        self._cancel_timer()
        self._phase, self._outcome, self._reply_id, self._held = "idle", None, None, False

    # Tell the client to pause the reply's audio, or to go on with it (`CLIENT_PROTOCOL.md` §3.8)
    def _send(self, kind: Literal["pause_audio", "resume_audio"]) -> None:
        fire_and_log(self.harness.consumer.send_json({"type": kind, "data": {"responseId": self._reply_id}}), name=f"{self.harness.NAME}::{kind}")

    # Stop waiting to go on with a paused reply
    def _cancel_timer(self) -> None:
        if self._timer is not None: self._timer.cancel()
        self._timer = None


# An utterance's words as code compares them: without case, punctuation, or Greek accents
def _words(text: str) -> list[str]:
    return OVERLAP_WORD.findall(matching_text(text))
