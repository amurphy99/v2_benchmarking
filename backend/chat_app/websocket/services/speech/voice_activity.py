"""
Hear when the user's voice starts and stops, beside what Google hears of it.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.services.speech.voice_activity`

A voice activity detector (Silero VAD, run with ONNX Runtime on the CPU) hears
every chunk of the user's audio that speech recognition accepted, 32 ms at a
time, and decides when a voice starts and stops. It only watches: nothing in a
chat acts on it yet. What it heard of each turn is saved with the reply that
answers it (`voice` in the reply's timing, `../reply_timing.py`), beside what
Google heard of the same speech, so whether the avatar should act on it can be
decided from real chats:

* how soon it heard the user start, and how soon Google's first words came;
* how long after their voice stopped Google's final text came;
* every pause inside their turn, so any rule for ending a turn or giving a sign
  of listening can be tried later on chats already saved;
* each sign of listening the avatar gave, and how soon they talked again;
* voices with no words in them (in quiet, or over the avatar's voice), and
  words with no voice under them.

A voice is dated on the chat's audio clock (`audio_clock.py`), as the words are,
so the two compare directly. In debug mode the client hears each voice start and
stop (`voice_activity`, `CLIENT_PROTOCOL.md` §3.9).

It runs in every chat but a study session's (`VOICE_IN_STUDY_SESSIONS`). If
anything in it fails, it logs the failure once and switches itself off for the
rest of that chat, which goes on without it (`README.md`, "The voice detector").

"""
from __future__  import annotations
from collections import deque
from dataclasses import dataclass
from datetime    import datetime, timedelta, timezone
from functools   import cache, wraps
from operator    import attrgetter
from pathlib     import Path
from typing      import Awaitable, Callable, Literal, TYPE_CHECKING, TypeVar

import importlib.util, logging
logger = logging.getLogger(__name__)

import numpy as np
import onnxruntime

# From this project
from ....services.logging_utils import RESET, VAD_H, VAD_MAIN, VAD_R
from   ..bg_helpers             import fire_and_log
from    .audio_recorder         import AUDIO_SAMPLE_RATE

if TYPE_CHECKING:
    from ...harnesses.base import FinalUtterance, InterimSpeech
    from   .audio_clock    import AudioClock

# The model the `silero-vad` package installs, found without importing the package (it imports torch)
_SILERO_VAD = importlib.util.find_spec("silero_vad")
if _SILERO_VAD is None: raise ImportError("The voice detector's model comes in the silero-vad package (requirements-web.txt): rebuild the backend image")
VOICE_MODEL_PATH = Path(_SILERO_VAD.submodule_search_locations[0]) / "data" / "silero_vad.onnx"

# The model's input: 32 ms windows of 16 kHz audio, each after the last 64 samples of the one before
VOICE_WINDOW_SAMPLES  = 512
VOICE_CONTEXT_SAMPLES = 64
VOICE_STATE_SHAPE     = (2, 1, 128)                                   # The state it carries from one window to the next
VOICE_MODEL_RATE      = np.array(AUDIO_SAMPLE_RATE, dtype=np.int64)   # The sample rate, as the model takes it
VOICE_PCM_SCALE       = 32_768                                        # 16-bit samples, scaled to -1 to 1 for the model

# When a voice starts and stops (the model gives each window the chance that it holds a voice)
VOICE_START_CHANCE  = 0.5   # A window at least this likely counts toward a start
VOICE_START_WINDOWS = 3     # Windows in a row at that level before a voice starts (96 ms)
VOICE_STOP_CHANCE   = 0.35  # A window less likely than this counts toward a stop
VOICE_STOP_WINDOWS  = 10    # Windows in a row below that level before it stops (320 ms: the shortest pause it tells apart)

# Matching voices with Google's words
VOICE_WORD_SLACK = timedelta(seconds=0.3)  # A word ending this close to a voice was said in it
VOICE_WORDS_WAIT = timedelta(seconds=3.0)  # A voice with no words this long after it stopped had none

# Whether a study session's chats run it too (it saves the participant's pauses with each reply)
VOICE_IN_STUDY_SESSIONS = False

# Voices, signs of listening, and stretches of the avatar's voice kept for records (the oldest go)
VOICE_HISTORY_KEEP = 400

# Sends one frame to the chat's client
VoiceSend = Callable[[dict[str, object]], Awaitable[None]]

# A sign of listening the avatar gave: at a pause in the user's speech, or while it held a reply back
VoiceSignKind = Literal["pause", "held"]

# What the detector heard of a reply's turn, saved as the reply's `voice` (`../reply_timing.py`)
VoiceRecord = dict[str, object]

# Whatever one of the detector's steps returns
_Step = TypeVar("_Step")


# One voice the detector heard, and what Google made of it
@dataclass(slots=True)
class HeardVoice:
    serial   : int       # Its place among the chat's voices, from 0
    began_at : datetime  # When its first sample was captured (on the audio clock, as words are)
    known_at : datetime  # When the detector was sure of it (the chunk that settled it arrived)

    ended_at  : datetime | None = None   # When its last voiced window ended (None while it goes on)
    words_at  : datetime | None = None   # When Google's first new words since it began arrived (None until they do)
    has_words : bool            = False  # Google recognized words in it

    # When it ended, or now while it goes on
    def until(self, now: datetime) -> datetime:
        return now if (self.ended_at is None) else self.ended_at


# The model, loaded on first use and shared by every chat (each chat passes it its own state)
@cache
def _voice_model() -> onnxruntime.InferenceSession:
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    return onnxruntime.InferenceSession(str(VOICE_MODEL_PATH), sess_options=options, providers=["CPUExecutionProvider"])


# Run one of the detector's steps while it is on, and switch it off for good when one fails
def _watching(step: Callable[..., _Step]) -> Callable[..., _Step | None]:
    """
    The detector only watches, so a failure in it must never reach the chat (a
    frame handler that raises drops the connection). Every way into it comes
    through here: a specified fallback (`README.md`, "The voice detector").
    """
    @wraps(step)
    def guarded(detector: VoiceDetector, *args: object) -> _Step | None:
        if not detector.on: return None
        try: return step(detector, *args)
        except Exception:
            logger.exception(f"{VAD_MAIN} Voice detection failed, so it is off for the rest of this chat.{RESET}")
            detector.switch_off()
            return None
    return guarded


# ================================================================================
# Voice Detector
# ================================================================================
# Hear one chat's audio as it arrives, and keep what each reply's record is made from
class VoiceDetector:
    """
    A voice starts once `VOICE_START_WINDOWS` windows in a row are at least
    `VOICE_START_CHANCE` likely to hold one, and is dated from the first of them. It
    stops once `VOICE_STOP_WINDOWS` in a row are below `VOICE_STOP_CHANCE`, and ends
    where its last voiced window did, so a pause is measured from the silence itself.

    A voice has words when Google recognized some in it: a final's word ends in it,
    or an interim with new words reaches into it. One without counts as noise once
    Google has finalized past it, or `VOICE_WORDS_WAIT` after it stopped.

    NOTE: Everything runs on the chat's event loop, where every caller already is.
          The model takes about 0.1 ms a window, under 0.5% of one core a chat.
    """
    # Hear nothing yet, switched on outside a study session (the model loads with the first chat)
    def __init__(self, clock: AudioClock, *, study: bool, send: VoiceSend | None) -> None:
        self.on     = VOICE_IN_STUDY_SESSIONS or (not study)  # Listening (off in a study session, and for good once it fails)
        self._clock = clock                                   # Dates each sample, as it dates the words
        self._send  = send                                    # Sends the client each start and stop (None outside debug mode)

        # The voice going on now (None in a pause), and what starts or stops one
        self._voice  : HeardVoice | None = None
        self._serial = 0  # Voices so far
        self._first  = 0  # The first sample of the run of likely windows (in a pause)
        self._voiced = 0  # One past the voice's last voiced sample

        # What each reply's record is made from
        self._voices      : deque[HeardVoice]                     = deque(maxlen=VOICE_HISTORY_KEEP)
        self._signs       : deque[tuple[VoiceSignKind, datetime]] = deque(maxlen=VOICE_HISTORY_KEEP)  # Each sign of listening, and when it was given
        self._avatar      : deque[tuple[datetime,      datetime]] = deque(maxlen=VOICE_HISTORY_KEEP)  # Each stretch of the avatar's voice
        self._avatar_from : datetime | None                       = None                              # When the avatar's voice started, while it plays
        self._counted     : int                                   = -1                                # The last voice a record counted (as noise or not)

        # The model's state, the audio too short for a window yet, and the run toward a start or stop
        self._forget()
        self._load()

    # Load the shared model (once a process; a failure switches this chat's detector off)
    @_watching
    def _load(self) -> None:
        _voice_model()

    # Stop listening for good (the client's light goes out with any voice going on)
    def switch_off(self) -> None:
        if self._voice is not None: self._show(False)
        self.on, self._voice = False, None

    # --------------------------------------------------------------------------------
    # The User's Audio
    # --------------------------------------------------------------------------------
    # Hear one chunk speech recognition accepted (16-bit mono PCM from `first_sample`), a window at a time
    @_watching
    def hear(self, pcm: bytes, first_sample: int, received_at: datetime) -> None:
        samples       = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / VOICE_PCM_SCALE
        self._pending = np.concatenate((self._pending, samples))
        held_until    = first_sample + len(samples)  # One past the last sample held
        while len(self._pending) >= VOICE_WINDOW_SAMPLES:
            start         = held_until - len(self._pending)
            window        = self._pending[:VOICE_WINDOW_SAMPLES ]
            self._pending = self._pending[ VOICE_WINDOW_SAMPLES:]
            self._step(self._chance(window), start, received_at)

    # Listening paused: a voice going on stops there, and the model starts over when it resumes
    @_watching
    def pause(self) -> None:
        if self._voice is not None: self._stop()
        self._forget()

    # How likely one window is to hold a voice (the model's state carries on to the next window)
    def _chance(self, window: np.ndarray) -> float:
        heard               = np.concatenate((self._context, window))[np.newaxis]
        chance, self._state = _voice_model().run(["output", "stateN"], {"input": heard, "state": self._state, "sr": VOICE_MODEL_RATE})
        self._context       = window[-VOICE_CONTEXT_SAMPLES:]
        return float(chance[0, 0])

    # Take one window's chance: start a voice, keep one going, or stop it
    def _step(self, chance: float, start: int, received_at: datetime) -> None:
        end = start + VOICE_WINDOW_SAMPLES

        # In a pause: enough likely windows in a row start a voice, from the first of them
        if self._voice is None:
            self._run = (self._run + 1) if (chance >= VOICE_START_CHANCE) else 0
            if self._run ==                   1: self._first = start
            if self._run >= VOICE_START_WINDOWS: self._start(end, received_at)
            return

        # In a voice: a window at the stop level keeps it going, and enough below it in a row stop it
        if chance >= VOICE_STOP_CHANCE: self._quiet, self._voiced = 0, end
        else:                           self._quiet += 1
        if self._quiet >= VOICE_STOP_WINDOWS: self._stop()

    # A voice started at the run's first sample (`voiced`: one past the run's last)
    def _start(self, voiced: int, received_at: datetime) -> None:
        self._voice = HeardVoice(serial=self._serial, began_at=self._clock.time_at(self._first), known_at=received_at)
        self._voices.append(self._voice)
        self._serial += 1
        self._voiced, self._run, self._quiet = voiced, 0, 0
        self._show(True)

    # The voice stopped where its last voiced window ended
    def _stop(self) -> None:
        self._voice.ended_at = self._clock.time_at(self._voiced, end=True)
        self._voice          = None
        self._show(False)

    # Tell the client a voice started or stopped (debug mode only)
    def _show(self, voice: bool) -> None:
        if self._send is not None: fire_and_log(self._send({"type": "voice_activity", "data": {"voice": voice}}), name="voice::activity")

    # Start the model over: no state, no context, no audio held, and no run toward a start or stop
    def _forget(self) -> None:
        self._state   = np.zeros(VOICE_STATE_SHAPE,     dtype=np.float32)
        self._context = np.zeros(VOICE_CONTEXT_SAMPLES, dtype=np.float32)
        self._pending = np.zeros(0,                     dtype=np.float32)
        self._run     = 0  # Likely windows in a row (in a pause)
        self._quiet   = 0  # Unlikely windows in a row (in a voice)

    # --------------------------------------------------------------------------------
    # What Google, the Avatar, and Its Cues Did
    # --------------------------------------------------------------------------------
    # Google recognized new words, up to `speech.ended_at`: they came now for each voice begun by then
    # (the voices since the last such words), and the voice that moment falls in has words
    @_watching
    def note_interim(self, speech: InterimSpeech) -> None:
        now = datetime.now(timezone.utc)
        for voice in reversed(self._voices):
            if voice.words_at is not None:        break
            if voice.began_at <= speech.ended_at: voice.words_at = now
        self._mark_words(speech.ended_at, now)

    # Google's final words: the voice each one ended in had words
    @_watching
    def note_final(self, utterance: FinalUtterance) -> None:
        now = datetime.now(timezone.utc)
        for word in utterance.words: self._mark_words(word["end"], now)

    # The avatar's voice started or stopped (as the client's report of it arrived)
    @_watching
    def note_avatar(self, speaking: bool, at: datetime) -> None:
        if speaking:
            if self._avatar_from is None: self._avatar_from = at
        elif self._avatar_from is not None:
            self._avatar.append((self._avatar_from, at))
            self._avatar_from = None

    # The avatar gave a sign of listening (`harnesses/features/backchannels/cue.py`)
    @_watching
    def note_sign(self, kind: VoiceSignKind) -> None:
        self._signs.append((kind, datetime.now(timezone.utc)))

    # The voice a moment falls in had words
    def _mark_words(self, when: datetime, now: datetime) -> None:
        voice = self._voice_at(when, now)
        if voice is not None: voice.has_words = True

    # The voice a moment falls in, give or take `VOICE_WORD_SLACK` (the nearest; None if none is near)
    def _voice_at(self, when: datetime, now: datetime) -> HeardVoice | None:
        nearest, miss = None, VOICE_WORD_SLACK
        for voice in reversed(self._voices):
            # This voice, and every one before it, ended too long before
            if (voice.until(now) + VOICE_WORD_SLACK) < when: break

            off = max(voice.began_at - when, when - voice.until(now), timedelta(0))
            if off <= miss: nearest, miss = voice, off
        return nearest

    # --------------------------------------------------------------------------------
    # A Reply's Record
    # --------------------------------------------------------------------------------
    # What it heard of a reply's turn, as the reply is saved (`words`: the turn's, with their times)
    @_watching
    def heard_turn(self, words: list[dict[str, object]], final_at: datetime | None) -> VoiceRecord:
        """
        The turn runs from the voice its first word was said in to the voice its last
        word was. Noise is counted since the last record, voice by voice as each
        settles, so each voice is counted once: in the first record after it settled.
        """
        now    = datetime.now(timezone.utc)
        voices = [self._voice_at(word["end"], now) for word in words]
        heard  = [voice for voice in voices if voice is not None]
        last   = max(heard, key=attrgetter("serial"), default=None)
        for voice in heard: voice.has_words = True

        # A turn with no voice under its words (a text client's, or none at all) has only its counts
        record: VoiceRecord = {"heard_ms": None, "words_ms": None, "final_ms": None, "pauses": [], "signs": []}
        if last is not None: record.update(self._turn(min(heard, key=attrgetter("serial")), last, voices, final_at, now))
        record.update(self._count_noise(-1 if (last is None) else last.serial, now))
        record["no_voice"] = len(voices) - len(heard)

        self._log_turn(record)
        return record

    # When the detector and Google each heard the turn start, how soon Google's final came after it
    # stopped, the pauses between its voices, and the signs of listening given since it began
    def _turn(
        self,
        first    : HeardVoice,                # The voice its first word was said in
        last     : HeardVoice,                # The voice its last word was said in
        voices   : list[HeardVoice | None],   # Each of its words' voices, in order (None for a word with no voice)
        final_at : datetime | None,           # When Google's final of its last words arrived
        now      : datetime,                  # When its reply is being saved
    ) -> VoiceRecord:
        turn = [voice for voice in self._voices if first.serial <= voice.serial <= last.serial]
        return {
            "heard_ms" : _ms(first.began_at, first.known_at),
            "words_ms" : None if (first.words_at is None)                         else _ms(first.began_at, first.words_at),
            "final_ms" : None if ((last.ended_at is None) or (final_at is None)) else _ms(last.ended_at, final_at),

            # Each pause: when it began, how long it was, and how many of their words came before it
            "pauses" : [
                {"at_ms": _ms(first.began_at, before.ended_at), "ms": _ms(before.ended_at, after.began_at), "words": sum(1 for voice in voices if (voice is not None) and (voice.serial <= before.serial))}
                for before, after in zip(turn, turn[1:])
            ],

            # Each sign: what kind, when it was given, and how soon after it they talked
            "signs" : [
                {"kind": kind, "at_ms": _ms(first.began_at, at), "talk_ms": self._talk_after(at, now)}
                for kind, at in self._signs if (at >= first.began_at)
            ],
        }

    # Count the voices with no words since the last record, as far as each has settled
    # (`covered`: the last voice Google has finalized past, so any words of its have come)
    def _count_noise(self, covered: int, now: datetime) -> dict[str, int]:
        counts = {"noise": 0, "noise_over_avatar": 0}
        for voice in self._voices:
            if voice.serial <= self._counted: continue

            # One still going, or too recent for words to have come, waits for a later record (as do the rest)
            settled = (voice.ended_at is not None) and ((voice.serial <= covered) or ((now - voice.ended_at) >= VOICE_WORDS_WAIT))
            if not settled: break

            self._counted = voice.serial
            if not voice.has_words: counts["noise_over_avatar" if self._over_avatar(voice, now) else "noise"] += 1
        return counts

    # Whether a voice overlapped the avatar's (the stretch playing now included)
    def _over_avatar(self, voice: HeardVoice, now: datetime) -> bool:
        playing = [] if (self._avatar_from is None) else [(self._avatar_from, now)]
        return any((start < voice.until(now)) and (voice.began_at < end) for start, end in [*self._avatar, *playing])

    # How long after a moment their voice went on (negative: it already had; None: not by now)
    def _talk_after(self, at: datetime, now: datetime) -> int | None:
        for voice in self._voices:
            if voice.until(now) >= at: return _ms(at, voice.began_at)
        return None

    # One line on what it heard of a reply's turn (nothing when it heard nothing)
    def _log_turn(self, record: VoiceRecord) -> None:
        pauses = [pause["ms"] for pause in record["pauses"]]
        if (record["heard_ms"] is None) and not (record["noise"] or record["noise_over_avatar"] or record["no_voice"]): return
        logger.info(
            f"{VAD_MAIN} Heard their turn in {VAD_H}{_sec(record['heard_ms'])}{VAD_R} (Google's words: {_sec(record['words_ms'])}), "
            f"Google's final came {VAD_H}{_sec(record['final_ms'])}{VAD_R} after their voice; "
            f"{len(pauses)} pause(s), the longest {_sec(max(pauses, default=None))}; {len(record['signs'])} sign(s); "
            f"voices with no words: {record['noise']} (+{record['noise_over_avatar']} over the avatar); words with no voice: {record['no_voice']}.{RESET}"
        )


# --------------------------------------------------------------------------------
# Times
# --------------------------------------------------------------------------------
# Whole milliseconds from one moment to another
def _ms(start: datetime, end: datetime) -> int:
    return round((end - start).total_seconds() * 1_000)

# Milliseconds as seconds in a log line ("—" for none)
def _sec(ms: int | None) -> str:
    return "—" if (ms is None) else f"{ms / 1_000:.2f}s"
