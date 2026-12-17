"""
The voice detector: when a voice starts and stops, and what each reply saves of it.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_voice_activity`

A stand-in model gives each 32 ms window a set chance of holding a voice, so each
test says exactly what the detector hears. The audio clock dates the chunks as
the web app's arrive (64 ms each, a network trip after they were captured), and
Google's words, the avatar's voice, and the signs of listening reach the
detector as a chat would tell it. The last tests run the real model, and the
audio path of a chat whose detector fails.

"""
from collections   import deque
from datetime      import datetime, timedelta, timezone
from itertools     import chain, repeat
from types         import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import asyncio, base64, unittest

import numpy as np

# From this project
from chat_app.websocket.consumers.processing.audio     import ingest_audio_payload
from chat_app.websocket.harnesses.base                 import FinalUtterance, InterimSpeech
from chat_app.websocket.services.speech.audio_clock    import AudioClock
from chat_app.websocket.services.speech.audio_recorder import AUDIO_SAMPLE_RATE
from chat_app.websocket.services.speech.voice_activity import VOICE_WINDOW_SAMPLES, VoiceDetector

# Where the detector looks up what these tests replace
VOICE = "chat_app.websocket.services.speech.voice_activity"

# The web app's chunk (two of the model's windows), silent and loud, and how long a window lasts
CHUNK_SAMPLES = 1_024
CHUNK         = b"\x00\x00" * CHUNK_SAMPLES
LOUD_CHUNK    = np.full(CHUNK_SAMPLES, 8_000, dtype="<i2").tobytes()
CHUNK_SEC     = CHUNK_SAMPLES / AUDIO_SAMPLE_RATE
WINDOW_SEC    = VOICE_WINDOW_SAMPLES / AUDIO_SAMPLE_RATE

# The model's input: the end of the window before, then the window
CONTEXT_SAMPLES = 64

# When the first chunk's audio began, and how long each chunk takes to arrive
BEGAN_AT    = datetime(2026, 12, 16, 12, 0, 0, tzinfo=timezone.utc)
NETWORK_SEC = 0.03

# The chances of a voice the stand-in model gives a window in quiet and in a voice
QUIET, VOICE_HEARD = 0.1, 0.9


# --------------------------------------------------------------------------------
# Test Doubles
# --------------------------------------------------------------------------------
# A model that gives each window the next chance in its script (then quiet), and keeps its input
class ScriptedModel:
    def __init__(self, chances: list[float]) -> None:
        self.chances = chain(chances, repeat(QUIET))
        self.fed     : list[dict[str, np.ndarray]] = []

    # One window's chance, and a state that changes with each window (so a fresh one shows)
    def run(self, names: list[str], feeds: dict[str, np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
        self.fed.append(feeds)
        return np.array([[next(self.chances)]], dtype=np.float32), feeds["state"] + 1

# A model that fails on its fifth window
class FailingModel(ScriptedModel):
    def run(self, names: list[str], feeds: dict[str, np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
        if len(self.fed) == 4: raise RuntimeError("the model broke")
        return super().run(names, feeds)

# Windows in a script: `count` of them at one chance
def windows(chance: float, count: int) -> list[float]:
    return [chance] * count

# A moment so many seconds into the audio, on the backend's clock (a network trip after its capture)
def moment(seconds: float) -> datetime:
    return BEGAN_AT + timedelta(seconds=seconds + NETWORK_SEC)

# A word Google said ended so many seconds into the audio
def word(text: str, ends_sec: float) -> dict[str, object]:
    return {"word": text, "start": moment(ends_sec - 0.2), "end": moment(ends_sec)}

# Let the frames started in the background go out
async def settle() -> None:
    for _ in range(3): await asyncio.sleep(0)


# ================================================================================
# A Detector Hearing a Script
# ================================================================================
class DetectorTestCase(unittest.IsolatedAsyncioTestCase):
    # A detector whose model hears `chances` (its debug frames go to `self.send`), and its audio clock
    def hear_script(self, chances: list[float], model: type[ScriptedModel] = ScriptedModel, *, study: bool = False, debug: bool = True) -> VoiceDetector:
        self.model, self.clock, self.send = model(chances), AudioClock(), AsyncMock()
        self.now_sec, self.played = 0.0, 0
        for replacement in (
            patch(f"{VOICE}._voice_model", return_value=self.model),
            patch(f"{VOICE}.datetime",     new=Mock(now=Mock(side_effect=lambda tz: moment(self.now_sec)))),
        ):
            replacement.start()
            self.addCleanup(replacement.stop)
        self.detector = VoiceDetector(self.clock, study=study, send=(self.send if debug else None))
        return self.detector

    # Play `seconds` more audio, each chunk arriving a network trip after its last sample was captured
    def play(self, seconds: float, chunk: bytes = CHUNK) -> None:
        for _ in range(round(seconds / CHUNK_SEC)):
            self.played += 1
            arrived = moment(self.played * CHUNK_SEC)
            self.detector.hear(chunk, self.clock.note(chunk, arrived), arrived)

    # Each voice start (True) and stop (False) the client was sent
    async def shown(self) -> list[bool]:
        await settle()
        return [call.args[0]["data"]["voice"] for call in self.send.await_args_list]


# --------------------------------------------------------------------------------
# Starting and Stopping
# --------------------------------------------------------------------------------
class VoiceTests(DetectorTestCase):
    # Three likely windows in a row start a voice, dated from the first of them, and a long enough dip
    # stops it where its last voiced window ended (two likely windows, or nine quiet ones, change nothing)
    async def test_a_voice_starts_and_stops_by_its_runs_of_windows(self) -> None:
        self.hear_script(
            windows(QUIET, 4)  + windows(VOICE_HEARD, 2) + windows(QUIET, 4) +   # A blip too short to start a voice
            windows(VOICE_HEARD, 30) + windows(QUIET, 9) +                       # A voice from 0.32 s, then a dip too short to stop it
            windows(VOICE_HEARD, 2)  + windows(QUIET, 10)                        # ...on until 1.632 s, then quiet long enough
        )
        self.play(2.56)
        self.assertEqual(await self.shown(), [True, False])

        # Its third likely window arrived with the 7th chunk, and Google's final came 0.6 s after its end
        self.now_sec = 2.56
        record = self.detector.heard_turn([word("hello", 1.0)], moment(1.632 + 0.6))
        self.assertEqual(record["heard_ms"], round(1_000 * ((7 * CHUNK_SEC) - (10 * WINDOW_SEC))))
        self.assertEqual(record["final_ms"], 600)
        self.assertEqual((record["pauses"], record["no_voice"]), ([], 0))

    # Outside debug mode the client is told nothing
    async def test_only_a_debug_client_sees_the_voices(self) -> None:
        self.hear_script(windows(VOICE_HEARD, 10) + windows(QUIET, 10), debug=False)
        self.play(1.28)
        self.assertEqual(await self.shown(), [])

    # A listening pause stops the voice where its audio stopped, and the model starts over after it
    # (no state, and no context from the audio before the pause)
    async def test_a_listening_pause_stops_the_voice_and_starts_the_model_over(self) -> None:
        self.hear_script(windows(VOICE_HEARD, 20))
        self.play(0.64, LOUD_CHUNK)
        self.detector.pause()
        self.assertEqual(await self.shown(), [True, False])

        self.play(0.064, LOUD_CHUNK)
        resumed = self.model.fed[-2]
        self.assertFalse(resumed["state"].any() or resumed["input"][0, :CONTEXT_SAMPLES].any())
        self.assertTrue(self.model.fed[-1]["state"].any() and self.model.fed[-1]["input"][0, :CONTEXT_SAMPLES].all())


# --------------------------------------------------------------------------------
# A Reply's Record
# --------------------------------------------------------------------------------
class TurnRecordTests(DetectorTestCase):
    # Two voices with a pause between them: 0.32 to 0.96 s, and 1.6 to 2.56 s
    async def asyncSetUp(self) -> None:
        self.hear_script(windows(QUIET, 10) + windows(VOICE_HEARD, 20) + windows(QUIET, 20) + windows(VOICE_HEARD, 30))
        self.play(3.2)

    # How soon the detector and Google heard the turn start, how soon the final came, and its pause
    async def test_the_record_compares_the_voice_with_googles_words(self) -> None:
        # Google's first words of it arrive 0.85 s in, recognized up to 0.7 s
        self.now_sec = 0.85
        self.detector.note_interim(InterimSpeech(text="go", new_speech=True, stability=0.9, ended_at=moment(0.7)))

        # The reply is saved at 3.2 s, after the final came at 3.1 s
        self.now_sec = 3.2
        record = self.detector.heard_turn([word("go", 0.6), word("left", 0.9), word("then", 2.0), word("up", 2.5)], moment(3.1))
        self.assertEqual(record["words_ms"], 530)
        self.assertEqual(record["final_ms"], 540)
        self.assertEqual(record["pauses"], [{"at_ms": 640, "ms": 640, "words": 2}])
        self.assertEqual(record["no_voice"], 0)

    # Each sign of listening says how soon after it they talked: later, already, or not by the reply
    async def test_each_sign_says_how_soon_they_talked_after_it(self) -> None:
        for kind, at_sec in (("pause", 1.3), ("pause", 2.0), ("held", 2.9)):
            self.now_sec = at_sec
            self.detector.note_sign(kind)

        self.now_sec = 3.2
        record = self.detector.heard_turn([word("go", 0.9), word("up", 2.5)], moment(3.1))
        self.assertEqual(record["signs"], [
            {"kind": "pause", "at_ms": 980,   "talk_ms": 300 },
            {"kind": "pause", "at_ms": 1_680, "talk_ms": -400},
            {"kind": "held",  "at_ms": 2_580, "talk_ms": None},
        ])

    # A word ending mid-pause has no voice under it, and a turn of such words has no times
    async def test_words_with_no_voice_are_counted(self) -> None:
        self.now_sec = 3.2
        record = self.detector.heard_turn([word("go", 0.9), word("um", 1.28)], moment(3.1))
        self.assertEqual(record["no_voice"], 1)

        record = self.detector.heard_turn([word("um", 1.28)], moment(3.1))
        self.assertEqual((record["heard_ms"], record["pauses"], record["no_voice"]), (None, [], 1))


# --------------------------------------------------------------------------------
# Voices With No Words
# --------------------------------------------------------------------------------
class NoiseTests(DetectorTestCase):
    # A wordless voice (0.32 to 0.64 s), the turn (2.24 to 3.2 s), then another (3.84 to 4.16 s)
    async def asyncSetUp(self) -> None:
        self.hear_script(
            windows(QUIET, 10) + windows(VOICE_HEARD, 10) + windows(QUIET, 50) +
            windows(VOICE_HEARD, 30) + windows(QUIET, 20) + windows(VOICE_HEARD, 10)
        )
        self.play(4.48)

    # Each one is counted once it has settled, in the first record after that, and never again
    async def test_a_voice_with_no_words_counts_once_it_has_settled(self) -> None:
        turn = [word("left", 3.0)]
        self.now_sec = 4.48
        self.assertEqual(self.counts(turn), (1, 0))

        # The one after the turn has had time for its words, and Google found none
        self.now_sec = 7.5
        self.assertEqual(self.counts([]), (1, 0))
        self.assertEqual(self.counts([]), (0, 0))

    # Google's words, in a final or an interim, keep a voice from counting
    async def test_a_voice_google_heard_words_in_is_not_noise(self) -> None:
        self.detector.note_final(FinalUtterance(text="yes", words=(word("yes", 0.6),)))
        self.detector.note_interim(InterimSpeech(text="no", new_speech=True, stability=0.9, ended_at=moment(4.0)))
        self.now_sec = 7.5
        self.assertEqual(self.counts([word("left", 3.0)]), (0, 0))

    # A voice heard while the avatar's voice played is told apart (the stretch still playing counts too)
    async def test_a_voice_over_the_avatar_is_told_apart(self) -> None:
        self.detector.note_avatar(True,  moment(0.1))
        self.detector.note_avatar(False, moment(0.5))
        self.detector.note_avatar(True,  moment(3.9))
        self.now_sec = 7.5
        self.assertEqual(self.counts([word("left", 3.0)]), (0, 2))

    # The noise counts in a record: in quiet, and over the avatar
    def counts(self, words: list[dict[str, object]]) -> tuple[int, int]:
        record = self.detector.heard_turn(words, moment(3.5))
        return record["noise"], record["noise_over_avatar"]


# --------------------------------------------------------------------------------
# Off, and Failing
# --------------------------------------------------------------------------------
class SwitchedOffTests(DetectorTestCase):
    # A study session's chat runs without it: it hears nothing and keeps nothing
    async def test_a_study_sessions_chat_runs_without_it(self) -> None:
        self.hear_script(windows(VOICE_HEARD, 20), study=True)
        self.play(0.64)
        self.assertFalse(self.detector.on)
        self.assertEqual((self.model.fed, await self.shown()), ([], []))
        self.assertIsNone(self.detector.heard_turn([word("hi", 0.5)], moment(1.0)))

    # A failure is logged once and switches it off for the rest of the chat (a voice shown ends with it)
    async def test_a_failure_switches_it_off_for_the_rest_of_the_chat(self) -> None:
        self.hear_script(windows(VOICE_HEARD, 8), model=FailingModel)
        with self.assertLogs(VOICE, level="ERROR") as logged:
            self.play(0.32)
            self.detector.note_sign("pause")
            self.play(0.32)
        self.assertEqual(len(logged.records), 1)
        self.assertFalse(self.detector.on)
        self.assertEqual(len(self.model.fed), 4)
        self.assertEqual(await self.shown(), [True, False])
        self.assertIsNone(self.detector.heard_turn([], None))

    # The chat's audio still reaches speech recognition, the recording, and the biomarkers when it fails
    async def test_the_chat_hears_on_when_it_fails(self) -> None:
        self.hear_script([], model=FailingModel)
        consumer = SimpleNamespace(
            audio_clock    = self.clock,
            stt_provider   = Mock(send_audio=Mock(side_effect=lambda pcm: self.clock.note(pcm, datetime.now(timezone.utc)) >= 0)),
            audio_recorder = Mock(),
            voice_detector = self.detector,
            _audio_chunks  = deque(),
        )
        frame = {"type": "audio_data", "data": base64.b64encode(CHUNK).decode("ascii")}
        with self.assertLogs(VOICE, level="ERROR"):
            for _ in range(3): await ingest_audio_payload(consumer, frame)

        self.assertEqual(consumer.audio_recorder.write_user_audio.call_count, 3)
        self.assertEqual(len(consumer._audio_chunks), 3)
        self.assertFalse(self.detector.on)


# ================================================================================
# The Real Model
# ================================================================================
class InstalledModelTests(unittest.IsolatedAsyncioTestCase):
    # The model the package installs loads and runs, and hears no voice in silence
    async def test_the_installed_model_hears_no_voice_in_silence(self) -> None:
        clock, send = AudioClock(), AsyncMock()
        detector    = VoiceDetector(clock, study=False, send=send)
        for chunk in range(1, 32):
            arrived = moment(chunk * CHUNK_SEC)
            detector.hear(CHUNK, clock.note(CHUNK, arrived), arrived)

        await settle()
        self.assertTrue(detector.on)
        send.assert_not_awaited()
