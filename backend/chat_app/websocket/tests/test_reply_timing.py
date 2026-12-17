"""
Reply timing: the steps timed inside a reply, and the record saved and sent with it.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_reply_timing`

A reply attempt collects the steps timed inside it (model calls and holds), from
whichever task they run in, and its record tells each stage apart: Google
finishing the words, what the reply then waited for, working it out, and what
came after. The pipeline saves the record with the reply, with what the voice
detector heard of the turn, and sends it to the listeners, and to a client in
debug mode. The client's report that the reply's audio started adds the delay
the user heard, timed to when the report arrived, and the record is saved and
sent again.

"""
from datetime      import datetime, timedelta, timezone
from types         import SimpleNamespace
from typing        import Callable
from unittest.mock import AsyncMock, Mock, patch

import asyncio, unittest

from pydantic import BaseModel

# From this project
from chat_app.services.llm.structured_api               import StructuredAPI
from chat_app.services.step_timing                      import TimedStep, collect_steps, timed_step
from chat_app.websocket.consumers.processing.playback   import handle_playback_event
from chat_app.websocket.harnesses.base                  import ChatHarness, ResponseOutcome, TurnAttempt
from chat_app.websocket.harnesses.languages             import CHAT_LANGUAGES
from chat_app.websocket.services.chatHelpers            import ChatHandler
from chat_app.websocket.services.chat_state             import StagedUtteranceBuffer
from chat_app.websocket.services.reply_timing           import REPLY_TIMING_KEEP, REPLY_TIMING_VERSION, ReplyTiming, finish_reply_timing, start_reply_timing, track_reply_timing

# Where the pipeline, the playback reports, and the timing look up what these tests replace
HELPERS  = "chat_app.websocket.services.chatHelpers"
PLAYBACK = "chat_app.websocket.consumers.processing.playback"
TIMING   = "chat_app.websocket.services.reply_timing"

# The language every stand-in chat here runs in
ENGLISH = CHAT_LANGUAGES["en-US"]

# The IDs the stand-in commit gives the user's turn and the reply
USER_ID, REPLY_ID = 1, 2


# A model call's structured answer
class Answer(BaseModel):
    text : str = "Okay."


# --------------------------------------------------------------------------------
# Test Doubles
# --------------------------------------------------------------------------------
# A chat type with one shared feature, whose reply makes one timed model call
class TimedHarness(ChatHarness):
    NAME = "timed"

    # Its signs of listening, switched on
    def __init__(self, consumer: SimpleNamespace) -> None:
        super().__init__(consumer, condition="", variant="", language=ENGLISH)
        self.features = {"backchannels": SimpleNamespace(on=True)}

    # Reply after one model call
    async def generate(self, attempt: TurnAttempt) -> ResponseOutcome:
        with timed_step("reply"): await asyncio.sleep(0)
        return ResponseOutcome(message="Okay, to the left.")

# A web connection with the fields the reply pipeline and the timing read
def make_consumer(*, debug_mode: bool) -> SimpleNamespace:
    consumer = SimpleNamespace(
        session_id                = 9,
        context_buffer            = [],
        use_backend_STT           = True,
        use_backend_TTS           = True,
        response_mode             = "automatic",
        last_response             = None,
        streaming_active          = True,
        run_biomarkers            = False,
        debug_mode                = debug_mode,
        language                  = ENGLISH,
        idle                      = Mock(),
        voice_detector            = Mock(heard_turn=Mock(return_value=None)),
        send                      = AsyncMock(),
        send_json                 = AsyncMock(),
        _broadcast_monitor        = AsyncMock(),
        _reply_timings            = {},
        _sent_replies             = {},
        _cut_off_pending          = None,
        _cut_off                  = None,
        _avatar_quiet_at          = None,
        _tts_streaming            = False,
        _close_scheduled          = False,
        _staged_utterances        = StagedUtteranceBuffer(),
        _stt_progress_revision    = 0,
        _pending_response_task    = None,
        _pending_response_trigger = None,
        _manual_response_task     = None,
        _reply_now_task           = None,
        _stage_lock               = asyncio.Lock(),
        _response_lock            = asyncio.Lock(),
    )
    consumer.harness = TimedHarness(consumer)
    return consumer

# Stage the user's turn, whose last word ended a second ago (its final arrived `final_sec_ago`, and its reply waited for `held_for`)
def stage_turn(consumer: SimpleNamespace, *, final_sec_ago: float = 0.0, held_for: str = "") -> None:
    now   = datetime.now(timezone.utc)
    words = [
        {"word": "go",   "start": now - timedelta(seconds=1.6), "end": now - timedelta(seconds=1.4)},
        {"word": "left", "start": now - timedelta(seconds=1.3), "end": now - timedelta(seconds=1.0)},
    ]
    consumer._staged_utterances.append(text="go left", words=words, timestamp=now.timestamp() - final_sec_ago, held_for=held_for)

# One attempt's timing, for the parts of a record a test doesn't look at
def make_timing(**fields: object) -> ReplyTiming:
    now = datetime.now(timezone.utc)
    return ReplyTiming(**{
        "started": 0.0, "started_at": now, "speech_end": None, "final_at": None, "wait_for": "",
        "trigger": "automatic", "dropped": 0, "features": {}, "prop": "", **fields,
    })

# Speech whose first sentence took a quarter of a second
async def quick_tts(text: str, send: AsyncMock, response_id: int, language: object, on_first_audio: Callable[[float], None], on_piece: Callable[..., None]) -> None:
    on_first_audio(0.25)

# The `reply_timing` frames one sender was handed, in order
def timing_frames(sender: AsyncMock) -> list[dict]:
    return [call.args[0] for call in sender.await_args_list if call.args[0]["type"] == "reply_timing"]

# Let the frames started in the background go out
async def settle() -> None:
    for _ in range(3): await asyncio.sleep(0)


# ================================================================================
# Timed Steps
# ================================================================================
class StepTimingTests(unittest.IsolatedAsyncioTestCase):
    # Steps from the attempt's own task and from a task it starts are both collected; one outside an attempt is not
    async def test_steps_from_the_attempt_and_its_tasks_are_collected(self) -> None:
        async def check() -> None:
            with timed_step("check"): await asyncio.sleep(0)

        with timed_step("before"): pass
        with collect_steps() as steps:
            async with asyncio.TaskGroup() as group:
                group.create_task(check())
                with timed_step("reply"): await asyncio.sleep(0)
            with timed_step("hold", "hold"): await asyncio.sleep(0)
        with timed_step("after"): pass

        self.assertEqual(sorted((step.label, step.kind) for step in steps), [("check", "call"), ("hold", "hold"), ("reply", "call")])
        self.assertTrue(all(step.ended >= step.started for step in steps))

    # A step that fails is timed too (the reply still waited for it)
    def test_a_failed_step_is_still_timed(self) -> None:
        with collect_steps() as steps:
            with self.assertRaises(RuntimeError):
                with timed_step("reply"): raise RuntimeError("no answer")

        self.assertEqual([step.label for step in steps], ["reply"])

    # The LLM client times each call under its label, a failed one included
    async def test_each_model_call_is_a_step_of_the_reply(self) -> None:
        api    = StructuredAPI(timeout_sec=1.0, max_retries=0, retry_delay_sec=0.0)
        create = AsyncMock(side_effect=[Answer(), RuntimeError("the endpoint is down")])

        with patch.object(api, "client", SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))), collect_steps() as steps:
            await api._request(label="reply", response_model=Answer, messages=[], temperature=0.0, language=ENGLISH)
            with self.assertRaises(RuntimeError), self.assertLogs("chat_app.services.llm.structured_api", level="WARNING"):
                await api._request(label="check", response_model=Answer, messages=[], temperature=0.0, language=ENGLISH)

        self.assertEqual([(step.label, step.kind) for step in steps], [("reply", "call"), ("check", "call")])


# ================================================================================
# The Record
# ================================================================================
class ReplyTimingRecordTests(unittest.TestCase):
    # Every stage counts from the attempt's start, the holds add up, and the features and the prop's level stay as they were
    def test_the_record_counts_from_the_attempts_start(self) -> None:
        started_at = datetime(2026, 11, 19, 12, 0, 0, tzinfo=timezone.utc)
        timing     = make_timing(
            started    = 100.0,
            started_at = started_at,
            speech_end = started_at - timedelta(seconds=0.6),
            final_at   = started_at - timedelta(seconds=0.05),
            features   = {"turn_end": True},
            prop       = "shown",
        )
        timing.steps       = (TimedStep("check", "call", 100.01, 100.61), TimedStep("reply", "call", 100.01, 101.41), TimedStep("hold", "hold", 100.62, 103.12))
        timing.generate_ms = 3_150
        timing.save_ms     = 30
        timing.note_tts(0.42)

        self.assertEqual(timing.record(), {
            "version"         : REPLY_TIMING_VERSION,
            "stt_ms"          : 600,
            "final_ms"        : 550,
            "wait_ms"         : 50,
            "wait_for"        : "",
            "trigger"         : "automatic",
            "dropped"         : 0,
            "generate_ms"     : 3_150,
            "calls"           : [{"label": "check", "at_ms": 10, "ms": 600}, {"label": "reply", "at_ms": 10, "ms": 1_400}],
            "hold_ms"         : 2_500,
            "save_ms"         : 30,
            "tts_ms"          : 420,
            "avatar_until_ms" : None,
            "delay_ms"        : None,
            "voice"           : None,
            "features"        : {"turn_end": True},
            "prop"            : "shown",
        })

    # A turn without word timings (a text client, or a harness turn with nothing staged) has no transcript time, and no delay
    def test_a_turn_without_word_timings_has_no_transcript_time(self) -> None:
        timing = make_timing()
        timing.heard(datetime.now(timezone.utc), None)
        record = timing.record()
        self.assertEqual([record[name] for name in ("stt_ms", "final_ms", "wait_ms", "hold_ms", "delay_ms")], [None] * 5)
        self.assertEqual(record["calls"], [])

    # When the user spoke over the avatar, the record says how long it went on talking (and nothing when it had already stopped)
    def test_the_avatar_still_talking_is_told_apart_from_the_silence(self) -> None:
        spoke_until = datetime(2026, 12, 16, 12, 0, 0, tzinfo=timezone.utc)
        for quiet_after_sec, avatar_until_ms in ((5.2, 5_200), (-1.0, None), (None, None)):
            with self.subTest(quiet_after_sec):
                timing = make_timing(speech_end=spoke_until, final_at=spoke_until + timedelta(seconds=1))
                timing.heard(spoke_until + timedelta(seconds=8), None if (quiet_after_sec is None) else spoke_until + timedelta(seconds=quiet_after_sec))
                self.assertEqual((timing.record()["delay_ms"], timing.record()["avatar_until_ms"]), (8_000, avatar_until_ms))


# ================================================================================
# Waiting
# ================================================================================
class ReplyWaitTests(unittest.IsolatedAsyncioTestCase):
    # The time after the final counts as waiting, with what the reply waited for, and never as recognition
    async def test_waiting_is_told_apart_from_recognition(self) -> None:
        for held_for in ("avatar", "paused", "manual"):
            with self.subTest(held_for):
                consumer = make_consumer(debug_mode=False)
                stage_turn(consumer, final_sec_ago=0.4, held_for=held_for)
                record = start_reply_timing(consumer, consumer._staged_utterances.snapshot(), "automatic", cut_off_wait=False).record()
                self.assertAlmostEqual(record["final_ms"],   600, delta=20)
                self.assertAlmostEqual(record["wait_ms"],    400, delta=20)
                self.assertAlmostEqual(record["stt_ms"],   1_000, delta=20)
                self.assertEqual(record["wait_for"], held_for)

    # A reply that waited for a cut-off report says so, unless its words were waiting for something else already
    async def test_a_cut_off_reports_wait_is_named(self) -> None:
        for held_for, wait_for in (("", "cut_off"), ("avatar", "avatar")):
            with self.subTest(held_for):
                consumer = make_consumer(debug_mode=False)
                stage_turn(consumer, held_for=held_for)
                self.assertEqual(start_reply_timing(consumer, consumer._staged_utterances.snapshot(), "automatic", cut_off_wait=True).record()["wait_for"], wait_for)

    # What each finished utterance's reply waits for: the avatar, the resume, a request in manual mode, or nothing
    async def test_staged_words_know_what_their_reply_waits_for(self) -> None:
        cases = (
            ("hold",  {},                           "avatar"),
            ("reply", {"streaming_active": False},  "paused"),
            ("reply", {"response_mode": "manual"},  "manual"),
            ("reply", {},                           ""),
        )
        for route, state, held_for in cases:
            with self.subTest(route=route, **state):
                consumer = make_consumer(debug_mode=False)
                consumer.harness.route_speech = lambda text, route=route: route
                for name, value in state.items(): setattr(consumer, name, value)

                with patch.object(ChatHandler, "_execute_response", new=AsyncMock()):
                    await ChatHandler.stage_and_schedule(consumer, "go left", 1_234.5, None)
                staged = consumer._staged_utterances.snapshot()[0]
                self.assertEqual((staged.held_for, staged.timestamp), (held_for, 1_234.5))


# ================================================================================
# Saved and Sent
# ================================================================================
class ReplyTimingPipelineTests(unittest.IsolatedAsyncioTestCase):
    # Replace the exchange's database writes (its words' too) and the reply's speech
    def setUp(self) -> None:
        saved   = (SimpleNamespace(id=USER_ID), SimpleNamespace(id=REPLY_ID))
        patches = {
            "exchange" : patch(f"{HELPERS}.commit_chat_exchange",      new=AsyncMock(return_value=saved)),
            "words"    : patch(f"{HELPERS}.db_s2a",                    new=lambda function: AsyncMock()),
            "tts"      : patch(f"{HELPERS}.synthesize_and_stream_tts", new=quick_tts),
        }
        self.mocks = {name: started.start() for name, started in patches.items()}
        for started in patches.values(): self.addCleanup(started.stop)

    # The reply is saved with its timing so far, which goes to the listeners but not to a client outside debug mode
    async def test_a_saved_reply_carries_its_timing(self) -> None:
        consumer = make_consumer(debug_mode=False)
        stage_turn(consumer)

        await ChatHandler._execute_response(consumer)
        await settle()

        saved = self.mocks["exchange"].await_args.kwargs["timing"]
        self.assertEqual([call["label"] for call in saved["calls"]], ["reply"])
        self.assertGreaterEqual(saved["final_ms"], 1_000)
        self.assertGreaterEqual(saved["wait_ms"], 0)
        self.assertGreaterEqual(saved["generate_ms"], 0)
        self.assertEqual((saved["hold_ms"], saved["save_ms"], saved["tts_ms"], saved["delay_ms"]), (None, None, None, None))
        self.assertEqual(saved["features"], {"backchannels": True})
        self.assertEqual(timing_frames(consumer._broadcast_monitor), [{"type": "reply_timing", "data": {"response_id": REPLY_ID, **saved}}])
        consumer.send_json.assert_not_awaited()

    # The record keeps what the voice detector heard of the turn (from its words and final) as it is saved
    async def test_a_saved_reply_carries_what_the_voice_detector_heard(self) -> None:
        consumer = make_consumer(debug_mode=False)
        stage_turn(consumer, final_sec_ago=0.4)
        staged = consumer._staged_utterances.snapshot()[0]
        heard  = {"heard_ms": 110, "words_ms": 580, "final_ms": 840, "pauses": [], "signs": [], "noise": 0, "noise_over_avatar": 0, "no_voice": 0}
        consumer.voice_detector.heard_turn.return_value = heard

        await ChatHandler._execute_response(consumer)
        consumer.voice_detector.heard_turn.assert_called_once_with(list(staged.words), datetime.fromtimestamp(staged.timestamp, timezone.utc))
        self.assertEqual(self.mocks["exchange"].await_args.kwargs["timing"]["voice"], heard)

    # In debug mode the client gets it too, and its report that the audio started adds the delay it heard (once)
    async def test_a_debug_client_gets_the_timing_and_then_the_delay_it_heard(self) -> None:
        consumer = make_consumer(debug_mode=True)
        stage_turn(consumer)
        await ChatHandler._execute_response(consumer)
        await settle()

        save = AsyncMock()
        with patch(f"{TIMING}.db_s2a", new=lambda function: save):
            await finish_reply_timing(consumer, REPLY_ID, datetime.now(timezone.utc))
            await finish_reply_timing(consumer, REPLY_ID, datetime.now(timezone.utc))

        first, done = timing_frames(consumer.send_json)
        self.assertEqual((first["data"]["save_ms"], first["data"]["tts_ms"], first["data"]["delay_ms"]), (None, None, None))
        self.assertGreaterEqual(done["data"]["save_ms"], 0)
        self.assertEqual(done["data"]["tts_ms"], 250)
        self.assertGreaterEqual(done["data"]["delay_ms"], 1_000)
        save.assert_awaited_once_with(9, REPLY_ID, {key: value for key, value in done["data"].items() if key != "response_id"})
        self.assertEqual(timing_frames(consumer._broadcast_monitor), [first, done])

    # The client's report is timed when it arrives, so a save that waits for the database
    # makes neither the message's start nor the delay late
    async def test_a_playback_report_is_timed_when_it_arrives(self) -> None:
        consumer = make_consumer(debug_mode=True)
        stage_turn(consumer)
        await ChatHandler._execute_response(consumer)
        await settle()

        # The report arrives three seconds after the user's last word
        arrived = consumer._reply_timings[REPLY_ID].speech_end + timedelta(seconds=3)
        save    = AsyncMock(return_value=True)
        with patch(f"{PLAYBACK}.datetime", new=Mock(now=Mock(return_value=arrived))), patch(f"{PLAYBACK}.db_s2a", new=lambda function: save), patch(f"{TIMING}.db_s2a", new=lambda function: AsyncMock()):
            await handle_playback_event(consumer, {"type": "tts_playback", "data": {"responseId": REPLY_ID, "state": "started"}})
            await settle()

        save.assert_awaited_once_with(9, REPLY_ID, "started", arrived)
        self.assertEqual(timing_frames(consumer.send_json)[-1]["data"]["delay_ms"], 3_000)
        consumer.voice_detector.note_avatar.assert_called_once_with(True, arrived)

    # A reply dropped because the user went on is counted by the reply that does answer them, and the count then starts over
    async def test_a_reply_counts_the_ones_dropped_before_it(self) -> None:
        consumer = make_consumer(debug_mode=False)
        stage_turn(consumer)

        # The user goes on while the first reply is worked out, so it is dropped
        working = asyncio.Event()
        async def never(attempt: TurnAttempt) -> ResponseOutcome:
            working.set()
            await asyncio.Event().wait()
        with patch.object(consumer.harness, "generate", new=never):
            consumer._pending_response_task = asyncio.create_task(ChatHandler._execute_response(consumer))
            await working.wait()
            ChatHandler.note_stt_progress(consumer)
            await asyncio.gather(consumer._pending_response_task, return_exceptions=True)

        # The next reply answers everything they said
        stage_turn(consumer)
        await ChatHandler._execute_response(consumer)
        self.assertEqual(self.mocks["exchange"].await_args.kwargs["timing"]["dropped"], 1)

        stage_turn(consumer)
        await ChatHandler._execute_response(consumer)
        self.assertEqual(self.mocks["exchange"].await_args.kwargs["timing"]["dropped"], 0)

    # The avatar counts as quiet from its client's report that it finished, or from where a reply was cut off
    # (and the voice detector hears its voice stop then)
    async def test_the_end_of_the_avatars_voice_is_kept(self) -> None:
        consumer = make_consumer(debug_mode=False)
        stage_turn(consumer)
        await ChatHandler._execute_response(consumer)

        finished_at = datetime(2026, 12, 16, 12, 0, 0, tzinfo=timezone.utc)
        with patch(f"{PLAYBACK}.datetime", new=Mock(now=Mock(return_value=finished_at))), patch(f"{PLAYBACK}.db_s2a", new=lambda function: AsyncMock(return_value=True)):
            await handle_playback_event(consumer, {"type": "tts_playback", "data": {"responseId": REPLY_ID, "state": "finished"}})
        self.assertEqual(consumer._avatar_quiet_at, finished_at)
        consumer.voice_detector.note_avatar.assert_called_once_with(False, finished_at)

    # Only the latest few replies wait for their report (a reply never heard drops out), and a supplied reply has none
    async def test_only_the_latest_replies_wait_for_their_audio(self) -> None:
        consumer = make_consumer(debug_mode=False)
        with patch(f"{TIMING}.fire_and_log", new=lambda coroutine, name: coroutine.close()):
            for response_id in range(REPLY_TIMING_KEEP + 1):
                track_reply_timing(consumer, response_id, make_timing())

        self.assertEqual(list(consumer._reply_timings), list(range(1, REPLY_TIMING_KEEP + 1)))
        await finish_reply_timing(consumer, 0, datetime.now(timezone.utc))
        consumer._broadcast_monitor.assert_not_awaited()
