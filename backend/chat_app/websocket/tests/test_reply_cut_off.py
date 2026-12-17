"""
Replies cut off partway through their audio: the words heard, in every record.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_reply_cut_off`

The audio is made here (a steady level for a voice, zeros for silence) and the
database writes are replaced, so these tests check what code decides: how an
audio position becomes words, what the saved message, the LLM context, the
pages, and the harness each get, when a reply attempt waits for the client's
report, which reports are refused, and how the pipeline routes the speech and
the replies around a cut-off.

"""
from datetime      import datetime, timedelta, timezone
from types         import SimpleNamespace
from typing        import Callable
from unittest.mock import ANY, AsyncMock, Mock, patch

import asyncio, json, unittest

import numpy as np

# From this project
from chat_app.websocket.consumers.processing.messages import commit_backchannel
from chat_app.websocket.consumers.processing.playback import handle_playback_event
from chat_app.websocket.consumers.processing.speech   import handle_interim
from chat_app.websocket.harnesses.base                import ChatHarness, CutOffReply, ResponseOutcome, TurnAttempt
from chat_app.websocket.harnesses.languages           import CHAT_LANGUAGES
from chat_app.websocket.services.chatHelpers          import ChatHandler
from chat_app.websocket.services.reply_cut_off        import CUT_OFF_NOTE, CUT_OFF_UNHEARD_NOTE, CutOffNote, SentReply
from chat_app.websocket.services.reply_cut_off        import clear_cut_off_note, context_for_attempt, expect_cut_off, record_cut_off, settle_cut_off, track_sent_reply
from chat_app.websocket.tests.test_harness_hooks      import PipelineTestCase, make_consumer, make_interim, running_task

# Where each module looks up what these tests replace
CUT_OFF  = "chat_app.websocket.services.reply_cut_off"
HELPERS  = "chat_app.websocket.services.chatHelpers"
MESSAGES = "chat_app.websocket.consumers.processing.messages"
PLAYBACK = "chat_app.websocket.consumers.processing.playback"

# The reply every test cuts off, in the two pieces text-to-speech would synthesize
FIRST  = "One two three four."
SECOND = "Five six seven eight."
REPLY  = f"{FIRST} {SECOND}"

# Its saved message, its timestamp in the LLM context, and the session it belongs to
REPLY_ID   = 7
REPLY_TS   = 2.0
SESSION_ID = 9

# The test audio's sample rate, and the level of its voice
SAMPLE_RATE = 24_000
VOICE_LEVEL = 8_000

# The first piece's audio is 0.2 s of silence, 1 s of voice, and 0.3 s of silence; the second is 1 s of voice.
# So the reply's audio is 2.5 s long, and these positions fall where their names say
HEARD_NOTHING_MS    =   100   # Before the first word
HEARD_TWO_WORDS_MS  =   700   # Halfway through the first piece's voice
HEARD_FIVE_WORDS_MS = 1_800   # A third of the way into the second piece (three words from the end)
HEARD_NEAR_END_MS   = 2_220   # One word from the end

# When the client's report arrived
RECEIVED_AT = datetime(2026, 11, 28, 12, 0, 0, tzinfo=timezone.utc)


# --------------------------------------------------------------------------------
# Test Doubles
# --------------------------------------------------------------------------------
# Audio with a voice in it (a steady level is enough: only its loudness is read), and silence
def voice(ms: int) -> bytes:
    return np.full((SAMPLE_RATE * ms) // 1_000, VOICE_LEVEL, dtype="<i2").tobytes()

def silence(ms: int) -> bytes:
    return bytes(2 * ((SAMPLE_RATE * ms) // 1_000))

# A harness that records what it hears about a reply's audio, and can undo its state when one is cut off
class RecordingHarness(ChatHarness):
    NAME = "recording"

    # Start in the state the cut-off reply left, undoing it on a cut-off only when asked to
    def __init__(self, consumer: SimpleNamespace, *, undo: bool) -> None:
        super().__init__(consumer, condition="", variant="", language=CHAT_LANGUAGES["en-US"])
        self.undo   = undo
        self.state  = "after the reply"
        self.events : list[tuple] = []

    # No test generates a reply
    async def generate(self, attempt: TurnAttempt) -> ResponseOutcome:
        return ResponseOutcome(message=REPLY)

    # Note each event, and go back to the state before the reply when undoing
    def on_playback       (self, response_id: int, state: str)      -> None: self.events.append(("playback",  response_id, state))
    def on_reply_cancelled(self, attempt: TurnAttempt, saved: bool) -> None: self.events.append(("cancelled", saved))
    def on_reply_cut_off  (self, cut: CutOffReply)                  -> None:
        self.events.append(("cut_off", cut.heard, cut.unsaid))
        if self.undo: self.state = "before the reply"

    # A task history only for the harness that undoes its state
    def history_view(self) -> dict[str, object] | None:
        return {"state": self.state} if self.undo else None

# A connection whose context ends with the reply, as it was saved
def make_cut_off_consumer(*, undo: bool = False) -> SimpleNamespace:
    consumer = SimpleNamespace(
        session_id       = SESSION_ID,
        context_buffer   = [("user", "Hello.", 1.0), ("assistant", REPLY, REPLY_TS)],
        send             = AsyncMock(),
        _broadcast_room  = AsyncMock(),
        _sent_replies    = {},
        _cut_off_pending = None,
        _cut_off         = None,
        _avatar_quiet_at = None,
        voice_detector   = Mock(),
    )
    consumer.harness = RecordingHarness(consumer, undo=undo)
    return consumer

# The reply, tracked with both pieces synthesized and its audio on its way
def sent_reply(consumer: SimpleNamespace) -> SentReply:
    sent = track_sent_reply(consumer, REPLY_ID, REPLY, REPLY_TS, attempt=None, outcome=None)
    sent.add_piece(FIRST,  silence(200) + voice(1_000) + silence(300), SAMPLE_RATE, 1, 16)
    sent.add_piece(SECOND, voice(1_000),                               SAMPLE_RATE, 1, 16)
    sent.audio_sent = True
    return sent


# Replaces the database calls a cut-off makes, keeping each one's stand-in by the name of what it would have called
class CutOffTestCase(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.db : dict[str, AsyncMock] = {}
        started = patch(f"{CUT_OFF}.db_s2a", new=lambda function: self.db.setdefault(function.__name__, AsyncMock(return_value=True)))
        started.start()
        self.addCleanup(started.stop)


# ================================================================================
# From an Audio Position to Words
# ================================================================================
class WordsHeardTests(CutOffTestCase):
    # A piece's words are heard in step with its voice, so the silence around the voice says nothing
    async def test_words_follow_the_voice_not_the_silence_around_it(self) -> None:
        sent  = sent_reply(make_cut_off_consumer())
        cases = {0: 0, 200: 0, HEARD_TWO_WORDS_MS: 2, 1_200: 4, 1_400: 4}
        for heard_ms, words in cases.items():
            with self.subTest(heard_ms=heard_ms): self.assertEqual(sent.words_heard(heard_ms), words)

    # A piece heard to its end counts in full, and the position carries on into the next one
    async def test_a_position_past_one_piece_counts_into_the_next(self) -> None:
        sent  = sent_reply(make_cut_off_consumer())
        cases = {1_500: 4, HEARD_FIVE_WORDS_MS: 5, 2_000: 6, HEARD_NEAR_END_MS: 7, 2_500: 8, 9_000: 8}
        for heard_ms, words in cases.items():
            with self.subTest(heard_ms=heard_ms): self.assertEqual(sent.words_heard(heard_ms), words)

    # Only the pieces synthesized so far can have been heard, however far the position says the audio got
    async def test_a_piece_not_synthesized_yet_was_not_heard(self) -> None:
        sent = track_sent_reply(make_cut_off_consumer(), REPLY_ID, REPLY, REPLY_TS, attempt=None, outcome=None)
        self.assertEqual(sent.words_heard(5_000), 0)

        sent.add_piece(FIRST, voice(1_000), SAMPLE_RATE, 1, 16)
        self.assertEqual(sent.words_heard(5_000), 4)


# ================================================================================
# Recording a Cut-Off
# ================================================================================
class RecordCutOffTests(CutOffTestCase):
    # A reply cut off partway keeps the words heard in its message, the context, and the pages, and the harness hears how much
    async def test_a_reply_cut_off_partway_keeps_only_the_words_heard(self) -> None:
        consumer = make_cut_off_consumer()
        sent_reply(consumer)
        await record_cut_off(consumer, REPLY_ID, HEARD_FIVE_WORDS_MS, 0, RECEIVED_AT)

        heard = "One two three four. Five—"
        self.db["cut_off_reply"].assert_awaited_once_with(SESSION_ID, REPLY_ID, heard, "six seven eight.", RECEIVED_AT)
        self.assertEqual(consumer.context_buffer, [("user", "Hello.", 1.0), ("assistant", heard, REPLY_TS)])
        consumer._broadcast_room.assert_awaited_once_with({"type": "reply_cut_off", "data": {"response_id": REPLY_ID, "content": heard}})
        self.assertEqual(consumer.harness.events, [("cut_off", "One two three four. Five", "six seven eight.")])
        self.assertEqual(consumer._sent_replies, {})

    # A reply nobody heard any of leaves the context, and its message keeps only the mark
    async def test_a_reply_nobody_heard_leaves_the_context(self) -> None:
        consumer = make_cut_off_consumer()
        sent_reply(consumer)
        await record_cut_off(consumer, REPLY_ID, HEARD_NOTHING_MS, 0, RECEIVED_AT)

        self.db["cut_off_reply"].assert_awaited_once_with(SESSION_ID, REPLY_ID, "—", REPLY, RECEIVED_AT)
        self.assertEqual(consumer.context_buffer, [("user", "Hello.", 1.0)])
        self.assertEqual(consumer.harness.events, [("cut_off", "", REPLY)])

    # A reply cut off a word or two from its end counts as said: it finished there, and nothing is trimmed
    async def test_a_reply_cut_off_near_its_end_counts_as_said(self) -> None:
        consumer = make_cut_off_consumer()
        sent_reply(consumer)
        await record_cut_off(consumer, REPLY_ID, HEARD_NEAR_END_MS, 0, RECEIVED_AT)

        self.db["mark_assistant_playback"].assert_awaited_once_with(SESSION_ID, REPLY_ID, "finished", RECEIVED_AT)
        self.assertNotIn("cut_off_reply", self.db)
        self.assertEqual(consumer.context_buffer[-1], ("assistant", REPLY, REPLY_TS))
        self.assertEqual(consumer.harness.events, [("playback", REPLY_ID, "finished")])
        self.assertIsNone(consumer._cut_off)
        consumer._broadcast_room.assert_not_awaited()

    # A reply that was paused before it was dropped stopped being heard when the pause began
    # (the avatar went quiet then, for the voice detector too)
    async def test_a_paused_replys_voice_stopped_when_the_pause_began(self) -> None:
        consumer = make_cut_off_consumer()
        sent_reply(consumer)
        await record_cut_off(consumer, REPLY_ID, HEARD_FIVE_WORDS_MS, 600, RECEIVED_AT)

        stopped_at = RECEIVED_AT - timedelta(milliseconds=600)
        self.assertEqual(self.db["cut_off_reply"].await_args.args[4], stopped_at)
        self.assertEqual(consumer._avatar_quiet_at, stopped_at)
        consumer.voice_detector.note_avatar.assert_called_once_with(False, stopped_at)

    # A report for a reply that isn't being tracked (it finished, or was recorded already) changes nothing
    async def test_a_report_for_a_reply_that_is_not_playing_is_ignored(self) -> None:
        consumer = make_cut_off_consumer()
        sent_reply(consumer)
        await record_cut_off(consumer, REPLY_ID, HEARD_FIVE_WORDS_MS, 0, RECEIVED_AT)

        for response_id in (REPLY_ID, 99):
            with self.subTest(response_id=response_id), self.assertLogs(CUT_OFF, level="WARNING"):
                await record_cut_off(consumer, response_id, HEARD_NOTHING_MS, 0, RECEIVED_AT)
        self.db["cut_off_reply"].assert_awaited_once()

    # What the harness undoes on a cut-off is saved again, and a harness that undoes nothing saves nothing
    async def test_a_state_the_harness_undoes_is_saved_again(self) -> None:
        for undo in (True, False):
            with self.subTest(undo=undo):
                self.db.clear()
                consumer = make_cut_off_consumer(undo=undo)
                sent_reply(consumer)
                await record_cut_off(consumer, REPLY_ID, HEARD_FIVE_WORDS_MS, 0, RECEIVED_AT)
                if undo: self.db["save_task_snapshot"].assert_awaited_once_with(SESSION_ID, {"state": "before the reply"})
                else:    self.assertNotIn("save_task_snapshot", self.db)


# ================================================================================
# What the Next Reply Attempt Reads
# ================================================================================
class CutOffNoteTests(CutOffTestCase):
    # The next attempt reads what was never said after the words heard, and attempts after its reply is saved don't
    async def test_the_next_attempt_reads_what_was_never_said(self) -> None:
        consumer = make_cut_off_consumer()
        sent_reply(consumer)
        await record_cut_off(consumer, REPLY_ID, HEARD_FIVE_WORDS_MS, 0, RECEIVED_AT)

        heard = "One two three four. Five—"
        noted = ("assistant", f"{heard} {CUT_OFF_NOTE.format(unsaid='six seven eight.')}", REPLY_TS)
        self.assertEqual(context_for_attempt(consumer), [("user", "Hello.", 1.0), noted])
        self.assertEqual(consumer.context_buffer[-1], ("assistant", heard, REPLY_TS))

        clear_cut_off_note(consumer)
        self.assertEqual(context_for_attempt(consumer), consumer.context_buffer)

    # A reply nobody heard is gone from the context, so its note stands where it was, before any later turn
    async def test_an_unheard_replys_note_stands_where_the_reply_was(self) -> None:
        consumer = make_cut_off_consumer()
        sent_reply(consumer)
        await record_cut_off(consumer, REPLY_ID, HEARD_NOTHING_MS, 0, RECEIVED_AT)
        consumer.context_buffer.append(("assistant", "A reply an admin supplied.", 3.0))

        noted = ("assistant", CUT_OFF_UNHEARD_NOTE.format(unsaid=REPLY), REPLY_TS)
        self.assertEqual(context_for_attempt(consumer), [("user", "Hello.", 1.0), noted, ("assistant", "A reply an admin supplied.", 3.0)])

    # A note recorded while another reply was being worked out waits for an attempt that reads it
    def test_a_note_no_attempt_has_read_outlives_a_saved_reply(self) -> None:
        consumer = SimpleNamespace(context_buffer=[("assistant", "One—", REPLY_TS)], _cut_off=CutOffNote(timestamp=REPLY_TS, content="One—", unsaid="two."))
        clear_cut_off_note(consumer)
        self.assertIsNotNone(consumer._cut_off)

        context_for_attempt(consumer)
        clear_cut_off_note(consumer)
        self.assertIsNone(consumer._cut_off)

    # A cut-off reply the context no longer reaches back to has no turn left to carry its note
    def test_a_note_whose_reply_left_the_context_adds_nothing(self) -> None:
        later    = [("assistant", "A reply an admin supplied.", 3.0)]
        consumer = SimpleNamespace(context_buffer=list(later), _cut_off=CutOffNote(timestamp=REPLY_TS, content="One—", unsaid="two."))
        self.assertEqual(context_for_attempt(consumer), later)


# ================================================================================
# Waiting for the Client's Report
# ================================================================================
class SettleCutOffTests(CutOffTestCase):
    # A reply attempt waits for the report of a reply the backend cut off, and goes on once it is recorded
    async def test_an_attempt_waits_for_the_report(self) -> None:
        consumer = make_cut_off_consumer()
        expect_cut_off(consumer, sent_reply(consumer))

        waiting = asyncio.create_task(settle_cut_off(consumer))
        await asyncio.sleep(0.01)
        self.assertFalse(waiting.done())

        await record_cut_off(consumer, REPLY_ID, HEARD_FIVE_WORDS_MS, 0, RECEIVED_AT)
        await waiting
        self.assertIsNone(consumer._cut_off_pending)

    # With no report in time, the reply stays as it was saved (and a late report can still trim it)
    async def test_without_a_report_the_reply_stays_as_saved(self) -> None:
        consumer = make_cut_off_consumer()
        with patch(f"{CUT_OFF}.CUT_OFF_REPORT_WAIT_SEC", 0.02):
            expect_cut_off(consumer, sent_reply(consumer))
            with self.assertLogs(CUT_OFF, level="WARNING"): await settle_cut_off(consumer)

        self.assertIsNone(consumer._cut_off_pending)
        self.assertEqual(consumer.context_buffer[-1], ("assistant", REPLY, REPLY_TS))
        self.assertIn(REPLY_ID, consumer._sent_replies)
        self.assertEqual(self.db, {})

    # A reply none of whose audio went out is recorded as unheard at once, with no report to wait for
    async def test_a_reply_with_no_audio_sent_is_recorded_as_unheard(self) -> None:
        consumer = make_cut_off_consumer()
        sent     = sent_reply(consumer)
        sent.audio_sent = False

        expect_cut_off(consumer, sent)
        await settle_cut_off(consumer)
        self.db["cut_off_reply"].assert_awaited_once_with(SESSION_ID, REPLY_ID, "—", REPLY, ANY)

    # A reply the client dropped first (a pause) has been recorded, so cancelling it later expects nothing more
    async def test_a_reply_already_recorded_expects_no_report(self) -> None:
        consumer = make_cut_off_consumer()
        sent     = sent_reply(consumer)
        await record_cut_off(consumer, REPLY_ID, HEARD_FIVE_WORDS_MS, 0, RECEIVED_AT)

        expect_cut_off(consumer, sent)
        self.assertIsNone(consumer._cut_off_pending)


# ================================================================================
# The Client's Report
# ================================================================================
class CutOffReportTests(unittest.IsolatedAsyncioTestCase):
    # Report one cut-off through the playback handler, returning the recorder it would have reached
    async def report(self, fields: dict[str, object]) -> AsyncMock:
        with patch(f"{PLAYBACK}.record_cut_off", new=AsyncMock()) as record:
            await handle_playback_event(SimpleNamespace(session_id=SESSION_ID, idle=Mock()), {"type": "tts_playback", "data": {"responseId": REPLY_ID, "state": "cut_off", **fields}})
        return record

    # A report with its audio position is recorded as it arrived
    async def test_a_report_with_its_position_is_recorded(self) -> None:
        record = await self.report({"heard_ms": 840, "paused_ms": 0})
        record.assert_awaited_once_with(ANY, REPLY_ID, 840, 0, ANY)

    # A report whose position or pause is missing, not a whole number, negative, or absurdly long is dropped
    async def test_a_report_without_a_valid_position_is_dropped(self) -> None:
        cases = (
            {},
            {"heard_ms": 840},
            {"heard_ms": True,  "paused_ms": 0},
            {"heard_ms": 840.5, "paused_ms": 0},
            {"heard_ms": -1,    "paused_ms": 0},
            {"heard_ms": 840,   "paused_ms": "0"},
            {"heard_ms": 840,   "paused_ms": 10 ** 12},
        )
        for fields in cases:
            with self.subTest(fields=fields), self.assertLogs(PLAYBACK, level="WARNING"):
                record = await self.report(fields)
            record.assert_not_awaited()


# ================================================================================
# The Reply Pipeline
# ================================================================================
class PipelineCutOffTests(PipelineTestCase):
    """
    The reply pipeline tracks each reply the backend speaks, expects a report when it
    cuts one off, and asks the harness what to do with speech said over a reply.
    """
    # A web connection with one staged turn (the pipeline's stand-in commit saves the reply as message 2)
    def make_speaking_consumer(self) -> SimpleNamespace:
        consumer = make_consumer()
        consumer.use_backend_TTS = True
        consumer.session_id      = SESSION_ID
        consumer._broadcast_room = AsyncMock()
        consumer._staged_utterances.append(text="hello", words=None, timestamp=0.0)
        return consumer

    # Cancel a reply attempt once its speech stand-in has got as far as it goes
    async def cancel_while_speaking(self, consumer: SimpleNamespace, *, send_audio: bool) -> None:
        speaking = asyncio.Event()

        # Synthesize one piece, send some of it (or none), and keep "streaming" until cancelled
        async def slow_tts(text: str, send: Callable, response_id: int, language: object, on_first_audio: Callable, on_piece: Callable) -> None:
            on_piece(text, voice(1_000), SAMPLE_RATE, 1, 16)
            if send_audio: await send("a chunk of audio")
            speaking.set()
            await asyncio.Event().wait()

        with patch(f"{HELPERS}.synthesize_and_stream_tts", new=slow_tts):
            attempt = asyncio.create_task(ChatHandler._execute_response(consumer))
            await speaking.wait()
            attempt.cancel()
            await asyncio.gather(attempt, return_exceptions=True)

    # A reply cancelled after some of its audio went out waits for the client to say how much was heard
    async def test_a_reply_cancelled_during_its_audio_expects_the_clients_report(self) -> None:
        consumer = self.make_speaking_consumer()
        await self.cancel_while_speaking(consumer, send_audio=True)

        self.assertEqual(consumer._cut_off_pending.response_id, 2)
        self.assertFalse(consumer._cut_off_pending.recorded.is_set())
        self.assertEqual(json.loads(consumer.send.await_args.args[0]), {"type": "cancel_audio"})
        self.assertFalse(consumer._sent_replies[2].sending)

    # A reply cancelled before any of its audio went out is recorded as unheard by the backend itself
    async def test_a_reply_cancelled_before_any_audio_is_recorded_as_unheard(self) -> None:
        consumer = self.make_speaking_consumer()
        with patch(f"{CUT_OFF}.db_s2a", new=lambda function: AsyncMock()):
            await self.cancel_while_speaking(consumer, send_audio=False)
            await settle_cut_off(consumer)

        consumer._broadcast_room.assert_awaited_once_with({"type": "reply_cut_off", "data": {"response_id": 2, "content": "—"}})
        self.assertEqual(consumer._sent_replies, {})

    # A reply cancelled while it was being saved will never be spoken, so it is recorded as unheard too
    async def test_a_reply_cancelled_while_it_is_saved_is_recorded_as_unheard(self) -> None:
        consumer = self.make_speaking_consumer()
        saving, saved = asyncio.Event(), asyncio.Event()

        # Hold the save open until the test has cancelled the attempt
        async def slow_commit(*args: object, **kwargs: object) -> tuple[SimpleNamespace, SimpleNamespace]:
            saving.set()
            await saved.wait()
            return SimpleNamespace(id=1), SimpleNamespace(id=2)

        with patch(f"{HELPERS}.commit_chat_exchange", new=slow_commit), patch(f"{CUT_OFF}.db_s2a", new=lambda function: AsyncMock()):
            attempt = asyncio.create_task(ChatHandler._execute_response(consumer))
            await saving.wait()
            attempt.cancel()
            saved.set()
            await asyncio.gather(attempt, return_exceptions=True)
            await settle_cut_off(consumer)

        consumer._broadcast_room.assert_awaited_once_with({"type": "reply_cut_off", "data": {"response_id": 2, "content": "—"}})
        self.assertEqual(consumer.harness.recorder.events[-1], ("cancelled", True))

    # Stopping a reply whose audio has all gone out drops it on the client, and tells the harness it was cancelled
    async def test_stopping_a_reply_that_has_gone_out_drops_it_on_the_client(self) -> None:
        consumer = self.make_speaking_consumer()
        attempt  = TurnAttempt(context=[], user_text="hello", trigger="automatic", publish_mood=AsyncMock(), publish_plan=AsyncMock())
        sent     = track_sent_reply(consumer, REPLY_ID, REPLY, REPLY_TS, attempt, ResponseOutcome(message=REPLY))
        sent.audio_sent = True

        ChatHandler.cut_off_reply(consumer, REPLY_ID)
        await asyncio.sleep(0)
        self.assertEqual(json.loads(consumer.send.await_args.args[0]), {"type": "cancel_audio"})
        self.assertEqual(consumer._cut_off_pending.response_id, REPLY_ID)
        self.assertEqual(consumer.harness.recorder.events, [("cancelled", True)])

    # Stopping a reply whose audio is still going out cancels the task sending it (once), which does the rest
    async def test_stopping_a_reply_still_being_sent_cancels_its_task(self) -> None:
        consumer = self.make_speaking_consumer()
        sent     = track_sent_reply(consumer, REPLY_ID, REPLY, REPLY_TS, attempt=None, outcome=None)
        sent.sending, sent.task = True, running_task()

        ChatHandler.cut_off_reply(consumer, REPLY_ID)
        sent.task.cancelling.return_value = 1
        ChatHandler.cut_off_reply(consumer, REPLY_ID)
        sent.task.cancel.assert_called_once_with()
        consumer.send.assert_not_awaited()

    # A reply the client dropped by itself is already being recorded: stopping it again does nothing
    async def test_stopping_a_reply_the_client_already_dropped_does_nothing(self) -> None:
        consumer = self.make_speaking_consumer()
        ChatHandler.cut_off_reply(consumer, REPLY_ID)
        await asyncio.sleep(0)

        consumer.send.assert_not_awaited()
        self.assertIsNone(consumer._cut_off_pending)
        self.assertEqual(consumer.harness.recorder.events, [])

    # While the harness weighs speech against the reply being heard, new speech reaches it without cancelling that reply
    async def test_speech_the_harness_is_weighing_does_not_cancel_the_reply(self) -> None:
        consumer = make_consumer()
        consumer.harness.weighs_speech = lambda: True
        consumer._pending_response_task, consumer._pending_response_trigger = running_task(), "automatic"

        handle_interim(consumer, make_interim("not"))
        consumer._pending_response_task.cancel.assert_not_called()
        self.assertEqual(consumer.harness.recorder.events, [("interim", "not", True)])

    # A sign of listening said over a reply is saved on its own: nothing is staged, echoed, cancelled, or answered
    async def test_a_backchannel_is_saved_on_its_own(self) -> None:
        consumer = make_consumer()
        consumer.use_backend_STT        = True
        consumer.harness.route_speech   = lambda text: "backchannel"
        consumer._pending_response_task = reply = running_task()

        with patch(f"{HELPERS}.commit_backchannel", new=AsyncMock(return_value=SimpleNamespace(id=5))) as commit:
            await ChatHandler.stage_and_schedule(consumer, "Mm-hmm.", 0.0, None)

        commit.assert_awaited_once_with(consumer, "Mm-hmm.", ANY)
        self.assertEqual(len(consumer._staged_utterances), 0)
        self.assertIs(consumer._pending_response_task, reply)
        reply.cancel.assert_not_called()
        consumer.send.assert_not_awaited()

    # Words that wait for the reply being heard are staged and echoed, but they cancel nothing and start no reply
    async def test_words_that_wait_for_the_reply_are_staged_without_a_reply(self) -> None:
        consumer = make_consumer()
        consumer.use_backend_STT        = True
        consumer.harness.route_speech   = lambda text: "hold"
        consumer._pending_response_task = reply = running_task()

        await ChatHandler.stage_and_schedule(consumer, "Not pizza.", 0.0, None)

        self.assertEqual([item.text for item in consumer._staged_utterances], ["Not pizza."])
        self.assertEqual(json.loads(consumer.send.await_args.args[0])["type"], "user_utt")
        self.assertIs(consumer._pending_response_task, reply)
        reply.cancel.assert_not_called()
        self.assertEqual(consumer._stt_progress_revision, 0)


# ================================================================================
# Backchannels
# ================================================================================
class BackchannelTests(unittest.IsolatedAsyncioTestCase):
    # A backchannel is saved with its source and shown to listeners, and never joins the LLM context
    async def test_a_backchannel_is_saved_and_shown_but_stays_out_of_the_context(self) -> None:
        consumer = SimpleNamespace(session_id=SESSION_ID, context_buffer=[], _broadcast_room=AsyncMock())
        add      = AsyncMock(return_value=SimpleNamespace(id=5))
        with patch(f"{MESSAGES}.db_s2a", new=Mock(return_value=add)):
            message = await commit_backchannel(consumer, "Mm-hmm.", 5.0)

        self.assertEqual(message.id, 5)
        add.assert_awaited_once_with(SESSION_ID, "user", "Mm-hmm.", source="backchannel")
        consumer._broadcast_room.assert_awaited_once_with({"type": "message", "data": {"id": 5, "role": "user", "content": "Mm-hmm.", "ts": 5.0, "source": "backchannel"}})
        self.assertEqual(consumer.context_buffer, [])
