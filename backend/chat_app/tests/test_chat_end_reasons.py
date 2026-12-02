"""
How a chat's end is recorded, and which chats without speech are kept.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_chat_end_reasons`

A chat records how it ended. A normal end saves its reason as it happens, ahead
of the teardown that closes the session, and closing the session never replaces
a reason already there. A chat in which the participant never spoke is deleted
as it closes, unless it is an attempt at a study step: a step's record counts
every attempt.

"""
from django.contrib.auth import get_user_model
from django.test         import TestCase

# From this project
from chat_app.models                    import Account, ChatMessage, ChatSession, Profile, UserSettings
from chat_app.services.db_services      import ChatService
from chat_app.services.study.sessions   import StudyService
from chat_app.tests.test_study_sessions import add_attempt, chat_step, make_protocol, make_study_account


# ================================================================================
# End Reasons
# ================================================================================
class EndReasonTests(TestCase):
    # A participant with one chat going on
    def setUp(self) -> None:
        self.user    = get_user_model().objects.create_user(username="end_reason_owner")
        self.profile = Profile.objects.create(account=Account.objects.create(user=self.user, role="patient"))
        self.chat    = ChatSession.objects.create(profile=self.profile, source="webapp", is_active=True)
        UserSettings.objects.create(profile=self.profile)

    # The chat as it is saved now
    def saved(self) -> ChatSession:
        return ChatSession.objects.get(id=self.chat.id)

    # A normal end is on record while the session is still open, and closing it keeps that reason
    def test_a_normal_end_is_recorded_before_the_session_closes(self) -> None:
        self.assertEqual(self.saved().end_reason, "")
        ChatService.record_end_reason(self.chat.id, "task")
        self.assertEqual((self.saved().is_active, self.saved().end_reason, self.saved().end_ts), (True, "task", None))

        # The teardown's own reason, and a later end, change nothing
        self.assertTrue(ChatService.deactivate_session(self.chat.id, "disconnected"))
        ChatService.record_end_reason(self.chat.id, "client")
        self.assertEqual((self.saved().is_active, self.saved().end_reason), (False, "task"))
        self.assertIsNotNone(self.saved().end_ts)

    # A chat whose connection only dropped says so, and a session that is gone closes nothing
    def test_a_chat_that_only_disconnects_says_so(self) -> None:
        self.assertTrue(ChatService.deactivate_session(self.chat.id, "disconnected"))
        self.assertEqual((self.saved().is_active, self.saved().end_reason), (False, "disconnected"))
        self.assertFalse(ChatService.deactivate_session(self.chat.id + 1_000, "disconnected"))

    # A chat still open when its account starts another never ended normally
    def test_a_chat_closed_for_the_next_one_was_disconnected(self) -> None:
        self.assertEqual(ChatService.close_any_active_session(self.user), [{"id": self.chat.id, "source": "webapp"}])
        self.assertEqual((self.saved().is_active, self.saved().end_reason), (False, "disconnected"))

    # ...unless its normal end was already on record
    def test_a_chat_closed_for_the_next_one_keeps_a_recorded_end(self) -> None:
        ChatService.record_end_reason(self.chat.id, "listener")
        ChatService.close_any_active_session(self.user)
        self.assertEqual((self.saved().is_active, self.saved().end_reason), (False, "listener"))


# ================================================================================
# Chats Without Speech
# ================================================================================
class SilentChatTests(TestCase):
    # A study account in a session whose only step is a chat
    def setUp(self) -> None:
        self.account = make_study_account("silent_p1")
        self.user    = self.account.account.user
        staff        = get_user_model().objects.create_user(username="silent_staff", is_staff=True)
        session      = StudyService.start(profile=self.account, protocol=make_protocol([chat_step()]), participant_code="P01", is_pilot=False, notes="", started_by=staff)
        self.step    = session.steps.get()

    # Close a chat as the end of its connection does: is it analyzed, and is it still there?
    def close(self, chat: ChatSession) -> tuple[bool, bool]:
        _, _, analyzed, _ = ChatService.prepare_session_for_analysis(self.user.id, chat.id)
        return analyzed, ChatSession.objects.filter(id=chat.id).exists()

    # An attempt in which only the avatar spoke stays on record, closed and never analyzed
    def test_a_silent_attempt_at_a_study_step_is_kept(self) -> None:
        attempt = add_attempt(self.step, end_reason="disconnected", active=True, spoke=False)
        ChatMessage.objects.create(session=attempt, role="assistant", content="Are you a cat person or a dog person?")

        self.assertEqual(self.close(attempt), (False, True))
        kept = ChatSession.objects.get(id=attempt.id)
        self.assertEqual((kept.is_active, kept.end_reason, kept.messages.count(), kept.run.study_step_id), (False, "disconnected", 1, self.step.id))
        self.assertIsNotNone(kept.end_ts)

    # An attempt in which the participant spoke closes like any chat
    def test_an_attempt_with_speech_is_analyzed_like_any_chat(self) -> None:
        self.assertEqual(self.close(add_attempt(self.step, end_reason="client", active=True)), (True, True))

    # A chat outside a study session is still deleted when nobody spoke in it
    def test_a_silent_chat_outside_a_study_is_deleted(self) -> None:
        chat = ChatSession.objects.create(profile=self.account, source="webapp", is_active=True)
        ChatMessage.objects.create(session=chat, role="assistant", content="How can I help you today?")
        self.assertEqual(self.close(chat), (False, False))
