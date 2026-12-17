"""
The audio clock: when each moment of the user's audio was captured.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_audio_clock`

Each test hands the clock chunks the way a browser's reach the backend (64 ms
each, a network trip after they were captured) and checks that it dates them by
when they were captured, whatever made some of them late: a chat still
connecting, a stalled network, a pause, or audio that never came. The last two
take a slow connect further: through the speech-to-text provider to the words it
stages, and through a whole chat connection to the recording it saves.

"""
from datetime      import datetime, timedelta, timezone
from pathlib       import Path
from types         import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import asyncio, base64, random, tempfile, unittest

from channels.db      import database_sync_to_async as db_s2a
from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator

from django.contrib.auth import get_user_model
from django.test         import TransactionTestCase, override_settings

# From this project
from chat_app.models                                       import Account, Profile, SessionAudio, UserSettings
from chat_app.services.db_services                         import ChatService
from chat_app.websocket.harnesses.languages                import CHAT_LANGUAGES
from chat_app.websocket.routing                            import websocket_urlpatterns
from chat_app.websocket.services.chatHelpers               import ChatHandler
from chat_app.websocket.services.speech.audio_clock        import AudioClock
from chat_app.websocket.services.speech.audio_recorder     import AUDIO_SAMPLE_RATE
from chat_app.websocket.services.speech.stt.speechProvider import SpeechToTextProvider

# Where the provider and its recognition API look up what these tests replace
STT_PROVIDER    = "chat_app.websocket.services.speech.stt.speechProvider"
RECOGNITION_API = "chat_app.websocket.services.speech.stt.recognition_api"

# The web app's chunk, and how long it lasts
CHUNK_SAMPLES = 1_024
CHUNK         = b"\x00\x00" * CHUNK_SAMPLES
CHUNK_SEC     = CHUNK_SAMPLES / AUDIO_SAMPLE_RATE

# When the first chunk's audio began, and how long each chunk takes to arrive
BEGAN_AT    = datetime(2026, 12, 16, 12, 0, 0, tzinfo=timezone.utc)
NETWORK_SEC = 0.03

# How long the whole chat below takes to connect, the longest its socket may take to answer, and how
# far off its recording's start may be on a busy machine (well under the connect time it used to be off by)
CONNECT_SEC        = 0.8
SOCKET_TIMEOUT_SEC = 10
START_WITHIN_SEC   = 0.2


# ================================================================================
# Audio Clock
# ================================================================================
class AudioClockTests(unittest.TestCase):
    # Hand over `seconds` of audio, captured from `start_sec` on (`handled`: turns an arrival into when it was handled)
    def play(self, clock: AudioClock, seconds: float, start_sec: float = 0.0, handled=lambda arrived: arrived) -> None:
        for i in range(round(seconds / CHUNK_SEC)):
            captured = start_sec + ((i + 1) * CHUNK_SEC)
            clock.note(CHUNK, BEGAN_AT + timedelta(seconds=handled(captured + NETWORK_SEC)))

    # Seconds from when the audio began to when the clock says a sample was captured (late by the network's trip)
    def seconds_at(self, clock: AudioClock, sample: int, *, end: bool = False) -> float:
        return (clock.time_at(sample, end=end) - BEGAN_AT).total_seconds() - NETWORK_SEC

    # A sample is dated by when it was captured, not by when its chunk arrived
    def test_audio_is_dated_from_when_it_was_captured(self) -> None:
        clock = AudioClock()
        self.play(clock, 10)
        for second in (0, 1, 5):
            with self.subTest(second): self.assertAlmostEqual(self.seconds_at(clock, second * AUDIO_SAMPLE_RATE), second, places=3)

    # Audio sent while the chat was still connecting is handled all at once, and is still dated by when it was captured
    def test_audio_that_waited_for_the_chat_to_connect_is_not_dated_late(self) -> None:
        clock = AudioClock()
        self.play(clock, 10, handled=lambda arrived: max(arrived, 3.9))
        for second in (0, 2, 8):
            with self.subTest(second): self.assertAlmostEqual(self.seconds_at(clock, second * AUDIO_SAMPLE_RATE), second, places=3)

    # A stalled network makes its chunks late, and neither they nor the ones after them are dated late
    def test_a_stalled_network_moves_nothing(self) -> None:
        clock = AudioClock()
        self.play(clock, 20, handled=lambda arrived: 10.0 if (8.0 < arrived < 10.0) else arrived)
        for second in (5, 9, 15):
            with self.subTest(second): self.assertAlmostEqual(self.seconds_at(clock, second * AUDIO_SAMPLE_RATE), second, places=3)

    # After a pause, or audio that never came, the audio is dated from when it went on
    # (what ended right before the gap still ended there)
    def test_audio_after_a_gap_is_dated_from_when_it_went_on(self) -> None:
        clock = AudioClock()
        self.play(clock, 6.4)
        self.play(clock, 6.4, start_sec=16.4)

        resumed = round(6.4 * AUDIO_SAMPLE_RATE)
        self.assertAlmostEqual(self.seconds_at(clock, resumed, end=True),                   6.4, places=3)
        self.assertAlmostEqual(self.seconds_at(clock, resumed),                            16.4, places=3)
        self.assertAlmostEqual(self.seconds_at(clock, resumed + (2 * AUDIO_SAMPLE_RATE)),  18.4, places=3)

    # However unsteady the network, nothing is dated after the chunk that carried it arrived
    def test_nothing_is_dated_after_it_arrived(self) -> None:
        clock, pick = AudioClock(), random.Random(7)
        handled     = 0.0
        for i in range(1_500):
            handled = max(handled, ((i + 1) * CHUNK_SEC) + NETWORK_SEC + pick.expovariate(1 / 0.12))
            arrived = BEGAN_AT + timedelta(seconds=handled)
            clock.note(CHUNK, arrived)
            self.assertLessEqual(clock.time_at(clock.samples, end=True), arrived)


# ================================================================================
# Words From a Chat That Was Slow to Connect
# ================================================================================
class SlowConnectTests(unittest.IsolatedAsyncioTestCase):
    # The words of a chat's first stream are dated by when they were said, however long its audio waited
    async def test_words_are_dated_from_when_they_were_said(self) -> None:
        stage = AsyncMock()
        for patcher in (
            patch.object(ChatHandler, "stage_and_schedule", new=stage),
            patch(f"{RECOGNITION_API}.speech.SpeechClient"),
            patch(f"{STT_PROVIDER}.handle_final"),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

        # One word, said 1.0 to 1.5 s into the audio
        word     = SimpleNamespace(word="hello", start_time=timedelta(seconds=1.0), end_time=timedelta(seconds=1.5))
        result   = SimpleNamespace(is_final=True, result_end_time=timedelta(seconds=1.5), alternatives=[SimpleNamespace(transcript="hello", words=[word])])
        consumer = type("WeakConsumer", (), {})()  # The provider only keeps a weakref to it
        provider = SpeechToTextProvider(consumer=consumer, loop=asyncio.get_running_loop(), language=CHAT_LANGUAGES["el-GR"], clock=AudioClock())
        self.addCleanup(provider.shutdown)

        # Google hears the whole stream, then returns the word
        def recognize(config: object, requests: object) -> object:
            for _ in requests: pass
            yield SimpleNamespace(results=[result])
        provider._api._client = SimpleNamespace(streaming_recognize=recognize)

        # 3.9 s of audio is handled at once as the chat finishes connecting, and the stream then ends
        connected_at = BEGAN_AT + timedelta(seconds=3.9 + NETWORK_SEC)
        with patch(f"{STT_PROVIDER}.datetime", Mock(now=Mock(return_value=connected_at))):
            for _ in range(round(3.9 / CHUNK_SEC)): provider.send_audio(CHUNK)
        await provider.create_audio_barrier().wait(timeout=2)

        said = stage.await_args.args[3][0]
        self.assertAlmostEqual((said["start"] - BEGAN_AT).total_seconds(), 1.0 + NETWORK_SEC, delta=CHUNK_SEC)
        self.assertAlmostEqual((said["end"]   - BEGAN_AT).total_seconds(), 1.5 + NETWORK_SEC, delta=CHUNK_SEC)


# ================================================================================
# A Chat Recording While It Connects
# ================================================================================
# A participant's web chat that takes a moment to connect, with Google and the avatar's sounds replaced
class ConnectingChatTests(TransactionTestCase):
    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(username="early_talker")
        profile   = Profile.objects.create(account=Account.objects.create(user=self.user, role="patient"), save_audio_by_default=True)
        UserSettings.objects.create(profile=profile)

        # The recording is saved in a folder of its own
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        storage = override_settings(
            SESSION_AUDIO_STORAGE       = "local",
            SESSION_AUDIO_LOCAL_ROOT    = Path(folder.name) / "stored",
            SESSION_AUDIO_TEMP_ROOT     = Path(folder.name) / "temporary",
            SESSION_AUDIO_OBJECT_PREFIX = "recordings",
        )
        storage.enable()
        self.addCleanup(storage.disable)

        # Making the avatar's sounds is what keeps the chat connecting, and Google hears everything and says nothing
        async def slow_sounds(words: dict[str, str], language: object) -> dict[str, object]:
            await asyncio.sleep(CONNECT_SEC)
            return {}
        google = Mock(return_value=SimpleNamespace(streaming_recognize=lambda config, requests: iter([None for _ in requests][:0])))
        for replacement in (
            patch("chat_app.websocket.harnesses.features.backchannels.cue.synthesize_sounds", new=slow_sounds),
            patch(f"{RECOGNITION_API}.speech.SpeechClient",   new=google),
            patch.object(ChatService, "close_session",        new=AsyncMock(return_value=None)),
            patch.object(ChatHandler, "request_harness_turn", new=Mock(return_value=None)),
        ):
            replacement.start()
            self.addCleanup(replacement.stop)

    # The recording starts when its first audio was captured, not when the chat finished connecting
    async def test_the_recording_starts_when_the_user_did(self) -> None:
        socket = WebsocketCommunicator(URLRouter(websocket_urlpatterns), "/ws/chat/")
        socket.scope.update({"user": self.user, "source": "webapp", "chat_type": "speech_elicitation", "condition": None, "variant": None, "avatar": "", "subtitles": "", "study_step": None})
        accepted, _ = await socket.connect(timeout=SOCKET_TIMEOUT_SEC)
        self.assertTrue(accepted)

        # The browser sends its microphone from here on, a chunk as each is captured
        started_at = datetime.now(timezone.utc)
        for _ in range(round((2 * CONNECT_SEC) / CHUNK_SEC)):
            await asyncio.sleep(CHUNK_SEC)
            await socket.send_json_to({"type": "audio_data", "data": base64.b64encode(CHUNK).decode("ascii")})
        await socket.receive_json_from(timeout=SOCKET_TIMEOUT_SEC)  # The setup: the chat has connected
        await asyncio.sleep(CHUNK_SEC)
        await socket.disconnect(timeout=SOCKET_TIMEOUT_SEC)

        recording = await db_s2a(SessionAudio.objects.get)()
        self.assertAlmostEqual((recording.started_at - started_at).total_seconds(), 0.0, delta=START_WITHIN_SEC)
