"""Focused checks for published activity discovery and WebSocket selection."""
from unittest.mock import AsyncMock, Mock, patch

from channels.db import database_sync_to_async as db_s2a
from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase
from rest_framework.test import APIClient

from chat_app.models import Account, Activity, ChatSession, Profile, UserSettings
from chat_app.services.activity_services.schema import StateDefinition
from chat_app.services.db_services import ChatService
from chat_app.websocket.harnesses.activity.repository import load_definition
from chat_app.websocket.routing import websocket_urlpatterns


class ActivityConnectionTests(TransactionTestCase):
    """Exercise real routing and database reads with speech and analysis replaced."""

    def setUp(self):
        """Create a participant and small published fixtures; composition is tested separately."""
        self.user = get_user_model().objects.create_user(username="activity_participant")
        self.profile = Profile.objects.create(account=Account.objects.create(user=self.user, role="patient"))
        UserSettings.objects.create(profile=self.profile)
        spec = StateDefinition(goals=[{"id": "topic", "description": "Discuss the topic", "actor": "user"}]).model_dump()
        for name in ("memory_activity", "week1_day1", "week1_day2"):
            Activity.objects.create(name=name, published_revision=1, published_definition={
                "title": name, "states": [{"name": "main_topic", "instructions": f"Discuss {name}.", "spec": spec}],
            })
        Activity.objects.create(name="draft_only")
        recorder = Mock()
        recorder.return_value.finalize.return_value = None
        for replacement in (
            patch("chat_app.websocket.consumers.consumers.SpeechToTextProvider", new=Mock()),
            patch("chat_app.websocket.consumers.consumers.SessionAudioRecorder", new=recorder),
            patch.object(ChatService, "close_session", new=AsyncMock()),
        ):
            replacement.start()
            self.addCleanup(replacement.stop)

    def socket(self, path):
        """Supply the authenticated identity and options normally provided by middleware."""
        socket = WebsocketCommunicator(URLRouter(websocket_urlpatterns), path)
        socket.scope.update({"user": self.user, "source": "reachyrobot", "chat_type": "activity",
                             "condition": None, "variant": None})
        return socket

    def test_choices_require_authentication_and_hide_drafts(self):
        """Participants see published names/titles while the composer remains staff-only."""
        client = APIClient()
        self.assertEqual(client.get("/api/activities/published/").status_code, 401)
        client.force_authenticate(self.user)
        Activity.objects.filter(name="week1_day1").update(title="An unpublished title")
        self.assertEqual(client.get("/api/activities/published/").json(), [
            {"name": name, "title": name} for name in ("memory_activity", "week1_day1", "week1_day2")
        ])
        self.assertEqual(client.get("/api/activities/").status_code, 403)

    async def test_named_and_default_routes_load_the_requested_activity(self):
        """Each route loads the selected activity through the actual database loader."""
        for path, name in (("/ws/chat/activity/week1_day1/", "week1_day1"),
                           ("/ws/chat/activity/week1_day2/", "week1_day2"),
                           ("/ws/chat/activity/", "memory_activity")):
            with self.subTest(path=path), patch(
                "chat_app.websocket.harnesses.activity.harness.load_definition", new_callable=AsyncMock, wraps=load_definition,
            ) as load:
                socket = self.socket(path)
                try:
                    self.assertTrue((await socket.connect(timeout=5))[0])
                    # A command acknowledgement confirms session initialization has finished.
                    await socket.send_json_to({"type": "command", "data": {"id": "ready", "name": "get_control_state"}})
                    frame = await socket.receive_json_from(timeout=5)
                    self.assertEqual(frame["type"], "command_ack")
                    self.assertTrue(frame["data"]["ok"])
                    self.assertEqual(load.await_args.args[0], name)
                    self.assertEqual(await db_s2a(ChatSession.objects.filter(profile=self.profile, is_active=True).count)(), 1)
                finally:
                    await socket.disconnect(timeout=5)

    async def test_unavailable_activity_does_not_replace_an_active_session(self):
        """Missing or unpublished selections are rejected before session takeover."""
        active = await db_s2a(ChatService.get_or_create_active_session)(
            self.user, source="reachyrobot", chat_type="unguided", condition="", variant="",
        )
        for name in ("missing_activity", "draft_only"):
            with self.subTest(activity=name):
                socket = self.socket(f"/ws/chat/activity/{name}/")
                self.assertEqual(await socket.connect(timeout=5), (False, 4006))
                await socket.disconnect(timeout=5)
                self.assertTrue(await db_s2a(ChatSession.objects.filter(pk=active.pk, is_active=True).exists)())
        self.assertEqual(await db_s2a(ChatSession.objects.count)(), 1)
