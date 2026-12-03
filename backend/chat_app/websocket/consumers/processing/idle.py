"""
Pause, then end, a chat nobody is using.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.consumers.processing.idle`

A forgotten tab would stream silence to Google speech recognition for as long
as it stays open, and keep its session open with it. The consumer notes each
sign of use here: new words from the user, the reply audio its client reports,
and any command but a state read. After `CHAT_IDLE_PAUSE_SEC` without one, a
listening chat pauses the way the Pause button pauses it (the Google stream
closes, and the web app stops its microphone). After `CHAT_IDLE_END_SEC`,
paused or not, the chat ends with the `idle` reason. Only the web app's chats
(`use_backend_STT`) start the timer (`ChatConsumer.connect`).

"""
from __future__ import annotations
from typing     import TYPE_CHECKING

import asyncio, logging
logger = logging.getLogger(__name__)

# From this project
from ....services.logging_utils import RESET, CC_MAIN, CC_H, CC_R
from  ...services.bg_helpers    import fire_and_log
from    .stream                 import set_streaming_active

if TYPE_CHECKING: from ..consumers import ChatConsumer

# How long a chat can go unused (`CLIENT_PROTOCOL.md` §3.10)
CHAT_IDLE_PAUSE_SEC = 120  # Before a listening chat pauses
CHAT_IDLE_END_SEC   = 300  # Before the chat ends, paused or not


# ================================================================================
# Idle Timer
# ================================================================================
# Pause a listening chat nobody uses, then end it
class IdleTimer:
    """
    One loop timer waits for the next deadline. Each sign of use moves it to the
    pause deadline, the earliest one, and the timer works out what is due when it
    fires, so a resume never leaves a later deadline waiting.
    """
    # Keep the connection, with the timer stopped
    def __init__(self, consumer: ChatConsumer) -> None:
        self.consumer = consumer
        self._used_at = 0.0    # When the chat was last used, on the loop's clock
        self._timer   = None   # The next check (an `asyncio.TimerHandle`)
        self._running = False  # Started, and not stopped or finished yet

    # Start counting from now
    def start(self) -> None:
        self._running = True
        self.note_activity()

    # The chat was just used: both limits count from now (nothing while the timer isn't running)
    def note_activity(self) -> None:
        if not self._running: return
        self._used_at = asyncio.get_running_loop().time()
        self._check_at(self._used_at + CHAT_IDLE_PAUSE_SEC)

    # The connection is closing: nothing pauses or ends the chat from here
    def stop(self) -> None:
        self._running = False
        if self._timer is not None: self._timer.cancel()

    # Wait for one deadline, in place of any the timer was waiting for
    def _check_at(self, when: float) -> None:
        if self._timer is not None: self._timer.cancel()
        self._timer = asyncio.get_running_loop().call_at(when, self._check)

    # End the chat or pause it once its limit has passed, else wait for the deadline still ahead
    def _check(self) -> None:
        quiet = asyncio.get_running_loop().time() - self._used_at

        # Unused through the end limit, paused or not: the chat ends
        if quiet >= CHAT_IDLE_END_SEC:
            logger.info(f"{CC_MAIN} Ending the chat: nobody used it for {CC_H}{quiet:.0f} s{CC_R}.{RESET}")
            self._running = False
            fire_and_log(self.consumer.end_chat(announce=True, reason="idle"), name="idle::end")

        # Unused through the pause limit while listening: it pauses, and the end limit is next
        elif self.consumer.streaming_active and (quiet >= CHAT_IDLE_PAUSE_SEC):
            logger.info(f"{CC_MAIN} Pausing listening: nobody used the chat for {CC_H}{quiet:.0f} s{CC_R}.{RESET}")
            fire_and_log(set_streaming_active(self.consumer, active=False), name="idle::pause")
            self._check_at(self._used_at + CHAT_IDLE_END_SEC)

        # Not yet: the pause deadline while listening, the end deadline while paused
        elif self.consumer.streaming_active: self._check_at(self._used_at + CHAT_IDLE_PAUSE_SEC)
        else:                                self._check_at(self._used_at + CHAT_IDLE_END_SEC)
