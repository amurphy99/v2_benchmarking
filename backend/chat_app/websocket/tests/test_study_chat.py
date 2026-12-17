"""
A study step's chat on its socket: what it runs, what is refused, how it ends.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_study_chat`

A study account opens a chat with `study_step` alone, and the step supplies the
chat type, condition, variant, every feature switch, and the level of the
avatar's prop. These tests connect
real chat sockets (with the recognizer, the recording, the sounds, and the
opening turn replaced) to check what such a chat records, that anything else a
study account or a `study_step` asks for closes with `4005`, that each way a
chat ends records its reason (going idle among them), and that a study
session's own moves end a chat going on in the step.

"""
from unittest.mock import AsyncMock, Mock, patch

import json

from channels.db      import database_sync_to_async as db_s2a
from channels.layers  import get_channel_layer
from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator

from django.contrib.auth import get_user_model
from django.test         import TransactionTestCase
from django.urls         import reverse

from rest_framework_simplejwt.tokens import AccessToken

# From this project
from chat_app.models                                import Account, ChatRun, ChatSession, Profile, StudySession, StudyStep, UserSettings
from chat_app.services.db_services                  import ChatService
from chat_app.services.study.sessions               import StudyService
from chat_app.tests.test_study_sessions             import ALL_OFF, PAGE, chat_step, make_protocol, make_study_account
from chat_app.websocket.consumers.utils.groups      import control_group_name
from chat_app.websocket.routing                     import websocket_urlpatterns
from chat_app.websocket.services.chatHelpers        import ChatHandler

# Logger the chat consumer writes each refused connection to
CONSUMER_LOGGER = "chat_app.websocket.consumers.consumers"

# Long enough for a socket to connect, answer, or close before a test gives up
SOCKET_TIMEOUT_SEC = 5

# The idle timer's module, where it looks up its limits, and limits short enough for a test
IDLE_MODULE         = "chat_app.websocket.consumers.processing.idle"
IDLE_TEST_PAUSE_SEC = 0.3  # Unused this long, a listening chat pauses
IDLE_TEST_END_SEC   = 0.8  # Unused this long, the chat ends


# ================================================================================
# Shared Setup
# ================================================================================
# A study account whose chats have their recognizer, recording, sounds, and opening turn replaced
class StudyChatTestCase(TransactionTestCase):
    def setUp(self) -> None:
        # The account's debug switch is on, which a study step's chat must not follow
        self.account = make_study_account("study_chat_p1", debug_mode=True)
        self.user    = self.account.account.user
        self.staff   = get_user_model().objects.create_user(username="study_chat_staff", is_staff=True)

        recorder_class = Mock()
        recorder_class.return_value.finalize.return_value = None
        for replacement in (
            patch("chat_app.websocket.consumers.consumers.SpeechToTextProvider", new=Mock()),
            patch("chat_app.websocket.consumers.consumers.SessionAudioRecorder", new=recorder_class),
            patch("chat_app.websocket.harnesses.features.backchannels.cue.synthesize_sounds", new=AsyncMock(return_value={})),
            patch.object(ChatService, "close_session",        new=AsyncMock(return_value=None)),
            patch.object(ChatHandler, "request_harness_turn", new=Mock(return_value=None)),
        ):
            replacement.start()
            self.addCleanup(replacement.stop)

    # --------------------------------------------------------------------------------
    # Sessions
    # --------------------------------------------------------------------------------
    # Start a session with these steps on the study account, and return the id of each step
    def start_session(self, steps: list[dict[str, object]], name: str = "Order A") -> list[int]:
        session = StudyService.start(profile=self.account, protocol=make_protocol(steps, name), participant_code="P07", is_pilot=False, notes="", started_by=self.staff)
        return list(session.steps.values_list("id", flat=True))

    # The latest chat the account opened, with its run
    def latest_chat(self) -> ChatSession:
        return ChatSession.objects.select_related("run").order_by("-id").first()

    # --------------------------------------------------------------------------------
    # Sockets
    # --------------------------------------------------------------------------------
    # Open a chat socket as the middleware fills it in (returns it, if accepted, and its close code)
    async def open_chat(self, study_step: str | None, *, user: object = None, chat_type: str | None = None, avatar: str = "", subtitles: str = "") -> tuple[WebsocketCommunicator, bool, object]:
        socket = WebsocketCommunicator(URLRouter(websocket_urlpatterns), "/ws/chat/")
        socket.scope.update({"user": user or self.user, "source": "webapp", "chat_type": chat_type, "condition": None, "variant": None, "avatar": avatar, "subtitles": subtitles, "study_step": study_step})
        accepted, code = await socket.connect(timeout=SOCKET_TIMEOUT_SEC)
        return socket, accepted, code

    # Open a study step's chat, which must be accepted, and wait until it is set up
    async def open_step(self, step_id: int, **setup: str) -> WebsocketCommunicator:
        """
        A socket is accepted before its chat's session exists. Its first ack comes only
        once the connection has finished setting up, so the chat is there to read or end.
        """
        socket, accepted, _ = await self.open_chat(str(step_id), **setup)
        self.assertTrue(accepted)
        await self.command(socket, "get_control_state", command_id="set-up")
        return socket

    # Read a socket until the backend closes it (returns the types of its frames, and the close code)
    async def until_closed(self, socket: WebsocketCommunicator) -> tuple[list[str], int]:
        frames : list[str] = []
        while True:
            output = await socket.receive_output(timeout=SOCKET_TIMEOUT_SEC)
            if output["type"] == "websocket.close": return frames, output["code"]
            frames.append(json.loads(output["text"])["type"])

    # Open an admin listener on one chat, as staff
    async def open_listener(self, chat_id: int) -> WebsocketCommunicator:
        listener = WebsocketCommunicator(URLRouter(websocket_urlpatterns), f"/ws/chat/{chat_id}/listen/")
        listener.scope["user"] = self.staff
        self.assertTrue((await listener.connect(timeout=SOCKET_TIMEOUT_SEC))[0])
        return listener

    # Read a socket until a frame of one type arrives, and return its body
    async def next_frame(self, socket: WebsocketCommunicator, frame_type: str) -> dict[str, object]:
        while True:
            frame = await socket.receive_json_from(timeout=SOCKET_TIMEOUT_SEC)
            if frame["type"] == frame_type: return frame["data"]

    # Send one command and return its ack's body
    async def command(self, socket: WebsocketCommunicator, name: str, *, data: object = None, command_id: str = "c-1") -> dict[str, object]:
        await socket.send_json_to({"type": "command", "data": {"id": command_id, "name": name, "data": data}})
        while True:
            ack = await self.next_frame(socket, "command_ack")
            if ack["id"] == command_id: return ack

    # Let the backend finish closing a chat, then say how it was recorded as ending
    async def end_reason_after(self, socket: WebsocketCommunicator) -> str:
        await socket.disconnect(timeout=SOCKET_TIMEOUT_SEC)
        chat = await db_s2a(self.latest_chat)()
        self.assertFalse(chat.is_active)
        return chat.end_reason


# ================================================================================
# What a Step's Chat Runs
# ================================================================================
class StudyStepChatTests(StudyChatTestCase):
    # The step supplies the chat type, condition, variant, and each switch, and its run names the step
    async def test_a_step_supplies_everything_its_chat_runs_with(self) -> None:
        switches = {**ALL_OFF, "backchannels": True}
        step_id, = await db_s2a(self.start_session)([chat_step(condition="no_cues", features=switches, subtitles=True, avatar="robot")])
        socket   = await self.open_step(step_id, avatar="smiley", subtitles="off")

        # The chat starts with the step's switches, whatever its condition would set (its avatar has no prop)
        state = (await self.command(socket, "get_control_state"))["state"]
        self.assertEqual((state["features"], state["prop"]), (switches, "none"))
        self.assertEqual(await self.end_reason_after(socket), "disconnected")

        # Its run: the step, what ran, and how the step said to show it (not what the client reported)
        chat = await db_s2a(self.latest_chat)()
        self.assertEqual((chat.chat_type, chat.run.condition, chat.run.variant, chat.run.features, chat.run.prop), ("speech_elicitation", "no_cues", "pet_person", switches, "none"))
        self.assertEqual((chat.run.study_step_id, chat.run.avatar, chat.run.subtitles, chat.run.language), (step_id, "robot", True, "en-US"))

        # A study step's chat is never a debug session, though the account's switch is on
        self.assertFalse(chat.debug_mode)

    # A step's prop level is its chat's, whatever its condition would start it at: with cues and no prop, the avatar
    # never picks its map up, the run records the level, and neither command of the chat's own can set another
    async def test_a_steps_prop_level_is_its_chats(self) -> None:
        step_id, = await db_s2a(self.start_session)([chat_step(chat_type="map_task", variant="demo", prop="none")])
        socket, accepted, _ = await self.open_chat(str(step_id))
        self.assertTrue(accepted)
        self.assertEqual((await self.next_frame(socket, "avatar_plan"))["steps"], [{"state": "idle"}])
        self.assertEqual((await self.command(socket, "get_control_state"))["state"]["prop"], "none")

        ack = await self.command(socket, "set_prop", data={"level": "used"}, command_id="prop")
        self.assertEqual((ack["ok"], ack["state"]["prop"]), (False, "none"))
        self.assertIn("study step", ack["message"])
        await socket.disconnect(timeout=SOCKET_TIMEOUT_SEC)

        chat = await db_s2a(self.latest_chat)()
        self.assertEqual((chat.chat_type, chat.run.condition, chat.run.prop), ("map_task", "cues", "none"))

    # A step that leaves the avatar to the account records the one the client showed
    async def test_an_avatar_the_step_leaves_open_is_the_clients(self) -> None:
        step_id, = await db_s2a(self.start_session)([chat_step()])
        await (await self.open_step(step_id, avatar="smiley", subtitles="on")).disconnect(timeout=SOCKET_TIMEOUT_SEC)
        chat = await db_s2a(self.latest_chat)()
        self.assertEqual((chat.run.avatar, chat.run.subtitles), ("smiley", False))

    # A chat type that records no run on its own records one as a study step
    async def test_an_open_conversation_step_records_a_run_too(self) -> None:
        step_id, = await db_s2a(self.start_session)([{"kind": "chat", "chat_type": "unguided"}])
        await (await self.open_step(step_id)).disconnect(timeout=SOCKET_TIMEOUT_SEC)
        chat = await db_s2a(self.latest_chat)()
        self.assertEqual((chat.chat_type, chat.run.study_step_id, chat.run.condition, chat.run.variant, chat.run.features, chat.run.prop), ("unguided", step_id, "", "", {}, ""))

    # A study step's chat keeps its switches: neither its own client nor a listener can change one
    async def test_a_study_chats_features_cannot_be_switched(self) -> None:
        step_id, = await db_s2a(self.start_session)([chat_step()])
        socket   = await self.open_step(step_id)
        listener = await self.open_listener((await db_s2a(self.latest_chat)()).id)

        # The listener is told the chat is a study step's, which is why its page locks the switches
        self.assertEqual((await self.next_frame(listener, "session_info"))["study_step"], step_id)

        for asker in (socket, listener):
            ack = await self.command(asker, "set_feature", data={"feature": "backchannels", "on": False}, command_id="switch")
            self.assertEqual((ack["ok"], ack["state"]["features"]["backchannels"]), (False, True))
            self.assertIn("study step", ack["message"])
        await listener.disconnect(timeout=SOCKET_TIMEOUT_SEC)
        await socket.disconnect(timeout=SOCKET_TIMEOUT_SEC)

    # Each connection is one more attempt at the step, and the earlier ones stay
    async def test_each_connection_is_another_attempt(self) -> None:
        step_id, = await db_s2a(self.start_session)([chat_step()])
        for _ in range(2): await (await self.open_step(step_id)).disconnect(timeout=SOCKET_TIMEOUT_SEC)
        self.assertEqual(await db_s2a(ChatRun.objects.filter(study_step_id=step_id).count)(), 2)


# ================================================================================
# What Is Refused
# ================================================================================
class StudyChatRefusalTests(StudyChatTestCase):
    # Open a chat that must be refused before it is accepted, and return its close code
    async def refused(self, study_step: str | None, **asked: object) -> object:
        with self.assertLogs(CONSUMER_LOGGER, level="WARNING"):
            socket, accepted, code = await self.open_chat(study_step, **asked)
        await socket.disconnect(timeout=SOCKET_TIMEOUT_SEC)
        self.assertFalse(accepted)
        return code

    # A study account opens no chat but its step's, and nobody else names a step
    async def test_a_study_account_and_a_step_only_go_together(self) -> None:
        page_id, task_id = await db_s2a(self.start_session)([PAGE, chat_step()])
        regular          = await db_s2a(get_user_model().objects.create_user)(username="study_chat_regular")
        await db_s2a(self.make_regular)(regular)

        # A study account without a step, with a chat of its own choosing, or with both
        self.assertEqual(await self.refused(None),                                    4005)
        self.assertEqual(await self.refused(None,         chat_type="map_task"),      4005)
        self.assertEqual(await self.refused(str(task_id), chat_type="map_task"),      4005)

        # Not an id, not a chat step, and not the step the session is on (it is still on its page of text)
        for study_step in ("abc", str(page_id), str(task_id)): self.assertEqual(await self.refused(study_step), 4005, study_step)

        # A regular account can't run someone's study step, and still opens its own chats
        self.assertEqual(await self.refused(str(task_id), user=regular), 4005)
        socket, accepted, _ = await self.open_chat(None, user=regular)
        self.assertTrue(accepted)
        await socket.disconnect(timeout=SOCKET_TIMEOUT_SEC)

        # Nothing refused left a chat behind
        self.assertEqual(await db_s2a(ChatSession.objects.filter(profile=self.account).count)(), 0)
        self.assertEqual(await db_s2a(ChatRun.objects.count)(), 0)

    # A regular participant's profile and settings
    def make_regular(self, user: object) -> None:
        UserSettings.objects.create(profile=Profile.objects.create(account=Account.objects.create(user=user, role="patient")))


# ================================================================================
# How a Chat Ends
# ================================================================================
class StudyChatEndTests(StudyChatTestCase):
    # The client's own end, a dropped connection, and a listener's command each record their reason
    async def test_each_way_a_chat_ends_records_its_reason(self) -> None:
        step_id, = await db_s2a(self.start_session)([chat_step()])

        # 1) The client's `end_chat`: the normal close, with no `chat_ended` (it asked)
        socket = await self.open_step(step_id)
        await socket.send_json_to({"type": "end_chat"})
        frames, code = await self.until_closed(socket)
        self.assertEqual((code, "chat_ended" in frames), (1000, False))
        self.assertEqual(await self.end_reason_after(socket), "client")

        # 2) The connection drops
        socket = await self.open_step(step_id)
        self.assertEqual(await self.end_reason_after(socket), "disconnected")

        # 3) A listener's `end_chat` command: it is acked, and the client is told with `chat_ended`
        socket   = await self.open_step(step_id)
        listener = await self.open_listener((await db_s2a(self.latest_chat)()).id)

        ack = await self.command(listener, "end_chat", command_id="end-1")
        self.assertEqual((ack["ok"], ack["name"]), (True, "end_chat"))
        frames, code = await self.until_closed(socket)
        self.assertEqual((code, frames[-1]), (1000, "chat_ended"))
        self.assertEqual(await self.end_reason_after(socket), "listener")
        await listener.disconnect(timeout=SOCKET_TIMEOUT_SEC)

    # The `end_chat` command from the chat's own client is acked first, then ends it as its frame would
    async def test_the_clients_own_end_chat_command_is_acked_then_ends_the_chat(self) -> None:
        step_id, = await db_s2a(self.start_session)([chat_step()])
        socket   = await self.open_step(step_id)
        ack      = await self.command(socket, "end_chat")
        self.assertTrue(ack["ok"])
        frames, code = await self.until_closed(socket)
        self.assertEqual((code, "chat_ended" in frames), (1000, False))
        self.assertEqual(await self.end_reason_after(socket), "client")

    # A step keeps the task's reveal from the participant unless it says to show it
    async def test_a_step_decides_whether_the_reveal_goes_out(self) -> None:
        for show_reveal in (False, True):
            step_id, = await db_s2a(self.start_session)([chat_step(show_reveal=show_reveal)], f"Reveal {show_reveal}")
            socket   = await self.open_step(step_id)
            await socket.send_json_to({"type": "end_chat"})
            frames, _ = await self.until_closed(socket)
            self.assertEqual("task_reveal" in frames, show_reveal)
            await socket.disconnect(timeout=SOCKET_TIMEOUT_SEC)
            await db_s2a(StudyService.end)(await db_s2a(StudySession.objects.get)(status="active"))

    # A chat nobody uses pauses, then ends as `idle`, with no reveal even where its step shows one
    async def test_a_chat_nobody_uses_pauses_then_ends_as_idle(self) -> None:
        step_id, = await db_s2a(self.start_session)([chat_step(show_reveal=True)])
        with patch(f"{IDLE_MODULE}.CHAT_IDLE_PAUSE_SEC", IDLE_TEST_PAUSE_SEC), patch(f"{IDLE_MODULE}.CHAT_IDLE_END_SEC", IDLE_TEST_END_SEC):
            socket       = await self.open_step(step_id)
            frames, code = await self.until_closed(socket)

        self.assertEqual((frames, code), (["stream_status", "chat_ended"], 1000))
        self.assertEqual(await self.end_reason_after(socket), "idle")

    # Skipping a step, restarting it, and ending its session each end the chat going on in it
    async def test_a_session_move_ends_the_chat_going_on_in_its_step(self) -> None:
        step_id, _ = await db_s2a(self.start_session)([chat_step(), PAGE])
        moves      = (
            lambda: StudyService.restart(StudyStep.objects.get(id=step_id)),
            lambda: StudyService.skip   (StudyStep.objects.get(id=step_id)),
        )
        for move in moves:
            socket = await self.open_step(step_id)
            await db_s2a(move)()
            frames, code = await self.until_closed(socket)
            self.assertEqual((code, frames[-1]), (1000, "chat_ended"))
            self.assertEqual(await self.end_reason_after(socket), "listener")

        # The step was skipped with its chat, and the session went on to its page of text
        self.assertEqual(await db_s2a(lambda: list(StudyStep.objects.order_by("position").values_list("status", flat=True)))(), ["skipped", "pending"])

    # A researcher's own request reaches the participant's chat: ending the session closes its socket
    async def test_a_researchers_request_ends_the_participants_chat(self) -> None:
        """
        The request goes through Django's ASGI handler in the loop the chat's socket runs
        in, as it does in the server, so this is the whole path: the view, the session
        service, the channel layer, and the chat consumer.
        """
        step_id, = await db_s2a(self.start_session)([chat_step()])
        socket   = await self.open_step(step_id)
        session  = await db_s2a(StudySession.objects.get)()

        # Signed in as staff, with a token made for this test's own login (sent as a header)
        response = await self.async_client.post(reverse("study_session-end", kwargs={"pk": session.id}), authorization=f"Bearer {AccessToken.for_user(self.staff)}")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ended_early")

        frames, code = await self.until_closed(socket)
        self.assertEqual((code, frames[-1]), (1000, "chat_ended"))
        self.assertEqual(await self.end_reason_after(socket), "listener")

    # The session page's End chat ends the chat and leaves its step where it is
    async def test_the_session_pages_end_chat_ends_only_the_chat(self) -> None:
        step_id, _ = await db_s2a(self.start_session)([chat_step(), PAGE])
        socket     = await self.open_step(step_id)
        session    = await db_s2a(StudySession.objects.get)()
        end_chat   = reverse("study_session-end-chat", kwargs={"pk": session.id, "step_id": step_id})
        signed_in  = {"authorization": f"Bearer {AccessToken.for_user(self.staff)}"}

        response = await self.async_client.post(end_chat, **signed_in)
        self.assertEqual(response.status_code, 200)
        frames, code = await self.until_closed(socket)
        self.assertEqual((code, frames[-1]), (1000, "chat_ended"))
        self.assertEqual(await self.end_reason_after(socket), "listener")

        # The step is still the one the session is on, and with no chat going on there is nothing to end
        self.assertEqual(await db_s2a(lambda: list(StudyStep.objects.order_by("position").values_list("status", flat=True)))(), ["pending", "pending"])
        self.assertEqual((await self.async_client.post(end_chat, **signed_in)).status_code, 400)

    # The event a session move sends reaches only the chat it names
    async def test_ending_one_chat_leaves_every_other_chat_open(self) -> None:
        step_id, = await db_s2a(self.start_session)([chat_step()])
        socket   = await self.open_step(step_id)
        chat     = await db_s2a(self.latest_chat)()

        await get_channel_layer().group_send(control_group_name(chat.id + 1), {"type": "ws.end_chat"})
        self.assertEqual((await self.command(socket, "get_control_state"))["ok"], True)
        await get_channel_layer().group_send(control_group_name(chat.id), {"type": "ws.end_chat"})
        self.assertEqual((await self.until_closed(socket))[1], 1000)
        self.assertEqual(await self.end_reason_after(socket), "listener")
