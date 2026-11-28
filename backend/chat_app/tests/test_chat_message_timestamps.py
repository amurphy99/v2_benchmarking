"""
Verify audible ChatMessage bounds from words and assistant playback reports.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_chat_message_timestamps`

Message creation time remains separate from the optional interval during which the
message was spoken or played. A reply whose audio was cut off keeps only the words
heard, and a sign of listening said over the avatar's voice is marked as one.

"""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test         import TestCase
from django.utils        import timezone

# From this project
from chat_app.api.serializers      import ChatMessageSerializer
from chat_app.models               import Account, ChatMessage, ChatSession, Profile
from chat_app.services.db_services import ChatService


# ================================================================================
# Chat Message Timestamp Tests
# ================================================================================
class ChatMessageTimestampTests(TestCase):
    # Create one session shared by each isolated test transaction
    def setUp(self) -> None:
        user    = get_user_model().objects.create_user(username="timestamp_user")
        account = Account.objects.create(user=user)
        profile = Profile.objects.create(account=account)

        self.session = ChatSession.objects.create(profile=profile, source="webapp")

    # Derive message bounds from all related words without relying on input order
    def test_word_timestamps_set_message_bounds(self) -> None:
        message = ChatMessage.objects.create(session=self.session, role="user", content="First second")
        base_ts = timezone.now()

        ChatService.add_words_bulk(message.id, [
            {
                "word"       : "second",
                "start"      : base_ts + timedelta(seconds=2),
                "end"        : base_ts + timedelta(seconds=3),
                "confidence" : 0.9,
            },
            {
                "word"       : "First",
                "start"      : base_ts,
                "end"        : base_ts + timedelta(seconds=1),
                "confidence" : 0.8,
            },
        ])

        message.refresh_from_db()
        self.assertEqual(message.start_ts, base_ts)
        self.assertEqual(message.end_ts,   base_ts + timedelta(seconds=3))

    # Store playback reports in the assistant message's normal interval, at the times they arrived
    def test_assistant_playback_sets_idempotent_message_bounds(self) -> None:
        message  = ChatMessage.objects.create(session=self.session, role="assistant", content="Hello")
        start_ts = timezone.now()
        end_ts   = start_ts + timedelta(seconds=2)
        self.assertTrue(ChatService.mark_assistant_playback(self.session.id, message.id, "started", start_ts))

        # A repeated start event must not replace the first accepted boundary
        self.assertTrue(ChatService.mark_assistant_playback(self.session.id, message.id, "started",  end_ts))
        self.assertTrue(ChatService.mark_assistant_playback(self.session.id, message.id, "finished", end_ts))

        message.refresh_from_db()
        self.assertEqual(message.start_ts, start_ts)
        self.assertEqual(message.end_ts,   end_ts)

    # Reject playback IDs that do not identify an assistant message in this session
    def test_assistant_playback_rejects_user_message(self) -> None:
        message = ChatMessage.objects.create(session=self.session, role="user", content="Hello")

        updated = ChatService.mark_assistant_playback(self.session.id, message.id, "started", timezone.now())

        self.assertFalse(updated)
        message.refresh_from_db()
        self.assertIsNone(message.start_ts)

    # A reply whose audio was cut off keeps the words heard, sets the rest aside, and ends when its voice stopped
    def test_a_cut_off_reply_keeps_the_words_heard(self) -> None:
        message  = ChatMessage.objects.create(session=self.session, role="assistant", content="How about pizza for the main course?")
        start_ts = timezone.now()
        stopped  = start_ts + timedelta(seconds=1)
        ChatService.mark_assistant_playback(self.session.id, message.id, "started", start_ts)

        ChatService.cut_off_reply(self.session.id, message.id, "How about pizza—", "for the main course?", stopped)

        message.refresh_from_db()
        self.assertEqual((message.content, message.unsaid),  ("How about pizza—", "for the main course?"))
        self.assertEqual((message.start_ts, message.end_ts), (start_ts, stopped))

    # A reply nobody heard any of never played, so it keeps no playback times
    def test_a_reply_nobody_heard_keeps_no_playback_times(self) -> None:
        message = ChatMessage.objects.create(session=self.session, role="assistant", content="How about pizza?")

        ChatService.cut_off_reply(self.session.id, message.id, "—", "How about pizza?", timezone.now())

        message.refresh_from_db()
        self.assertEqual((message.content, message.unsaid, message.start_ts, message.end_ts), ("—", "How about pizza?", None, None))

    # A sign of listening is saved with its source, and the transcript API passes it on beside a reply's unsaid words
    def test_a_backchannel_is_saved_with_its_source(self) -> None:
        message = ChatService.add_message(self.session.id, "user", "Mm-hmm.", source="backchannel")
        data    = ChatMessageSerializer(message).data
        self.assertEqual((message.source, data["source"], data["unsaid"]), ("backchannel", "backchannel", ""))
