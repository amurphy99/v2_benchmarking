"""
Check what the admin listener sends for the primary consumer's monitor frames.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_listener_monitor_frames`

The primary chat consumer broadcasts two kinds of frame to a session's monitor
group (`ChatConsumer._broadcast_monitor`): an utterance's biomarker scores, and
each reply's timing. The listener reshapes the scores into rows like the ones in
`biomarker_history`, and passes a timing frame on unchanged. Each test sends the
monitor group the event the primary consumer would, and reads the listener.

"""
import json

from channels.layers     import get_channel_layer
from channels.routing    import URLRouter
from channels.testing    import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test         import TransactionTestCase

# From this project
from chat_app.models            import Account, ChatSession, Profile, UserSettings
from chat_app.websocket.routing import websocket_urlpatterns

# Long enough for the listener to send a frame before the test gives up
LISTENER_TEST_TIMEOUT_SEC = 5


# ================================================================================
# Listener Monitor Frames
# ================================================================================
# What a staff listener receives when the primary consumer broadcasts to the monitor group
class ListenerMonitorFrameTests(TransactionTestCase):
    # One participant's active chat, and a staff account that may listen to it
    def setUp(self) -> None:
        User = get_user_model()
        profile = Profile.objects.create(account=Account.objects.create(user=User.objects.create_user(username="monitor_participant"), role="patient"))
        UserSettings.objects.create(profile=profile)
        self.session = ChatSession.objects.create(profile=profile, source="webapp", is_active=True)
        self.staff   = User.objects.create_user(username="monitor_staff", is_staff=True)

    # Broadcast one frame as the primary consumer does, and return what the listener sends for it
    async def relayed(self, frame: dict) -> dict:
        listener = WebsocketCommunicator(URLRouter(websocket_urlpatterns), f"/ws/chat/{self.session.id}/listen/")
        listener.scope["user"] = self.staff
        accepted, _ = await listener.connect(timeout=LISTENER_TEST_TIMEOUT_SEC)
        self.assertTrue(accepted)

        # The listener joins the monitor group before it sends its histories, so wait for the last of them
        while json.loads(await listener.receive_from(timeout=LISTENER_TEST_TIMEOUT_SEC))["type"] != "biomarker_history": pass

        # The next frame of this type is the listener's version of the broadcast
        await get_channel_layer().group_send(f"chat_{self.session.id}_mon", {"type": "ws.monitor", "payload": frame})
        while True:
            received = json.loads(await listener.receive_from(timeout=LISTENER_TEST_TIMEOUT_SEC))
            if received["type"] == frame["type"]: break
        await listener.disconnect(timeout=LISTENER_TEST_TIMEOUT_SEC)
        return received

    # A reply's timing reaches the listener as the primary consumer sent it
    async def test_reply_timing_is_passed_on_unchanged(self) -> None:
        frame = {"type": "reply_timing", "data": {"response_id": 7, "stt_ms": 120, "generate_ms": 900, "calls": [], "hold_ms": None, "tts_ms": 300, "delay_ms": None, "features": {}}}
        self.assertEqual(await self.relayed(frame), frame)

    # An utterance's score spans become one row per score, each holding its score under its type
    async def test_biomarker_scores_become_rows(self) -> None:
        spans = [
            {"score_type": "alteredgrammar", "score": 0.61, "start_ts": "2026-12-07T15:00:00+00:00", "end_ts": "2026-12-07T15:00:04+00:00"},
            {"score_type": "prosody",        "score": 0.42, "start_ts": "2026-12-07T15:00:00+00:00", "end_ts": "2026-12-07T15:00:05+00:00"},
        ]
        received = await self.relayed({"type": "biomarker_scores", "data": spans})
        self.assertEqual([row["scores"] for row in received["data"]], [{"alteredgrammar": 0.61}, {"prosody": 0.42}])
        self.assertTrue(all(isinstance(row["ts"], float) for row in received["data"]))
