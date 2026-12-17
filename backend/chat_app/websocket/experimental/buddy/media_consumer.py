"""
Robot media socket: relay Buddy's camera, telemetry, state, and commands.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.experimental.buddy.media_consumer`

Buddy opens this second socket (`ws/buddy-media/`) when its Video button turns
on, naming the primary chat connection it belongs to, and closes it when Video
turns off. Images and telemetry go to the admin viewers of that chat session as
Buddy sent them. The backend keeps Buddy's newest state so a viewer that joins
late sees it at once.

Buddy turns Video off after 3 s without a command from the backend, so while
media runs the backend sends `get_media_state` every second (the heartbeat).
Every ack Buddy sends carries its state, which the viewers get too. A viewer's
command (a head look or drive, a wheel step or drive, a stop for either, the
frame rate) goes to Buddy under a backend ID, and Buddy's ack goes back to that
viewer alone.

Each heartbeat and each relayed command is timed from its send to Buddy's ack.
Those times, and an estimate of how far Buddy's clock is from the backend's, go
to viewers as `link` in every `media_status` frame.

The socket closes with 4004 when its chat connection ends. It hears that through
the chat connection's existing `stream_status: "ended"` broadcast to the monitor
group, so `ChatConsumer` needs no change.

"""
from __future__   import annotations
from collections  import deque
from dataclasses  import dataclass
from urllib.parse import parse_qs
from uuid         import uuid4

import asyncio, json, logging, time, weakref
logger = logging.getLogger(__name__)

from channels.generic.websocket import AsyncWebsocketConsumer

# From this project
from ....services            import logging_utils as lu
from  ...services.bg_helpers import fire_and_log
from    .config              import (
    BM_H, BM_R, BUDDY_TAG, CLOCK_OFFSET_SAMPLES, HEARTBEATS_AWAITED_KEEP, HELD_COMMANDS,
    MEDIA_HEARTBEAT_INTERVAL_SEC, MEDIA_PARENT_ENDED_CLOSE_CODE, MEDIA_PROTOCOL_VERSION, MEDIA_VIEWER_GROUP,
    RECENT_READING_SHARE, UNAUTHENTICATED_CLOSE_CODE,
)
from    .primary_hooks       import attach_media, connection_id_of, detach_media, live_primary, session_media_channel


# One viewer command that went to Buddy and waits for its ack
@dataclass(slots=True)
class RelayedCommand:
    name              : str         # Command name, shown with its timing
    viewer_command_id : str         # ID the asking page gave it (the ack returns under it)
    reply_channel     : str         # Channel of the viewer that asked
    sent              : float       # When it went to Buddy (monotonic seconds)
    page_rtt_ms       : int | None  # The asking page's own round trip to the backend (None before its first ping)


# Fold one reading into a recent average, which starts as the first reading
def recent_average(previous: float | None, reading: float) -> float:
    if previous is None: return reading
    return previous + ((reading - previous) * RECENT_READING_SHARE)


# ================================================================================
# Buddy Media Consumer
# ================================================================================
# One robot's media socket, bound to one primary chat connection
class BuddyMediaConsumer(AsyncWebsocketConsumer):
    # --------------------------------------------------------------------------------
    # Connect and Disconnect
    # --------------------------------------------------------------------------------
    # Accept a media socket that names this user's open chat connection
    async def connect(self) -> None:
        # Everything `disconnect` reads exists before a refusal
        self.user             = self.scope["user"]
        self.primary_ref      = None         # Weak reference to the chat connection's `ChatConsumer`
        self.session_id       = None         # Chat session that connection is running
        self.connection_id    = None         # Opaque `primary_connection_id`
        self.monitor_group    = None         # The chat connection's monitor group (heard only for "ended")
        self.viewer_group     = None         # Admin viewers of this chat session
        self.status           = "connected"  # "ready" after `media_start`
        self.media_session_id = None         # Assigned by each `media_start`
        self.robot_state      = None         # State from Buddy's newest ack
        self.heartbeat_task   = None
        self.heartbeat_count  = 0
        self.command_count    = 0
        self.last_held        = {}           # Newest body of each held command, by name (their repeats are not logged)
        self.images_forwarded = 0

        # Timing: what waits for Buddy's ack, and the running totals behind the averages
        self.heartbeats_sent = {}                                  # Heartbeat ID -> when it was sent (monotonic seconds, wall-clock ms)
        self.commands        = {}                                  # Backend command ID -> its `RelayedCommand`
        self.clock_samples   = deque(maxlen=CLOCK_OFFSET_SAMPLES)  # (round trip ms, clock offset ms) of recent heartbeats
        self.rtt_sum_ms      = 0                                   # Every timed heartbeat's round trip, added up
        self.rtt_count       = 0
        self.rtt_recent_ms   = None                                # Recent average of those round trips, unrounded
        self.total_sum_ms    = 0                                   # Every relayed command's total, added up (those that had one)
        self.total_count     = 0
        self.total_recent_ms = None                                # Recent average of those totals, unrounded

        # The timing every viewer sees (each `avg` covers this media socket's life; each `recent` leans on the newest readings)
        self.link = {
            "robot_rtt_ms"            : None,  # Newest heartbeat round trip
            "robot_rtt_recent_ms"     : None,
            "robot_rtt_avg_ms"        : None,
            "robot_clock_offset_ms"   : None,  # Buddy's clock minus the backend's
            "last_command"            : None,  # The newest relayed command: its name, Buddy's part, the page's part, and the total
            "command_total_recent_ms" : None,
            "command_total_avg_ms"    : None,
        }

        # Refuse an unknown account, or a chat connection that is not this user's open one
        if not self.user.is_authenticated: await self._refuse(UNAUTHENTICATED_CLOSE_CODE, "not authenticated"); return
        connection_id = parse_qs(self.scope["query_string"].decode())["primary_connection_id"][0]
        primary       = live_primary(connection_id, self.user.id)
        if primary is None: await self._refuse(MEDIA_PARENT_ENDED_CLOSE_CODE, "no open chat connection with that primary_connection_id"); return

        # This socket becomes the chat connection's media socket
        attach_media(primary, self.channel_name)
        self.primary_ref   = weakref.ref(primary)
        self.session_id    = primary.session_id
        self.connection_id = connection_id_of(primary)
        self.monitor_group = f"chat_{self.session_id}_mon"
        self.viewer_group  = MEDIA_VIEWER_GROUP.format(session_id=self.session_id)

        # Hear the chat connection's "ended" broadcast, then tell viewers the robot is here
        await self.channel_layer.group_add(self.monitor_group, self.channel_name)
        await self.accept()
        await self._broadcast_json(self._session_frame(self.status))
        logger.info(f"{BUDDY_TAG} Media socket connected for {BM_H}{self.user.username}{BM_R}, session {BM_H}{self.session_id}{BM_R}.{lu.RESET}")

    # Release the media slot and tell viewers the camera is gone (Buddy closes the socket when Video turns off)
    async def disconnect(self, code: int) -> None:
        if self.heartbeat_task is not None: self.heartbeat_task.cancel()

        # Free the chat connection's media slot (`connect` may have refused before taking it)
        primary = self.primary_ref() if (self.primary_ref is not None) else None
        if primary is not None: detach_media(primary, self.channel_name)

        # Tell viewers the camera is off, unless a newer media socket now serves this session
        # (its images are arriving, and a late "ended" from this one would hide them)
        if (self.viewer_group is not None) and (session_media_channel(self.session_id) is None): await self._broadcast_json(self._session_frame("ended"))
        if self.monitor_group is not None: await self.channel_layer.group_discard(self.monitor_group, self.channel_name)
        logger.info(f"{BUDDY_TAG} Media socket closed for session {BM_H}{self.session_id}{BM_R} (code {code}, {self.images_forwarded} images forwarded).{lu.RESET}")

    # Close before accepting, with one log line naming the reason
    async def _refuse(self, code: int, reason: str) -> None:
        logger.info(f"{BUDDY_TAG} Refused a media socket ({BM_H}{code}{BM_R}): {reason}.{lu.RESET}")
        await self.close(code=code)

    # --------------------------------------------------------------------------------
    # Chat Connection Events
    # --------------------------------------------------------------------------------
    # Of the monitor-group events it shares with the admin listeners, hear only `stream_status`
    async def dispatch(self, message: dict[str, object]) -> None:
        if message["type"].startswith("ws.") and (message["type"] != "ws.stream_status"): return
        await super().dispatch(message)

    # The chat connection ended or was replaced
    async def ws_stream_status(self, event: dict[str, object]) -> None:
        if event["data"]["status"] != "ended": return
        logger.info(f"{BUDDY_TAG} Chat connection for session {BM_H}{self.session_id}{BM_R} ended; closing its media socket.{lu.RESET}")
        await self.close(code=MEDIA_PARENT_ENDED_CLOSE_CODE)

    # --------------------------------------------------------------------------------
    # Receive From Buddy
    # --------------------------------------------------------------------------------
    # Images arrive as binary messages, everything else as JSON text
    async def receive(self, text_data: str | None = None, bytes_data: bytes | None = None) -> None:
        if bytes_data is not None: await self._forward_image(bytes_data)
        else:                      await self._route_json(text_data)

    # Pass one image to viewers exactly as Buddy sent it
    async def _forward_image(self, message: bytes) -> None:
        await self.channel_layer.group_send(self.viewer_group, {"type": "buddy.image", "bytes": message})
        self.images_forwarded += 1
        if self.images_forwarded == 1: logger.info(f"{BUDDY_TAG} First image for session {BM_H}{self.session_id}{BM_R} ({len(message)} bytes).{lu.RESET}")

    # Route one JSON message by its type (telemetry goes to viewers as the text Buddy sent)
    async def _route_json(self, text: str) -> None:
        message  = json.loads(text)
        msg_type = message["type"]
        if   msg_type == "command"     : await self._handle_command(message["data"])
        elif msg_type == "command_ack" : await self._take_ack      (message["data"])
        elif msg_type == "telemetry"   : await self.channel_layer.group_send(self.viewer_group, {"type": "buddy.json", "text": text})
        else: logger.info(f"{BUDDY_TAG} Ignoring a {msg_type} message from Buddy.{lu.RESET}")

    # Keep the state in Buddy's ack, time what it answers, and return a command's ack to the viewer that asked
    async def _take_ack(self, ack: dict[str, object]) -> None:
        received         = time.monotonic()
        self.robot_state = ack["state"]

        # An ack answers a heartbeat or a relayed command (an ID that is neither is only a state update)
        heartbeat = self.heartbeats_sent.pop(ack["id"], None)
        command   = self.commands       .pop(ack["id"], None)
        if heartbeat is not None: self._time_heartbeat(heartbeat, received, ack["state"])
        if command   is not None: self._time_command  (command,   received)

        # Viewers get the new state and timing; the viewer that asked also gets Buddy's answer under its own ID
        await self._broadcast_json(self._status_frame())
        if command is not None: await self._send_to(command.reply_channel, {"type": "command_ack", "data": {**ack, "id": command.viewer_command_id, "timing": self.link["last_command"]}})

    # --------------------------------------------------------------------------------
    # Link Timing
    # --------------------------------------------------------------------------------
    # One heartbeat's round trip, and how far Buddy's clock is from the backend's
    def _time_heartbeat(self, sent: tuple[float, float], received: float, state: dict[str, object]) -> None:
        """
        The round trip includes the time Buddy takes to get to the command, which
        can be most of one camera capture. The clock offset takes Buddy's clock
        reading as the middle of the round trip, so the quickest recent heartbeat
        gives the best estimate. The page uses it to work out how old an image is.
        """
        sent_mono, sent_wall_ms = sent
        rtt_ms = round((received - sent_mono) * 1_000)

        # The newest round trip, the recent average, and the average of every one so far
        self.rtt_sum_ms   += rtt_ms
        self.rtt_count    += 1
        self.rtt_recent_ms = recent_average(self.rtt_recent_ms, rtt_ms)
        self.link["robot_rtt_ms"       ] = rtt_ms
        self.link["robot_rtt_recent_ms"] = round(self.rtt_recent_ms)
        self.link["robot_rtt_avg_ms"   ] = round(self.rtt_sum_ms / self.rtt_count)

        # `robot_time_ms` is optional on the wire: a robot build from before it leaves the offset unknown
        robot_time_ms = state.get("robot_time_ms")
        if robot_time_ms is None: return
        self.clock_samples.append((rtt_ms, round(robot_time_ms - (sent_wall_ms + (rtt_ms / 2)))))
        self.link["robot_clock_offset_ms"] = min(self.clock_samples)[1]

    # One relayed command's time: Buddy's part, the asking page's own round trip, and their sum
    def _time_command(self, command: RelayedCommand, received: float) -> None:
        robot_ms = round((received - command.sent) * 1_000)
        total_ms = None if (command.page_rtt_ms is None) else (robot_ms + command.page_rtt_ms)
        self.link["last_command"] = {"name": command.name, "robot_ms": robot_ms, "page_rtt_ms": command.page_rtt_ms, "total_ms": total_ms}

        # Only a command with a total counts toward the averages (a page that has not pinged yet has none)
        if total_ms is None: return
        self.total_sum_ms   += total_ms
        self.total_count    += 1
        self.total_recent_ms = recent_average(self.total_recent_ms, total_ms)
        self.link["command_total_recent_ms"] = round(self.total_recent_ms)
        self.link["command_total_avg_ms"   ] = round(self.total_sum_ms / self.total_count)

    # --------------------------------------------------------------------------------
    # Media Start and the Heartbeat
    # --------------------------------------------------------------------------------
    # Answer `media_start` (the only command Buddy sends here) by starting a media session
    async def _handle_command(self, envelope: dict[str, object]) -> None:
        name = envelope["name"]
        if name != "media_start":
            await self._send_ack(envelope["id"], name, f"Unknown command: {name}")
            return

        # Each `media_start` gets a fresh media session ID
        self.media_session_id = uuid4().hex
        self.status           = "ready"
        self.robot_state      = None
        logger.info(f"{BUDDY_TAG} Media started for session {BM_H}{self.session_id}{BM_R}.{lu.RESET}")

        # Ack first, so Buddy hears it before the first heartbeat; then tell viewers
        await self._send_ack(envelope["id"], name, None)
        if self.heartbeat_task is None: self.heartbeat_task = fire_and_log(self._heartbeat(), name=f"buddy-media::heartbeat-{self.session_id}")
        await self._broadcast_json(self._session_frame(self.status))

    # Send one ack, carrying the backend's media state
    async def _send_ack(self, command_id: str, name: str, failure: str | None) -> None:
        state = {
            "protocol_version"      : MEDIA_PROTOCOL_VERSION,
            "media_session_id"      : self.media_session_id,
            "chat_session_id"       : str(self.session_id),
            "primary_connection_id" : self.connection_id,
            "status"                : self.status,
        }
        await self._send_json({"type": "command_ack", "data": {"id": command_id, "name": name, "ok": (failure is None), "message": failure, "state": state}})

    # Ask for Buddy's state every second while media runs (Buddy turns Video off after 3 s without a command)
    async def _heartbeat(self) -> None:
        while True:
            self.heartbeat_count += 1  # IDs never repeat on one connection
            command_id = f"hb-{self.heartbeat_count}"

            # Note when it went out, on both clocks (an unanswered one is dropped once enough newer ones wait)
            self.heartbeats_sent[command_id] = (time.monotonic(), time.time() * 1_000)
            while len(self.heartbeats_sent) > HEARTBEATS_AWAITED_KEEP: self.heartbeats_sent.pop(next(iter(self.heartbeats_sent)))

            await self._send_json({"type": "command", "data": {"id": command_id, "name": "get_media_state", "data": None}})
            await asyncio.sleep(MEDIA_HEARTBEAT_INTERVAL_SEC)

    # --------------------------------------------------------------------------------
    # Viewers
    # --------------------------------------------------------------------------------
    # A viewer joined: send it the media session and Buddy's newest state
    async def buddy_snapshot(self, event: dict[str, object]) -> None:
        await self._send_to(event["reply_channel"], self._session_frame(self.status))
        if self.robot_state is not None: await self._send_to(event["reply_channel"], self._status_frame())

    # A viewer's command: send it under a backend ID (viewer IDs can repeat across pages)
    async def buddy_command(self, event: dict[str, object]) -> None:
        self.command_count += 1
        command_id = f"cmd-{self.command_count}"
        self.commands[command_id] = RelayedCommand(
            name              = event["name"],
            viewer_command_id = event["viewer_command_id"],
            reply_channel     = event["reply_channel"],
            sent              = time.monotonic(),
            page_rtt_ms       = event["page_rtt_ms"],
        )
        await self._send_json({"type": "command", "data": {"id": command_id, "name": event["name"], "data": event["data"]}})

        # The page repeats a held command five times a second while a key is held, so log it only when it changes
        if event["name"] in HELD_COMMANDS:
            if event["data"] == self.last_held.get(event["name"]): return
            self.last_held[event["name"]] = event["data"]
        logger.info(f"{BUDDY_TAG} Command {BM_H}{event['name']}{BM_R} sent to Buddy for session {BM_H}{self.session_id}{BM_R}.{lu.RESET}")

    # Viewer frame for the media session's lifecycle
    def _session_frame(self, status: str) -> dict[str, object]:
        return {"type": "media_session", "data": {"status": status, "media_session_id": self.media_session_id}}

    # Viewer frame for Buddy's newest state and the link timing
    def _status_frame(self) -> dict[str, object]:
        return {"type": "media_status", "data": {"state": self.robot_state, "link": self.link}}

    # Send JSON to Buddy
    async def _send_json(self, frame: dict[str, object]) -> None:
        await self.send(text_data=json.dumps(frame))

    # Send JSON to every viewer of this session (serialized once for all of them)
    async def _broadcast_json(self, frame: dict[str, object]) -> None:
        await self.channel_layer.group_send(self.viewer_group, {"type": "buddy.json", "text": json.dumps(frame)})

    # Send JSON to one viewer
    async def _send_to(self, channel: str, frame: dict[str, object]) -> None:
        await self.channel_layer.send(channel, {"type": "buddy.json", "text": json.dumps(frame)})
