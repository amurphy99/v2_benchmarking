"""
Validate optional assistant playback events received from a primary frontend.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.consumers.processing.playback`

Any of the "frontend" clients (web app, robots, etc.) can report back when an
assistant message (audio from TTS) actually begins and/or finishes playing. This
is fully optional though -- clients don't have to send these messages at all.

Example format for the JSON:
{
  "type": "tts_playback",
  "data": {
    "responseId" : 123,
    "state"      : "started"
  }
}

* responseId -> The database ID of the assistant ChatMessage (the backend 
                includes it in both llm_response and audio_chunk messages).
* state      -> Send a message with "started" when you begin TTS playback, and
                a message with "finished" when TTS playback completes.

NOTE: You don't need to send a timestamp with the message -- all timestamps are
      marked from the backend to keep a single relative timeframe. These events
      fill the assistant ChatMessage's normal `start_ts` and `end_ts` fields.

Each accepted event is also passed to the chat type's harness, whose cues can time
the user's silence from the end of the reply, and counts as the chat being used,
so it doesn't go idle (`idle.py`). A reply's "started" event also adds
the delay the user heard to its timing (`services/reply_timing.py`). Both the
message's timestamp and that delay use the moment the event arrived, so a save that
waits for the database never makes them late.

A client that plays backend TTS also reports a reply whose audio it dropped
partway (`"state": "cut_off"`), with how much of the reply's audio was heard
(`heard_ms`) and how long it had been paused first (`paused_ms`). That reply is
trimmed to the words heard (`services/reply_cut_off.py`).

"""
from __future__  import annotations
from datetime    import datetime, timezone
from typing      import TYPE_CHECKING
from channels.db import database_sync_to_async as db_s2a

import logging
logger = logging.getLogger(__name__)

# From this project
from ....services.db_services   import ChatService
from ....services.logging_utils import RESET, CC_MAIN
from  ...services.bg_helpers    import fire_and_log
from  ...services.reply_cut_off import forget_sent_reply, record_cut_off
from  ...services.reply_timing  import finish_reply_timing

if TYPE_CHECKING: from ..consumers import ChatConsumer

# Accepted assistant playback lifecycle events
PLAYBACK_STATES = {"started", "finished", "cut_off"}

# Longest audio position or pause a cut-off report may carry
PLAYBACK_MAX_REPORT_MS = 3_600_000


# ================================================================================
# Validate one best-effort playback timestamp update from a frontend
# ================================================================================
async def handle_playback_event(consumer: ChatConsumer, data: dict[str, object]) -> None:
    # 1) When the event arrived is the moment it reports (the save below can wait for the database)
    received_at = datetime.now(timezone.utc)

    # 2) Extract the inner event dictionary from the incoming payload
    payload = data.get("data", {})
    if not isinstance(payload, dict): return

    # 3) Validate that the response ID is a valid integer and the state is recognized
    response_id = payload.get("responseId")
    state       = payload.get("state"     )
    if (isinstance(response_id, bool)) or (not isinstance(response_id, int)) or (state not in PLAYBACK_STATES):
        logger.warning(f"{CC_MAIN} Ignoring invalid assistant playback event.{RESET}")
        return

    # 4) A reply dropped partway is trimmed to the words heard, from its audio position
    #    (a valid report means the chat is in use, as the reply's audio was)
    if state == "cut_off":
        heard_ms, paused_ms = payload.get("heard_ms"), payload.get("paused_ms")
        if not (_is_report_ms(heard_ms) and _is_report_ms(paused_ms)):
            logger.warning(f"{CC_MAIN} Ignoring a cut-off report without a valid audio position.{RESET}")
            return
        consumer.idle.note_activity()
        await record_cut_off(consumer, response_id, heard_ms, paused_ms, received_at)
        return

    # 5) Persist the playback transition in the database for this active session
    updated = await db_s2a(ChatService.mark_assistant_playback)(
        consumer.session_id, response_id, state, received_at,
    )

    # 6) Log a warning if the response ID did not match any entry for this session
    if not updated:
        logger.warning(f"{CC_MAIN} Ignoring playback event for an unrelated assistant response.{RESET}")
        return

    # 7) Note the chat is in use, and let the chat type's harness hear that the reply's audio started or finished
    #    (so does the voice detector, which tells a voice heard over the avatar's from one in quiet)
    consumer.idle.note_activity()
    consumer.harness.on_playback(response_id, state)
    consumer.voice_detector.note_avatar(state == "started", received_at)

    # 8) Audio that started completes the reply's timing (saved and sent off the receive loop)
    if state == "started": fire_and_log(finish_reply_timing(consumer, response_id, received_at), name="playback::reply_timing")

    # A reply that finished can no longer be cut off, and the avatar is quiet from here
    else:
        consumer._avatar_quiet_at = received_at
        forget_sent_reply(consumer, response_id)


# A whole number of milliseconds a cut-off report may carry (`bool` is an `int`, so it never counts)
def _is_report_ms(value: object) -> bool:
    return isinstance(value, int) and (not isinstance(value, bool)) and (0 <= value <= PLAYBACK_MAX_REPORT_MS)
