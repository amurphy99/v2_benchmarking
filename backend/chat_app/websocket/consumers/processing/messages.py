"""
Commit chat messages and publish them to the active WebSocket session.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.consumers.processing.messages`

Keep database writes, the in-memory LLM context, and listener broadcasts in the
same operation so every committed message is reflected consistently.

Chat messages are generally always paired with a response (user says something,
assistant responds). We save those together because the LLM response can be
cancelled if the user says something again before it is ready. In this case, we
put the user's speech back into our storage and append the new speech on top of
it. We don't want to commit user utterances to the DB until we are sure that
this won't happen. Once we know that the assistant's response went through, then
we can go ahead and save both together.

Words the user says over the avatar's voice only to show they are listening
("mm-hm") are saved on their own as a backchannel: they get no reply, and they
never join the LLM context (`commit_backchannel`).

"""
from __future__  import annotations
from channels.db import database_sync_to_async as db_s2a
from typing      import TYPE_CHECKING

import logging
logger = logging.getLogger(__name__)

# From this project
from ....services.db_services   import ChatService
from ....services.logging_utils import RESET, CC_MAIN, CC_H, CC_R, ROBO_MSG, USER_MSG

if TYPE_CHECKING:
    from ....models  import ChatMessage
    from ..consumers import ChatConsumer

# `ChatMessage.source` of words said only to show the user was listening (`api/models.ts` copies it)
MESSAGE_SOURCE_BACKCHANNEL = "backchannel"


# ================================================================================
# Commit ChatMessage objects
# ================================================================================
async def commit_chat_message(
    consumer      : ChatConsumer,        # Active chat connection that owns the session state
    role          : str,                 # Message author (currently "user" or "assistant")
    text          : str,                 # Final message text to persist and publish
    timestamp     : float,               # Timestamp used by the context and listener broadcast
    task_snapshot : dict | None = None,  # Private task history saved in the same transaction
    timing        : dict | None = None,  # How long an assistant reply took (`services/reply_timing.py`)
) -> ChatMessage:
    """
    Persist one standalone message before adding it to the local context and
    publishing it. This path is used for unanswered user speech flushed during
    disconnect, for manually supplied assistant responses, and for a harness turn
    with no user speech.
    """
    message = await db_s2a(ChatService.add_message)(consumer.session_id, role, text, task_snapshot=task_snapshot, timing=timing)
    await _publish_chat_message(consumer, role, text, timestamp, message.id)
    return message

# --------------------------------------------------------------------------------
# Commit a matched response turn without allowing a partial database write
# --------------------------------------------------------------------------------
async def commit_chat_exchange(
    consumer            : ChatConsumer,        # Active chat connection that owns the session state
    user_text           : str,                 # Finalized user text used for response generation
    user_timestamp      : float,               # User timestamp used by context and listeners
    assistant_text      : str,                 # Completed assistant response
    assistant_timestamp : float,               # Assistant timestamp used by context and listeners
    task_snapshot       : dict | None = None,  # Private task history saved with the exchange
    timing              : dict | None = None,  # How long the reply took (`services/reply_timing.py`)
) -> tuple[ChatMessage, ChatMessage]:
    """
    Persist a matching user/assistant exchange in one database transaction, then
    publish both messages in their original order. Normal cancellable responses use
    this path only after response generation succeeds.
    """
    user_message, assistant_message = await db_s2a(ChatService.add_exchange)(consumer.session_id, user_text, assistant_text, task_snapshot=task_snapshot, timing=timing)
    await _publish_chat_message(consumer, "user",           user_text,      user_timestamp,      user_message.id)
    await _publish_chat_message(consumer, "assistant", assistant_text, assistant_timestamp, assistant_message.id)
    return user_message, assistant_message


# Save words the user said over the avatar's voice only to show they were listening
async def commit_backchannel(consumer: ChatConsumer, text: str, timestamp: float) -> ChatMessage:
    """
    It gets no reply and never joins the LLM context: a "yeah" over the avatar's voice must
    not read as an answer to its next question. Listeners still see it, marked by `source`.
    """
    message = await db_s2a(ChatService.add_message)(consumer.session_id, "user", text, source=MESSAGE_SOURCE_BACKCHANNEL)
    logger.info(f"{CC_MAIN} Saved a {CC_H}backchannel{CC_R} (no reply, and not in the context): {USER_MSG}\"{text}\"{RESET}")
    await _broadcast_chat_message(consumer, {"id": message.id, "role": "user", "content": text, "ts": timestamp, "source": MESSAGE_SOURCE_BACKCHANNEL})
    return message


# --------------------------------------------------------------------------------
# Update local context & listeners for a message already saved to the database
# --------------------------------------------------------------------------------
async def _publish_chat_message(
    consumer   : ChatConsumer,  # Active chat connection that owns the context and groups
    role       : str,           # Message author used by the context and client payload
    text       : str,           # Persisted message text
    timestamp  : float,         # Timestamp included with the published message
    message_id : int,           # The saved message (a later frame about it names this id)
) -> None:
    # Update the fixed-size in-memory context used for later responses
    consumer.context_buffer.append((role, text, timestamp))
    if len(consumer.context_buffer) > consumer.MAX_CONTEXT: consumer.context_buffer.pop(0)

    # Log the completed update
    message_style = USER_MSG if (role == "user") else ROBO_MSG
    logger.info((
        f"{CC_MAIN} New {CC_H}{role:9}{CC_R} message processed "
        f"({CC_H}context size: {len(consumer.context_buffer)}/{consumer.MAX_CONTEXT}{CC_R}): "
        f"{message_style}\"{text}\"{RESET}"
    ))

    # Broadcast the final client-facing frame; both the primary and the listeners relay it as-is
    await _broadcast_chat_message(consumer, {"id": message_id, "role": role, "content": text, "ts": timestamp})


# Send one saved message's frame to the primary client and every listener
async def _broadcast_chat_message(consumer: ChatConsumer, data: dict[str, object]) -> None:
    # A listener failure must not invalidate a message already saved to the database
    try: await consumer._broadcast_room({"type": "message", "data": data})
    except Exception: logger.exception(f"{CC_MAIN} Failed to broadcast saved {data['role']} message.{RESET}")

