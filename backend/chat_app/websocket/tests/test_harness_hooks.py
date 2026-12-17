"""
Turn events reaching a chat type's harness, its shared cues, and harness turns.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_harness_hooks`

Covers how STT results and playback reports reach the harness, the reply
lifecycle events `ChatHandler` sends, turns a harness starts on its own, the
harness's reveal as the chat ends, and the keyword and silence cues chat types
build on.

"""
from datetime      import datetime, timezone
from types         import SimpleNamespace
from typing        import Callable
from unittest.mock import AsyncMock, Mock, patch

import asyncio, json, re, unittest

# From this project
from chat_app.services.db_services                           import ChatService
from chat_app.websocket.consumers.consumers                  import ChatConsumer
from chat_app.websocket.consumers.handlers.ws_events         import handle_receive_json, handle_transcription_message
from chat_app.websocket.consumers.processing.avatar_feedback import handle_avatar_feedback
from chat_app.websocket.consumers.processing.playback        import handle_playback_event
from chat_app.websocket.consumers.processing.speech          import handle_final, handle_interim
from chat_app.websocket.harnesses.base                       import ChatHarness, Cue, FinalUtterance, InterimSpeech, ResponseOutcome, TurnAttempt
from chat_app.websocket.harnesses.cues                       import KeywordCue, SilenceWatcher, TurnState
from chat_app.websocket.harnesses.languages                  import CHAT_LANGUAGES
from chat_app.websocket.services.chatHelpers                 import ChatHandler
from chat_app.websocket.services.chat_state                  import StagedUtteranceBuffer

# The language every stand-in chat here runs in
ENGLISH = CHAT_LANGUAGES["en-US"]

# Logger the avatar feedback handler writes each event to
FEEDBACK_LOGGER = "chat_app.websocket.consumers.processing.avatar_feedback"

# Logger the chat consumer writes a failure to send the chat's last frames to
CONSUMER_LOGGER = "chat_app.websocket.consumers.consumers"

# Silence thresholds short enough for a test, with room for a busy machine
SILENCE_TEST_SEC = (0.1, 0.2)

# Long enough for every silence threshold above to pass
SILENCE_WAIT_SEC = 0.35


# --------------------------------------------------------------------------------
# Test Doubles
# --------------------------------------------------------------------------------
# Record every turn event a harness passes on, in order
class RecordingCue(Cue):
    # Start with nothing heard
    def __init__(self, harness: ChatHarness) -> None:
        super().__init__(harness)
        self.events: list[tuple] = []

    # Note each event and the detail a test checks
    def stop              (self)                                    -> None: self.events.append(("stop",))
    def on_interim        (self, speech: InterimSpeech)             -> None: self.events.append(("interim",   speech.text, speech.new_speech))
    def on_final          (self, utterance: FinalUtterance)         -> None: self.events.append(("final",     utterance.text))
    def on_reply_started  (self, attempt: TurnAttempt)              -> None: self.events.append(("started",   attempt.trigger, attempt.user_text))
    def on_reply_cancelled(self, attempt: TurnAttempt, saved: bool) -> None: self.events.append(("cancelled", saved))
    def on_reply_saved    (self, outcome: ResponseOutcome)          -> None: self.events.append(("saved",     outcome.message))
    def on_playback       (self, response_id: int, state: str)      -> None: self.events.append(("playback",  response_id, state))

# A harness with one recording cue, whose reply can wait until a test lets it go
class ScriptedHarness(ChatHarness):
    NAME = "scripted"

    # Reply with fixed text; hold `generate` while `gate` is set and unopened
    def __init__(self, consumer: SimpleNamespace, gate: asyncio.Event | None = None) -> None:
        super().__init__(consumer, condition="", variant="", language=ENGLISH)
        self.gate     = gate
        self.entered  = asyncio.Event()       # Set once `generate` is running
        self.attempts : list[TurnAttempt] = []
        self.recorder = RecordingCue(self)
        self.cues     = [self.recorder]

    # Record the attempt, then reply once the gate (if any) opens
    async def generate(self, attempt: TurnAttempt) -> ResponseOutcome:
        self.attempts.append(attempt)
        self.entered.set()
        if self.gate is not None: await self.gate.wait()
        return ResponseOutcome(message="Hello there.")

# A text-only connection with the fields the reply pipeline reads
def make_consumer(gate: asyncio.Event | None = None) -> SimpleNamespace:
    consumer = SimpleNamespace(
        context_buffer            = [("assistant", "How can I help you today?", 0.0)],
        use_backend_STT           = False,
        use_backend_TTS           = False,
        response_mode             = "automatic",
        last_response             = None,
        streaming_active          = True,
        run_biomarkers            = True,
        debug_mode                = False,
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
    consumer.harness = ScriptedHarness(consumer, gate)
    return consumer

# One interim result whose recognized audio ends now
def make_interim(text: str, new_speech: bool = True) -> InterimSpeech:
    return InterimSpeech(text=text, new_speech=new_speech, stability=0.9, ended_at=datetime.now(timezone.utc))

# A task that is still running, for a reply that already owns the turn
def running_task() -> Mock:
    task = Mock()
    task.done.return_value       = False
    task.cancelling.return_value = 0
    return task


# Replaces the database writes, stream control, and biomarker work around one reply
class PipelineTestCase(unittest.IsolatedAsyncioTestCase):
    # Patch everything outside the reply pipeline that would need a database or models
    def setUp(self) -> None:
        saved   = (SimpleNamespace(id=1), SimpleNamespace(id=2))
        patches = {
            "exchange"  : patch("chat_app.websocket.services.chatHelpers.commit_chat_exchange",     new=AsyncMock(return_value=saved)),
            "message"   : patch("chat_app.websocket.services.chatHelpers.commit_chat_message",      new=AsyncMock(return_value=SimpleNamespace(id=3))),
            "stream"    : patch("chat_app.websocket.services.chatHelpers.set_streaming_active",     new=AsyncMock()),
            "text_bio"  : patch("chat_app.websocket.services.chatHelpers.process_text_biomarkers",  new=AsyncMock()),
            "audio_bio" : patch("chat_app.websocket.services.chatHelpers.process_audio_biomarkers", new=AsyncMock()),
        }
        self.mocks = {name: started.start() for name, started in patches.items()}
        for started in patches.values(): self.addCleanup(started.stop)


# ================================================================================
# Speech and Playback Reach the Harness
# ================================================================================
class SpeechDispatchTests(unittest.IsolatedAsyncioTestCase):
    """
    STT results and a text client's transcription reach the harness, after the reply
    pipeline has done what it needs with them.
    """
    # New speech cancels an automatic reply, and the harness hears the interim
    async def test_new_speech_cancels_an_automatic_reply_then_reaches_the_harness(self) -> None:
        consumer = make_consumer()
        consumer._pending_response_task, consumer._pending_response_trigger = running_task(), "automatic"

        handle_interim(consumer, make_interim("go left"))

        consumer._pending_response_task.cancel.assert_called_once_with()
        self.assertEqual(consumer.harness.recorder.events, [("interim", "go left", True)])

    # A revised interim reaches the harness without cancelling anything
    async def test_revised_interim_reaches_the_harness_without_cancelling(self) -> None:
        consumer = make_consumer()
        consumer._pending_response_task, consumer._pending_response_trigger = running_task(), "automatic"

        handle_interim(consumer, make_interim("go lift", new_speech=False))

        consumer._pending_response_task.cancel.assert_not_called()
        self.assertEqual(consumer.harness.recorder.events, [("interim", "go lift", False)])

    # A text client's transcription reaches the harness first, then the reply pipeline stages it
    async def test_transcription_reaches_the_harness_before_it_is_staged(self) -> None:
        consumer = make_consumer()
        heard_before_staging = []

        # Note how much the harness had heard when staging began
        async def stage(consumer_: SimpleNamespace, text: str, timestamp: float, words: None) -> None:
            heard_before_staging.extend(consumer_.harness.recorder.events)

        with patch.object(ChatHandler, "stage_and_schedule", new=stage):
            await handle_transcription_message(consumer, {"type": "transcription", "data": "  go up  "})

        self.assertEqual(heard_before_staging, [("final", "go up")])

    # New words and every final reach the voice detector too (an interim that adds nothing doesn't)
    async def test_new_words_and_finals_reach_the_voice_detector(self) -> None:
        consumer = make_consumer()
        new, final = make_interim("go left"), FinalUtterance(text="go left", words=())

        handle_interim(consumer, new)
        handle_interim(consumer, make_interim("go lift", new_speech=False))
        handle_final  (consumer, final)

        consumer.voice_detector.note_interim.assert_called_once_with(new)
        consumer.voice_detector.note_final  .assert_called_once_with(final)

    # A chat that is closing passes nothing on
    async def test_closing_chat_passes_nothing_on(self) -> None:
        consumer = make_consumer()
        consumer._close_scheduled = True

        handle_interim(consumer, make_interim("go left"))
        handle_final  (consumer, FinalUtterance(text="go left", words=()))

        self.assertEqual(consumer.harness.recorder.events, [])

    # An accepted playback report reaches the harness; one for another session's reply does not
    async def test_only_accepted_playback_reaches_the_harness(self) -> None:
        consumer = make_consumer()
        consumer.session_id = 9

        for matched in (True, False):
            with patch("chat_app.websocket.consumers.processing.playback.db_s2a", new=lambda fn, matched=matched: AsyncMock(return_value=matched)):
                await handle_playback_event(consumer, {"type": "tts_playback", "data": {"responseId": 7, "state": "finished"}})

        self.assertEqual(consumer.harness.recorder.events, [("playback", 7, "finished")])


# ================================================================================
# Reply Lifecycle
# ================================================================================
class ReplyLifecycleTests(PipelineTestCase):
    """
    `ChatHandler` tells the harness when a reply starts, and then either that it was
    saved or that it was cancelled (and whether its text had already gone out).
    """
    # A reply that goes through reports that it started, then that it was saved
    async def test_saved_reply_reports_started_then_saved(self) -> None:
        consumer = make_consumer()
        consumer._staged_utterances.append(text="hello", words=None, timestamp=0.0)

        await ChatHandler._execute_response(consumer)

        self.assertEqual(consumer.harness.recorder.events, [("started", "automatic", "hello"), ("saved", "Hello there.")])

    # A reply cancelled while it is generated was never saved
    async def test_reply_cancelled_while_generating_reports_unsaved(self) -> None:
        consumer = make_consumer(gate=asyncio.Event())
        consumer._staged_utterances.append(text="hello", words=None, timestamp=0.0)

        attempt = asyncio.create_task(ChatHandler._execute_response(consumer))
        await consumer.harness.entered.wait()
        attempt.cancel()
        await asyncio.gather(attempt, return_exceptions=True)

        self.assertEqual(consumer.harness.recorder.events[-1], ("cancelled", False))
        self.mocks["exchange"].assert_not_awaited()

    # A reply cancelled during its audio was saved, and its audio is cancelled on the client
    async def test_reply_cancelled_during_its_audio_reports_saved(self) -> None:
        consumer = make_consumer()
        consumer.use_backend_TTS = True
        consumer._staged_utterances.append(text="hello", words=None, timestamp=0.0)
        speaking = asyncio.Event()

        # Stand in for TTS that is still streaming when newer speech arrives
        async def slow_tts(text: str, send: AsyncMock, response_id: int, language: object, on_first_audio: Callable[[float], None], on_piece: Callable[..., None]) -> None:
            speaking.set()
            await asyncio.Event().wait()

        with patch("chat_app.websocket.services.chatHelpers.synthesize_and_stream_tts", new=slow_tts):
            attempt = asyncio.create_task(ChatHandler._execute_response(consumer))
            await speaking.wait()
            attempt.cancel()
            await asyncio.gather(attempt, return_exceptions=True)

        self.assertEqual(consumer.harness.recorder.events[-2:], [("saved", "Hello there."), ("cancelled", True)])
        self.assertEqual(json.loads(consumer.send.await_args.args[0]), {"type": "cancel_audio"})


# ================================================================================
# Harness Turns
# ================================================================================
class HarnessTurnTests(PipelineTestCase):
    """
    A harness can start a reply of its own, through the same pipeline as every other
    reply, whenever no other reply owns the turn.
    """
    # With nothing staged, the harness speaks on its own and only its reply is saved
    async def test_turn_with_nothing_staged_saves_only_the_reply(self) -> None:
        consumer = make_consumer()

        await ChatHandler.request_harness_turn(consumer)

        attempt = consumer.harness.attempts[0]
        self.assertEqual((attempt.trigger, attempt.user_text), ("harness", ""))
        self.assertEqual(attempt.context, consumer.context_buffer)
        self.mocks["message"].assert_awaited_once()
        self.mocks["exchange"].assert_not_awaited()
        self.mocks["text_bio"].assert_not_called()

    # Staged speech is answered as a normal exchange
    async def test_turn_answers_staged_speech_as_an_exchange(self) -> None:
        consumer = make_consumer()
        consumer._staged_utterances.append(text="I am thinking", words=None, timestamp=0.0)

        await ChatHandler.request_harness_turn(consumer)

        self.assertEqual(consumer.harness.attempts[0].user_text, "I am thinking")
        self.mocks["exchange"].assert_awaited_once()
        self.mocks["text_bio"].assert_called_once()

    # A profile with biomarkers turned off still saves the exchange, with no biomarker work
    async def test_exchange_skips_biomarkers_when_the_profile_has_them_off(self) -> None:
        consumer = make_consumer()
        consumer.run_biomarkers = False
        consumer._staged_utterances.append(text="I am thinking", words=None, timestamp=0.0)

        await ChatHandler.request_harness_turn(consumer)

        self.mocks["exchange" ].assert_awaited_once()
        self.mocks["text_bio" ].assert_not_called()
        self.mocks["audio_bio"].assert_not_called()

    # Nothing starts while another reply owns the turn
    async def test_no_turn_while_another_reply_owns_it(self) -> None:
        consumer = make_consumer()
        consumer._pending_response_task = running_task()

        self.assertIsNone(ChatHandler.request_harness_turn(consumer))
        self.assertEqual(consumer.harness.attempts, [])

    # Newer speech cancels a harness turn, as it does an automatic reply
    async def test_newer_speech_cancels_a_harness_turn(self) -> None:
        consumer = make_consumer(gate=asyncio.Event())

        turn = ChatHandler.request_harness_turn(consumer)
        await consumer.harness.entered.wait()
        self.assertTrue(ChatHandler.note_stt_progress(consumer))
        await asyncio.gather(turn, return_exceptions=True)

        self.assertEqual(consumer.harness.recorder.events[-1], ("cancelled", False))

    # Since newer speech cancels a harness turn, its mood goes stale too
    async def test_harness_turn_mood_is_dropped_after_newer_speech(self) -> None:
        consumer = SimpleNamespace(_stt_progress_revision=5)
        with patch("chat_app.websocket.services.chatHelpers.send_mood", new=AsyncMock()) as send_mood:
            await ChatHandler._publish_response_mood(consumer, "Happy", "harness", 4)
        send_mood.assert_not_awaited()


# ================================================================================
# Avatar Frames
# ================================================================================
class AvatarFrameTests(PipelineTestCase):
    """
    A plan-driven chat type sends plans for its replies, and its client reports what
    happened to them.
    """
    # A reply's plan goes out just before its text, so the plan's reply moments mean that reply
    async def test_a_replys_plan_goes_out_just_before_its_text(self) -> None:
        consumer = make_consumer()
        sent     : list[str] = []
        plan     = {"id": "t1-reply", "steps": [{"start_on": "reply_audio", "state": "idle"}]}
        consumer.send_json        = AsyncMock(side_effect=lambda frame: sent.append(frame["type"]))
        consumer.send             = AsyncMock(side_effect=lambda text:  sent.append(json.loads(text)["type"]))
        consumer.harness.generate = AsyncMock(return_value=ResponseOutcome(message="Hello there.", avatar_plan=plan))

        await ChatHandler.request_harness_turn(consumer)

        self.assertEqual(sent, ["avatar_plan", "llm_response"])
        self.assertEqual(consumer.send_json.await_args.args[0], {"type": "avatar_plan", "data": plan})

    # A plan made while preparing a reply is dropped once newer speech has cancelled it (a `reply_now` reply plays anyway)
    async def test_a_plan_made_for_a_cancelled_reply_is_dropped(self) -> None:
        consumer = SimpleNamespace(_stt_progress_revision=5)
        with patch("chat_app.websocket.services.chatHelpers.send_avatar_plan", new=AsyncMock()) as send_plan:
            await ChatHandler._publish_response_plan(consumer, {"id": "stale"}, "automatic", 4)
            await ChatHandler._publish_response_plan(consumer, {"id": "kept"},  "reply_now", 4)
        self.assertEqual([call.args[1]["id"] for call in send_plan.await_args_list], ["kept"])


class AvatarFeedbackTests(unittest.IsolatedAsyncioTestCase):
    # Feedback is logged once per event, a rejection as a warning, and only its known details
    async def test_feedback_is_logged_with_its_details(self) -> None:
        consumer = SimpleNamespace(session_id=7)
        with self.assertLogs(FEEDBACK_LOGGER, level="INFO") as logs:
            await handle_avatar_feedback(consumer, {"type": "avatar_feedback", "data": {"id": "t1-reply", "turn": 1, "event": "ended", "how": "finished"}})
            await handle_avatar_feedback(consumer, {"type": "avatar_feedback", "data": {"id": "bad", "event": "rejected", "reason": "steps[0].face.name:\nunknown", "extra": "x"}})
        self.assertEqual([record.levelname for record in logs.records], ["INFO", "WARNING"])
        self.assertIn("turn=1 how='finished'", logs.output[0])
        self.assertIn("reason='steps[0].face.name: unknown'", logs.output[1])
        self.assertNotIn("extra", logs.output[1])

    # Malformed feedback is dropped with one warning (an unknown event, or an id that isn't a short string)
    async def test_malformed_feedback_is_dropped(self) -> None:
        consumer = SimpleNamespace(session_id=7)
        for payload in ({"data": "nope"}, {"data": {"id": "p", "event": "exploded"}}, {"data": {"id": 3, "event": "started"}}, {"data": {"id": "x" * 129, "event": "started"}}):
            with self.subTest(payload=str(payload)[:40]), self.assertLogs(FEEDBACK_LOGGER, level="WARNING") as logs:
                await handle_avatar_feedback(consumer, payload)
            self.assertIn("Ignoring", logs.output[0])


# ================================================================================
# Ending the Chat
# ================================================================================
class ChatEndTests(PipelineTestCase):
    """
    Every normal end saves its reason, then sends the harness's reveal (when it has
    one) just before the socket closes: the client's `end_chat`, and a reply that
    ends the chat, which adds `chat_ended`. A chat nobody used saves its reason and
    closes with no reveal.
    """
    # Replace the database write that saves how a chat ended
    def setUp(self) -> None:
        super().setUp()
        saving = patch.object(ChatService, "record_end_reason")
        self.record_end_reason = saving.start()
        self.addCleanup(saving.stop)

    # A connection whose saved reason, frames, and close are recorded in one list, in order
    def ending_consumer(self, reveal: Mock | None = None, show_reveal: bool = True) -> SimpleNamespace:
        events  : list[object] = []
        harness = ScriptedHarness(SimpleNamespace())
        if reveal is not None: harness.reveal_view = reveal
        self.record_end_reason.side_effect = lambda session_id, reason: events.append(("saved", session_id, reason))
        return SimpleNamespace(
            harness     = harness,
            events      = events,
            session_id  = 7,
            end_reason  = None,
            show_reveal = show_reveal,
            send_json   = AsyncMock(side_effect=lambda frame: events.append(frame)),
            close       = AsyncMock(side_effect=lambda code: events.append(("close", code))),
        )

    # The reason is saved first, then the reveal, `chat_ended` (the backend ended it), and the close
    async def test_the_reveal_goes_out_just_before_the_close(self) -> None:
        consumer = self.ending_consumer(Mock(return_value={"kind": "scripted", "shown": True}))
        await ChatConsumer.end_chat(consumer, announce=True, reason="task")
        self.assertEqual(consumer.events, [("saved", 7, "task"), {"type": "task_reveal", "data": {"kind": "scripted", "shown": True}}, {"type": "chat_ended"}, ("close", 1000)])
        self.assertEqual(consumer.end_reason, "task")

    # A chat type with nothing to show just closes
    async def test_a_chat_type_with_nothing_to_show_just_closes(self) -> None:
        consumer = self.ending_consumer()
        await ChatConsumer.end_chat(consumer, announce=False, reason="client")
        self.assertEqual(consumer.events, [("saved", 7, "client"), ("close", 1000)])

    # A study step that keeps the reveal from the participant sends none (its view isn't even built)
    async def test_a_chat_told_to_keep_its_reveal_sends_none(self) -> None:
        reveal   = Mock(return_value={"kind": "scripted", "shown": True})
        consumer = self.ending_consumer(reveal, show_reveal=False)
        await ChatConsumer.end_chat(consumer, announce=True, reason="listener")
        self.assertEqual(consumer.events, [("saved", 7, "listener"), {"type": "chat_ended"}, ("close", 1000)])
        reveal.assert_not_called()

    # A chat that went idle never finished its task, so it ends with no reveal (its view isn't even built)
    async def test_an_idle_chat_ends_without_its_reveal(self) -> None:
        reveal   = Mock(return_value={"kind": "scripted", "shown": True})
        consumer = self.ending_consumer(reveal)
        await ChatConsumer.end_chat(consumer, announce=True, reason="idle")
        self.assertEqual(consumer.events, [("saved", 7, "idle"), {"type": "chat_ended"}, ("close", 1000)])
        reveal.assert_not_called()

    # A chat already ending isn't ended again, and keeps its first reason
    async def test_the_first_end_wins(self) -> None:
        consumer = self.ending_consumer()
        await ChatConsumer.end_chat(consumer, announce=True,  reason="task")
        await ChatConsumer.end_chat(consumer, announce=True,  reason="listener")
        await ChatConsumer.end_chat(consumer, announce=False, reason="client")
        self.assertEqual(consumer.events, [("saved", 7, "task"), {"type": "chat_ended"}, ("close", 1000)])
        self.assertEqual(consumer.end_reason, "task")

    # A reveal that fails is logged, and the chat still closes (its teardown runs from the close)
    async def test_a_failed_reveal_still_closes_the_chat(self) -> None:
        consumer = self.ending_consumer(Mock(side_effect=RuntimeError("broken view")))
        with self.assertLogs(CONSUMER_LOGGER, level="ERROR"): await ChatConsumer.end_chat(consumer, announce=True, reason="task")
        self.assertEqual(consumer.events, [("saved", 7, "task"), ("close", 1000)])

    # A reason that can't be saved is logged, and the last frames and the close still go out
    async def test_a_reason_that_cannot_be_saved_still_closes_the_chat(self) -> None:
        consumer = self.ending_consumer()
        self.record_end_reason.side_effect = RuntimeError("database is away")
        with self.assertLogs(CONSUMER_LOGGER, level="ERROR"): await ChatConsumer.end_chat(consumer, announce=True, reason="task")
        self.assertEqual(consumer.events, [{"type": "chat_ended"}, ("close", 1000)])
        self.assertEqual(consumer.end_reason, "task")

    # The client's `end_chat` ends the chat without `chat_ended` (the client asked for it)
    async def test_the_clients_end_chat_ends_it_without_announcing(self) -> None:
        consumer = SimpleNamespace(end_chat=AsyncMock())
        await handle_receive_json(consumer, {"type": "end_chat"})
        consumer.end_chat.assert_awaited_once_with(announce=False, reason="client")

    # A reply that ends the chat is saved first, then the chat ends with `chat_ended`
    async def test_a_reply_that_ends_the_chat_announces_it_once_saved(self) -> None:
        consumer = make_consumer()
        consumer.end_chat         = AsyncMock()
        consumer.harness.generate = AsyncMock(return_value=ResponseOutcome(message="Goodbye!", close_after=True))

        await ChatHandler.request_harness_turn(consumer)

        self.mocks["message"].assert_awaited_once()
        consumer.end_chat.assert_awaited_once_with(announce=True, reason="task")


# ================================================================================
# Keyword Cue
# ================================================================================
# Note each direction it hears
class DirectionCue(KeywordCue):
    PATTERNS = {
        "left" : re.compile(r"\bleft\b", re.IGNORECASE),
        "up"   : re.compile(r"\bup\b",   re.IGNORECASE),
    }

    # Start with nothing heard
    def __init__(self, harness: SimpleNamespace) -> None:
        super().__init__(harness)
        self.matches: list[str] = []

    # Keep the order directions were heard in
    def on_match(self, name: str, match: re.Match[str]) -> None:
        self.matches.append(name)

# The same directions, checked only once each utterance is final
class FinalDirectionCue(DirectionCue):
    ON = "final"

# The same directions, never reacted to while a reply owns the avatar
class QuietDirectionCue(DirectionCue):
    QUIET_WHILE_REPLYING = True


class KeywordCueTests(unittest.TestCase):
    """
    A keyword fires once per occurrence, even though every interim repeats and
    revises the whole utterance so far.
    """
    # Each occurrence fires once as it first appears, and a new utterance counts afresh
    def test_each_occurrence_fires_once(self) -> None:
        cue = DirectionCue(SimpleNamespace())
        for text in ("go", "go left", "go left and", "go left and then left"): cue.on_interim(make_interim(text))
        cue.on_final  (FinalUtterance(text="Go left and then left.", words=()))
        cue.on_interim(make_interim("left again"))

        self.assertEqual(cue.matches, ["left", "left", "left"])

    # A revision that drops a word and brings it back fires it only once
    def test_a_word_revised_away_and_back_fires_once(self) -> None:
        cue = DirectionCue(SimpleNamespace())
        for text in ("turn lift", "turn left", "turn lift", "turn left"): cue.on_interim(make_interim(text, new_speech=False))

        self.assertEqual(cue.matches, ["left"])

    # A final catches a word that never reached an interim
    def test_a_final_catches_a_word_no_interim_had(self) -> None:
        cue = DirectionCue(SimpleNamespace())
        cue.on_interim(make_interim("go"))
        cue.on_final  (FinalUtterance(text="go up", words=()))

        self.assertEqual(cue.matches, ["up"])

    # A final-only cue ignores interims
    def test_a_final_only_cue_ignores_interims(self) -> None:
        cue = FinalDirectionCue(SimpleNamespace())
        cue.on_interim(make_interim("go left"))
        self.assertEqual(cue.matches, [])

        cue.on_final(FinalUtterance(text="go left", words=()))
        self.assertEqual(cue.matches, ["left"])

    # Words heard while a reply is prepared or played (or first in a final) are counted but never fired, and the next utterance fires again
    def test_a_quiet_cue_waits_out_the_reply(self) -> None:
        cue = QuietDirectionCue(SimpleNamespace())
        cue.on_reply_started(SimpleNamespace())
        cue.on_interim(make_interim("go left"))
        cue.on_reply_saved(SimpleNamespace())
        cue.on_playback(1, "started")
        cue.on_interim(make_interim("go left and up"))
        cue.on_playback(1, "finished")
        cue.on_final(FinalUtterance(text="go left and up", words=()))
        self.assertEqual(cue.matches, [])

        cue.on_interim(make_interim("left"))
        self.assertEqual(cue.matches, ["left"])

        # A word first heard in a final is only counted (the reply starting right after it takes the avatar over)
        cue.on_final(FinalUtterance(text="left then up", words=()))
        self.assertEqual(cue.matches, ["left"])


# ================================================================================
# Silence Watcher
# ================================================================================
# Note each silence threshold reached
class SilenceRecorder(SilenceWatcher):
    THRESHOLDS_SEC = SILENCE_TEST_SEC

    # Start with nothing reached
    def __init__(self, harness: SimpleNamespace) -> None:
        super().__init__(harness)
        self.fired: list[float] = []

    # Keep the order thresholds were reached in
    def on_silence(self, seconds: float) -> None:
        self.fired.append(seconds)


class SilenceWatcherTests(unittest.IsolatedAsyncioTestCase):
    """
    Silence is timed only on the user's turn: from the end of the avatar's reply or
    of the user's latest speech, never while a reply is prepared or playing.
    """
    # A watcher on a chat that is listening
    def setUp(self) -> None:
        self.consumer = SimpleNamespace(streaming_active=True)
        self.watcher  = SilenceRecorder(SimpleNamespace(consumer=self.consumer))

    # Each threshold fires in order once the reply's audio has finished
    async def test_thresholds_fire_in_order_after_the_reply_finishes(self) -> None:
        self.watcher.on_playback(1, "finished")
        await asyncio.sleep(SILENCE_WAIT_SEC)
        self.assertEqual(self.watcher.fired, list(SILENCE_TEST_SEC))

    # Newer speech restarts the clock from where it ended
    async def test_newer_speech_restarts_the_clock(self) -> None:
        self.watcher.on_playback(1, "finished")
        await asyncio.sleep(0.08)
        self.watcher.on_interim(make_interim("um"))
        await asyncio.sleep(0.06)
        self.assertEqual(self.watcher.fired, [])

        await asyncio.sleep(SILENCE_WAIT_SEC)
        self.assertEqual(self.watcher.fired, list(SILENCE_TEST_SEC))

    # A reply starting stops the clock
    async def test_a_reply_starting_stops_the_clock(self) -> None:
        self.watcher.on_playback(1, "finished")
        self.watcher.on_reply_started(Mock())
        await asyncio.sleep(SILENCE_WAIT_SEC)
        self.assertEqual(self.watcher.fired, [])

    # Speech over the avatar's audio doesn't start the clock, until that audio is cut short
    async def test_speech_over_the_reply_waits_for_its_audio_to_end(self) -> None:
        self.watcher.on_playback(1, "started")
        self.watcher.on_interim(make_interim("wait"))
        await asyncio.sleep(SILENCE_WAIT_SEC)
        self.assertEqual(self.watcher.fired, [])

        self.watcher.on_reply_cancelled(Mock(), saved=True)
        self.watcher.on_interim(make_interim("wait, what"))
        await asyncio.sleep(SILENCE_WAIT_SEC)
        self.assertEqual(self.watcher.fired, list(SILENCE_TEST_SEC))

    # Nothing fires while listening is paused
    async def test_nothing_fires_while_paused(self) -> None:
        self.consumer.streaming_active = False
        self.watcher.on_playback(1, "finished")
        await asyncio.sleep(SILENCE_WAIT_SEC)
        self.assertEqual(self.watcher.fired, [])

    # Stopping cancels waiting thresholds, and nothing starts the clock afterward
    async def test_stop_cancels_and_stays_stopped(self) -> None:
        self.watcher.on_playback(1, "finished")
        self.watcher.stop()
        self.watcher.on_playback(2, "finished")
        await asyncio.sleep(SILENCE_WAIT_SEC)
        self.assertEqual(self.watcher.fired, [])


# ================================================================================
# Turn State
# ================================================================================
class TurnStateTests(unittest.IsolatedAsyncioTestCase):
    """
    The avatar is told it is listening while the user's words arrive, thinking once a
    reply attempt starts, and idle otherwise. A reply's own plan sets idle as its
    audio starts, so the cue stays quiet from the attempt's start to its audio's end.
    """
    # The cue on a chat's third turn, with a short tail, and a connection that records the plans it is sent
    def setUp(self) -> None:
        self.consumer           = SimpleNamespace(streaming_active=True, use_backend_TTS=True, send_json=AsyncMock())
        self.cue                = TurnState(SimpleNamespace(NAME="stub_chat", consumer=self.consumer, turn_number=3))
        self.cue.THRESHOLDS_SEC = (SILENCE_TEST_SEC[0],)
        self.addCleanup(self.cue.stop)

    # Every state plan sent so far, as (plan id, the state its one step sets)
    async def states(self) -> list[tuple[str, str]]:
        await asyncio.sleep(0)
        plans = [call.args[0]["data"] for call in self.consumer.send_json.await_args_list]
        return [(plan["id"], plan["steps"][0]["state"]) for plan in plans]

    # One reply attempt, with a publisher that records the plans made for it
    def attempt(self) -> Mock:
        return Mock(publish_plan=AsyncMock())

    # New words say listening once for the whole utterance, and a revision of the same words says nothing
    async def test_new_words_start_listening_once(self) -> None:
        self.cue.on_interim(make_interim("well", new_speech=False))
        self.assertEqual(await self.states(), [])
        self.cue.on_interim(make_interim("well I"))
        self.cue.on_interim(make_interim("well I think"))
        self.assertEqual(await self.states(), [("t3-listening", "listening")])

    # Nothing new for the whole tail, with no reply on its way, and the avatar is idle again
    async def test_a_quiet_tail_goes_back_to_idle(self) -> None:
        self.cue.on_interim(make_interim("well I"))
        await asyncio.sleep(SILENCE_WAIT_SEC)
        self.assertEqual(await self.states(), [("t3-listening", "listening"), ("t3-idle", "idle")])

    # A reply attempt means thinking at once (through the attempt, so a cancelled one drops it), and the tail stops
    async def test_a_reply_attempt_means_thinking(self) -> None:
        attempt = self.attempt()
        self.cue.on_interim(make_interim("well I"))
        self.cue.on_reply_started(attempt)
        await asyncio.sleep(SILENCE_WAIT_SEC)
        self.assertEqual(await self.states(), [("t3-listening", "listening")])
        attempt.publish_plan.assert_awaited_once_with({"id": "t3-thinking", "turn": 3, "steps": [{"state": "thinking"}]})

    # A cancelled reply leaves the avatar listening while the user is still speaking, and idle when a command cancelled it
    async def test_a_cancelled_reply_leaves_listening_or_idle(self) -> None:
        attempt = self.attempt()
        self.cue.on_reply_started(attempt)
        self.cue.on_interim(make_interim("wait"))
        self.assertEqual(await self.states(), [])
        self.cue.on_reply_cancelled(attempt, saved=False)
        self.assertEqual(await self.states(), [("t3-listening", "listening")])

        quiet = TurnState(SimpleNamespace(NAME="stub_chat", consumer=self.consumer, turn_number=4))
        self.addCleanup(quiet.stop)
        quiet.on_reply_started(self.attempt())
        quiet.on_reply_cancelled(self.attempt(), saved=False)
        self.assertEqual((await self.states())[-1], ("t4-idle", "idle"))

    # A saved reply's own plan sets idle, so the cue sends nothing until that reply's audio has ended
    # (a plan sent before its first audio would drop the steps that wait for it)
    async def test_a_saved_reply_keeps_the_cue_quiet_until_its_audio_ends(self) -> None:
        self.cue.on_reply_started(self.attempt())
        self.cue.on_reply_saved(ResponseOutcome(message="Hello there."))
        self.cue.on_interim(make_interim("oh"))
        self.assertEqual(await self.states(), [])

        self.cue.on_playback(1, "started")
        self.cue.on_interim(make_interim("oh yeah"))
        self.assertEqual(await self.states(), [])

        self.cue.on_playback(1, "finished")
        self.cue.on_interim(make_interim("oh yeah so"))
        self.assertEqual(await self.states(), [("t3-listening", "listening")])

    # Where the client speaks the reply itself, no audio report is due, so the quiet ends once the reply's text is saved
    async def test_a_reply_the_client_speaks_ends_the_quiet_once_saved(self) -> None:
        self.consumer.use_backend_TTS = False
        self.cue.on_reply_started(self.attempt())
        self.cue.on_reply_saved(ResponseOutcome(message="Hello there."))
        self.cue.on_interim(make_interim("oh"))
        self.assertEqual(await self.states(), [("t3-listening", "listening")])

    # A reply whose audio stopped partway gives the turn back the same way a cancelled one does
    async def test_a_cut_off_reply_leaves_listening_while_the_user_speaks(self) -> None:
        self.cue.on_reply_started(self.attempt())
        self.cue.on_reply_saved(ResponseOutcome(message="Hello there."))
        self.cue.on_playback(1, "started")
        self.cue.on_interim(make_interim("no wait I meant"))
        self.cue.on_reply_cut_off(Mock())
        self.assertEqual(await self.states(), [("t3-listening", "listening")])

    # The finished utterance logs how long after its first word the avatar began to listen
    async def test_the_listening_lag_is_logged_with_the_utterance(self) -> None:
        said = datetime.now(timezone.utc)
        self.cue.on_interim(make_interim("well I"))
        with self.assertLogs("chat_app.websocket.harnesses.cues", level="INFO") as logs:
            self.cue.on_final(FinalUtterance(text="well I think", words=({"word": "well", "start": said, "end": said},)))
        self.assertIn("Listening began", logs.output[0])


if __name__ == "__main__":
    unittest.main()
