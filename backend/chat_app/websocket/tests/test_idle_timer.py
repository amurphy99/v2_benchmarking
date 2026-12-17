"""
A web app chat nobody uses pauses, then ends.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_idle_timer`

The idle timer runs on a stand-in connection with its limits cut to fractions
of a second. A quiet listening chat pauses once and later ends as `idle`. New
words, a final, a valid playback report, and an accepted command each start the
clock over; words that add nothing, a state read, a rejected command, and a
report that is malformed or names another chat's reply don't. A chat paused by
hand isn't paused again but still ends, a resume starts both clocks over, and a
timer that isn't running does nothing.

"""
from types         import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import asyncio, unittest

# From this project
from chat_app.services.db_services                    import ChatService
from chat_app.websocket.consumers.processing.commands import dispatch_command
from chat_app.websocket.consumers.processing.idle     import IdleTimer
from chat_app.websocket.consumers.processing.playback import handle_playback_event
from chat_app.websocket.consumers.processing.speech   import handle_final, handle_interim
from chat_app.websocket.harnesses.base                import FinalUtterance
from chat_app.websocket.tests.test_harness_hooks      import make_interim

# Where the timer looks up its limits, and where the playback handler sends a cut-off
IDLE     = "chat_app.websocket.consumers.processing.idle"
PLAYBACK = "chat_app.websocket.consumers.processing.playback"

# Limits short enough for a test, with room for a busy machine
PAUSE_SEC = 0.3  # Unused this long, a listening chat pauses
END_SEC   = 0.8  # Unused this long, the chat ends

# Waits counted from one moment: well before the pause limit, and past it but well before the end limit
SHORT_WAIT_SEC = 0.2
PAST_PAUSE_SEC = 0.45

# The reply this chat's playback reports name (any other id is another chat's reply)
REPLY_ID = 41


# One `tts_playback` frame as a client sends it
def playback_frame(response_id: object, state: str, **fields: object) -> dict[str, object]:
    return {"type": "tts_playback", "data": {"responseId": response_id, "state": state, **fields}}


# ================================================================================
# Idle Timer Tests
# ================================================================================
class IdleTimerTests(unittest.IsolatedAsyncioTestCase):
    # Cut the limits short, and replace the database and cut-off work a playback report reaches
    def setUp(self) -> None:
        for replacement in (
            patch(f"{IDLE}.CHAT_IDLE_PAUSE_SEC", PAUSE_SEC),
            patch(f"{IDLE}.CHAT_IDLE_END_SEC",   END_SEC),
            patch.object(ChatService, "mark_assistant_playback", side_effect=lambda session_id, response_id, state, at: (response_id == REPLY_ID)),
            patch(f"{PLAYBACK}.record_cut_off", new=AsyncMock()),
        ):
            replacement.start()
            self.addCleanup(replacement.stop)

    # A listening web app connection with its idle timer, which the test starts
    def make_consumer(self) -> SimpleNamespace:
        consumer = SimpleNamespace(
            session_id               = 7,
            streaming_active         = True,
            response_mode            = "automatic",
            save_audio               = False,
            harness                  = SimpleNamespace(features={}, prop_level="", weighs_speech=lambda: False, on_interim=Mock(), on_final=Mock(), on_playback=Mock()),
            stt_provider             = SimpleNamespace(start=Mock(), stop=Mock()),
            audio_recorder           = SimpleNamespace(resume=Mock(), pause=Mock()),
            voice_detector           = Mock(),
            send                     = AsyncMock(),
            end_chat                 = AsyncMock(),
            answer_staged            = AsyncMock(),
            _broadcast_stream_status = AsyncMock(),
            _close_scheduled         = False,
            _stt_progress_revision   = 0,
            _sent_replies            = {},
        )
        consumer.idle = IdleTimer(consumer)
        self.addCleanup(consumer.idle.stop)
        return consumer

    # Reach the connection with one frame or speech result, by what it is
    async def apply(self, consumer: SimpleNamespace, what: str) -> None:
        if   what == "new words"             : handle_interim(consumer, make_interim("go left", new_speech=True))
        elif what == "words adding nothing"  : handle_interim(consumer, make_interim("go left", new_speech=False))
        elif what == "a final"               : handle_final  (consumer, FinalUtterance(text="Go left at the lake.", words=()))
        elif what == "a playback report"     : await handle_playback_event(consumer, playback_frame(REPLY_ID,     "finished"))
        elif what == "a cut-off report"      : await handle_playback_event(consumer, playback_frame(REPLY_ID,     "cut_off", heard_ms=840, paused_ms=0))
        elif what == "a malformed report"    : await handle_playback_event(consumer, playback_frame(True,         "finished"))
        elif what == "another chat's report" : await handle_playback_event(consumer, playback_frame(REPLY_ID + 1, "finished"))
        elif what == "a bad cut-off report"  : await handle_playback_event(consumer, playback_frame(REPLY_ID,     "cut_off", heard_ms=-1, paused_ms=0))
        elif what == "an accepted command"   : await dispatch_command(consumer, {"id": "mode",  "name": "set_response_mode", "data": {"mode": "automatic"}})
        elif what == "a rejected command"    : await dispatch_command(consumer, {"id": "mode",  "name": "set_response_mode", "data": {"mode": "sometimes"}})
        elif what == "a state read"          : await dispatch_command(consumer, {"id": "state", "name": "get_control_state"})

    # --------------------------------------------------------------------------------
    # Quiet Chats
    # --------------------------------------------------------------------------------
    # A quiet listening chat pauses once at the pause limit, then ends as `idle` at the end limit, and nothing follows
    async def test_a_quiet_chat_pauses_once_then_ends(self) -> None:
        consumer = self.make_consumer()
        consumer.idle.start()

        # 1) Past the pause limit: it pauses, as the Pause button pauses it
        await asyncio.sleep(PAST_PAUSE_SEC)
        consumer.stt_provider.stop.assert_called_once_with()
        consumer._broadcast_stream_status.assert_awaited_once_with("paused")
        consumer.end_chat.assert_not_awaited()

        # 2) Past the end limit: it ends, and isn't paused again
        await asyncio.sleep(PAST_PAUSE_SEC)
        consumer.end_chat.assert_awaited_once_with(announce=True, reason="idle")
        consumer.stt_provider.stop.assert_called_once_with()

        # 3) Once it has ended, later speech starts nothing
        handle_final(consumer, FinalUtterance(text="Hello?", words=()))
        await asyncio.sleep(PAST_PAUSE_SEC)
        consumer.end_chat.assert_awaited_once()
        consumer.stt_provider.stop.assert_called_once_with()

    # --------------------------------------------------------------------------------
    # What Counts as Using a Chat
    # --------------------------------------------------------------------------------
    # New words, a final, a valid playback or cut-off report, and an accepted command each start the clock over
    async def test_each_use_starts_the_clock_over(self) -> None:
        for what in ("new words", "a final", "a playback report", "a cut-off report", "an accepted command"):
            with self.subTest(what):
                consumer = self.make_consumer()
                consumer.idle.start()
                await asyncio.sleep(SHORT_WAIT_SEC)
                await self.apply(consumer, what)

                # Past the pause limit counted from the start, but not from the use
                await asyncio.sleep(SHORT_WAIT_SEC)
                consumer.stt_provider.stop.assert_not_called()

                # Past it counted from the use too
                await asyncio.sleep(SHORT_WAIT_SEC)
                consumer.stt_provider.stop.assert_called_once_with()

    # Words that add nothing, a state read, a rejected command, and a report it drops leave the clock running
    async def test_what_adds_nothing_leaves_the_clock_running(self) -> None:
        cases = {
            "words adding nothing"  : False,  # Whether the playback handler warns as it drops the frame
            "a state read"          : False,
            "a rejected command"    : False,
            "a malformed report"    : True,
            "another chat's report" : True,
            "a bad cut-off report"  : True,
        }
        for what, warns in cases.items():
            with self.subTest(what):
                consumer = self.make_consumer()
                consumer.idle.start()
                await asyncio.sleep(SHORT_WAIT_SEC)

                if warns:
                    with self.assertLogs(PLAYBACK, level="WARNING"): await self.apply(consumer, what)
                else: await self.apply(consumer, what)

                # The pause comes on time, counted from the start
                await asyncio.sleep(SHORT_WAIT_SEC)
                consumer.stt_provider.stop.assert_called_once_with()

    # --------------------------------------------------------------------------------
    # Pausing and Resuming by Hand
    # --------------------------------------------------------------------------------
    # A chat paused by hand isn't paused again, and ends at the end limit counted from that pause
    async def test_a_chat_paused_by_hand_still_ends(self) -> None:
        consumer = self.make_consumer()
        consumer.idle.start()
        await asyncio.sleep(SHORT_WAIT_SEC)
        await dispatch_command(consumer, {"id": "pause", "name": "set_listening", "data": {"state": "paused"}})
        consumer.stt_provider.stop.assert_called_once_with()

        # A tenth of a second past the end limit counted from the start, but not from the pause
        await asyncio.sleep(END_SEC + 0.1 - SHORT_WAIT_SEC)
        consumer.end_chat.assert_not_awaited()
        consumer.stt_provider.stop.assert_called_once_with()

        # Past it counted from the pause too
        await asyncio.sleep(SHORT_WAIT_SEC)
        consumer.end_chat.assert_awaited_once_with(announce=True, reason="idle")

    # A resume after an idle pause starts both clocks over: the next pause, and the end
    async def test_a_resume_starts_both_clocks_over(self) -> None:
        consumer = self.make_consumer()
        consumer.idle.start()
        await asyncio.sleep(PAST_PAUSE_SEC)
        consumer.stt_provider.stop.assert_called_once_with()

        await dispatch_command(consumer, {"id": "resume", "name": "set_listening", "data": {"state": "active"}})
        consumer.stt_provider.start.assert_called_once_with()

        # Well before the next pause limit, counted from the resume
        await asyncio.sleep(SHORT_WAIT_SEC)
        consumer.stt_provider.stop.assert_called_once_with()

        # Past it: paused again, but past the old end limit with no end
        await asyncio.sleep(SHORT_WAIT_SEC)
        self.assertEqual(consumer.stt_provider.stop.call_count, 2)
        consumer.end_chat.assert_not_awaited()

    # --------------------------------------------------------------------------------
    # A Timer That Isn't Running
    # --------------------------------------------------------------------------------
    # A timer never started (a robot's chat), or stopped (a closing chat), does nothing whatever the chat hears
    async def test_a_timer_that_isnt_running_does_nothing(self) -> None:
        never_started = self.make_consumer()
        stopped       = self.make_consumer()
        stopped.idle.start()
        stopped.idle.stop()

        for consumer in (never_started, stopped):
            handle_final(consumer, FinalUtterance(text="Go left.", words=()))
        await asyncio.sleep(PAST_PAUSE_SEC)

        for consumer in (never_started, stopped):
            consumer.stt_provider.stop.assert_not_called()
            consumer.end_chat.assert_not_awaited()
