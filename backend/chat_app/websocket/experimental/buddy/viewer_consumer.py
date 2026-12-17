"""
Admin viewer socket: watch one chat session's robot and send it commands.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.experimental.buddy.viewer_consumer`

The admin robot page opens this (`ws/chat/<session_id>/media/`) beside the usual
listener socket. It uses the listener's access rules (who may see a participant's
camera), joins the session's viewer group, and forwards what Buddy's media socket
broadcasts: images as binary messages (Buddy's unchanged `BMV1` bytes), and
`media_session`, `media_status`, and `telemetry` as JSON.

The page sends `ping` (which also keeps the proxy from closing a quiet socket)
and robot commands: head looks and drives, wheel steps and drives, a stop for
each, and the frame rate. Anyone who may watch may send them. A command goes to
Buddy's media socket, and Buddy's ack comes back to this viewer alone. Each ping
carries the round trip the page measured from its last one, which the media
socket adds to a command's own time for the total the page shows.

The vision program (the `robot-navigation-v1` repository) connects here too, as
one more viewer. It reads the images, and what it finds goes to every other viewer
of the session as it sent it. The pages' commands to the program travel the same
way, and none of it reaches Buddy.

"""
from __future__ import annotations

import json, logging, time
logger = logging.getLogger(__name__)

from channels.db                import database_sync_to_async as db_s2a
from channels.generic.websocket import AsyncWebsocketConsumer

# From this project
from ....api.mixins    import can_access_chat_session
from ....models        import ChatSession
from ....services      import logging_utils as lu
from    .config        import BM_H, BM_R, BUDDY_TAG, MEDIA_VIEWER_GROUP, UNAUTHENTICATED_CLOSE_CODE, VIEWER_COMMANDS, VIEWER_FORBIDDEN_CLOSE_CODE, VIEWER_NOT_FOUND_CLOSE_CODE, VISION_FRAMES
from    .primary_hooks import session_media_channel


# ================================================================================
# Media Viewer Consumer
# ================================================================================
# One admin page watching one chat session's robot media
class MediaViewerConsumer(AsyncWebsocketConsumer):
    # Accept whoever may reach the session (the listener's rule, `api/mixins.can_access_chat_session`)
    async def connect(self) -> None:
        self.user         = self.scope["user"]
        self.session_id   = int(self.scope["url_route"]["kwargs"]["session_id"])
        self.viewer_group = None
        self.page_rtt_ms  = None  # The page's newest ping round trip, as it reported it (None before its first)

        # Same checks and close codes as the admin listener
        if not self.user.is_authenticated:                                            await self.close(code=UNAUTHENTICATED_CLOSE_CODE);  return
        if not await db_s2a(ChatSession.objects.filter(id=self.session_id).exists)(): await self.close(code=VIEWER_NOT_FOUND_CLOSE_CODE); return
        if not await db_s2a(can_access_chat_session)(self.user, self.session_id):     await self.close(code=VIEWER_FORBIDDEN_CLOSE_CODE); return

        # Join before accepting (group events wait until `connect` returns)
        self.viewer_group = MEDIA_VIEWER_GROUP.format(session_id=self.session_id)
        await self.channel_layer.group_add(self.viewer_group, self.channel_name)
        await self.accept()

        # Buddy's media socket sends the camera state; with none attached, say so
        channel = session_media_channel(self.session_id)
        if channel is not None: await self.channel_layer.send(channel, {"type": "buddy.snapshot", "reply_channel": self.channel_name})
        else:                   await self._send_json({"type": "media_session", "data": {"status": "none", "media_session_id": None}})
        logger.info(f"{BUDDY_TAG} Viewer {BM_H}{self.user.username}{BM_R} connected to session {BM_H}{self.session_id}{BM_R}.{lu.RESET}")

    # Leave the viewer group (a viewer never owns the chat or the robot's media)
    async def disconnect(self, code: int) -> None:
        if self.viewer_group is not None: await self.channel_layer.group_discard(self.viewer_group, self.channel_name)

    # --------------------------------------------------------------------------------
    # Receive From the Page
    # --------------------------------------------------------------------------------
    # Answer the latency ping, and pass commands on to Buddy and vision frames on to the other viewers
    async def receive(self, text_data: str | None = None, bytes_data: bytes | None = None) -> None:
        message = json.loads(text_data)
        if   message["type"] == "ping"    : await self._answer_ping  (message)
        elif message["type"] == "command" : await self._relay_command(message["data"])
        elif message["type"] in VISION_FRAMES: await self.channel_layer.group_send(self.viewer_group, {"type": "buddy.vision", "text": text_data, "sender": self.channel_name})

    # Echo the page's clock with the backend's, and keep the round trip the page measured last time
    async def _answer_ping(self, message: dict[str, object]) -> None:
        # `rtt_ms` is optional on the wire: a page has none to report before its first pong
        self.page_rtt_ms = message.get("rtt_ms")
        await self._send_json({"type": "pong", "client_ts": message["client_ts"], "server_ts": time.time()})

    # Pass one robot command to Buddy's media socket (Buddy's ack comes back through `buddy_json`)
    async def _relay_command(self, envelope: dict[str, object]) -> None:
        name    = envelope["name"]
        channel = session_media_channel(self.session_id)
        if name not in VIEWER_COMMANDS: await self._send_refusal(envelope["id"], name, f"Unknown command: {name}"); return
        if channel is None:             await self._send_refusal(envelope["id"], name, "Robot video is off");      return

        await self.channel_layer.send(channel, {
            "type"              : "buddy.command",
            "name"              : name,
            "data"              : envelope["data"],
            "viewer_command_id" : envelope["id"],
            "reply_channel"     : self.channel_name,
            "page_rtt_ms"       : self.page_rtt_ms,
        })

    # Ack a command that never reached Buddy (so there is no robot state or timing to report)
    async def _send_refusal(self, command_id: str, name: str, failure: str) -> None:
        await self._send_json({"type": "command_ack", "data": {"id": command_id, "name": name, "ok": False, "message": failure, "state": None, "timing": None}})

    # Send JSON to the page
    async def _send_json(self, frame: dict[str, object]) -> None:
        await self.send(text_data=json.dumps(frame))

    # --------------------------------------------------------------------------------
    # Forward Robot Media
    # --------------------------------------------------------------------------------
    # One camera image, as Buddy sent it
    async def buddy_image(self, event: dict[str, object]) -> None:
        await self.send(bytes_data=event["bytes"])

    # One JSON frame (session, state, telemetry, or a command's ack), already serialized
    async def buddy_json(self, event: dict[str, object]) -> None:
        await self.send(text_data=event["text"])

    # One vision frame, as another viewer sent it (the sender has it already)
    async def buddy_vision(self, event: dict[str, object]) -> None:
        if event["sender"] != self.channel_name: await self.send(text_data=event["text"])
