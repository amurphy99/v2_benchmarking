"""
A study session's chat steps: their attempts, and which chat a socket may open.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_study_chat_steps`

A chat step's attempts are the chats whose run names it. These tests check how
the step's state follows them: every attempt is kept and numbered, a normal end
with the participant's speech lets them continue, anything else lets them try
again, and a restart starts the count over. They check that a move which ends a
step ends the chat going on in it, and which chat a connecting socket may open
as a study step (`StudyService.chat_for`). The socket itself is in
`websocket/tests/test_study_chat.py`.

"""
from unittest.mock import patch

from django.contrib.auth import get_user_model

# From this project
from chat_app.models                    import Account, ChatMessage, ChatSession, Profile, StudyStep
from chat_app.services.study.sessions   import StepChat, StudyRefused, StudyService
from chat_app.tests.test_study_sessions import ALL_OFF, PAGE, StudySessionTestCase, add_attempt, chat_step, make_study_account

# Where the session service sends a running chat its end (replaced here: no chat is connected)
SEND_END_CHAT = "chat_app.services.study.sessions._send_end_chat"


# ================================================================================
# A Chat Step's Attempts
# ================================================================================
# A session on a chat step, with a page of text after it
class ChatStepTests(StudySessionTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.session = self.start([chat_step(), PAGE])
        self.step    = StudyStep.objects.get(id=self.session["steps"][0]["id"])

    # The chat step as the researcher's page reads it
    def read_step(self) -> dict[str, object]:
        return self.read(self.session)["steps"][0]

    # Whether the participant can continue from the chat step now
    def can_continue(self) -> bool:
        try:                 StudyService.complete(self.participant, self.step.id)
        except StudyRefused: return False
        return True

    # A chat step is ready, running, interrupted, or ended as its latest attempt is
    def test_a_chat_step_follows_its_latest_attempt(self) -> None:
        self.assertEqual((self.read_step()["state"], self.read_step()["attempts"]), ("ready", []))
        self.assertFalse(self.can_continue())

        # 1) A chat going on
        first = add_attempt(self.step, end_reason="", active=True)
        self.assertEqual(self.read_step()["state"], "running")
        self.assertFalse(self.can_continue())

        # 2) It dropped: the participant may try again, and not continue
        ChatSession.objects.filter(id=first.id).update(is_active=False, end_reason="disconnected")
        self.assertEqual(self.read_step()["state"], "interrupted")
        self.assertFalse(self.can_continue())

        # 3) A second try that ended normally, but in which the participant never spoke
        second = add_attempt(self.step, end_reason="client", spoke=False)
        self.assertEqual(self.read_step()["state"], "interrupted")

        # 4) A third whose normal end is on record while its teardown still runs: it is over
        third = add_attempt(self.step, end_reason="task", active=True)
        step  = self.read_step()
        self.assertEqual(step["state"], "ended")
        self.assertEqual([(attempt["number"], attempt["chat_session"], attempt["end_reason"], attempt["running"], attempt["spoke"], attempt["counts"]) for attempt in step["attempts"]],
                         [(1, first.id, "disconnected", False, True, True), (2, second.id, "client", False, False, True), (3, third.id, "task", False, True, True)])

        # Continue is the participant's, and the session goes on to its next step
        self.assertTrue(self.can_continue())
        self.assertEqual(self.states(self.session), ["completed", "ready"])

    # Each normal end counts, whoever ended the chat; a chat that stopped any other way (going idle too) doesn't
    def test_only_a_normal_end_lets_the_participant_continue(self) -> None:
        for reason, state in (("client", "ended"), ("task", "ended"), ("listener", "ended"), ("idle", "interrupted"), ("disconnected", "interrupted"), ("", "interrupted")):
            with self.subTest(reason):
                attempt = add_attempt(self.step, end_reason=reason)
                self.assertEqual(self.read_step()["state"], state)
                attempt.delete()

    # Words said over the avatar only to show the participant was listening aren't a turn of theirs
    def test_words_said_only_to_show_listening_are_not_speech(self) -> None:
        chat = add_attempt(self.step, end_reason="client", spoke=False)
        ChatMessage.objects.create(session=chat, role="user",      content="mm-hm", source="backchannel")
        ChatMessage.objects.create(session=chat, role="assistant", content="Are you a cat person or a dog person?")
        self.assertEqual((self.read_step()["state"], self.read_step()["attempts"][0]["spoke"]), ("interrupted", False))

    # After a restart, the earlier attempts stay on record and the step starts over
    def test_a_restart_keeps_earlier_attempts_but_stops_counting_them(self) -> None:
        first = add_attempt(self.step, end_reason="client")
        self.assertEqual(self.read_step()["state"], "ended")

        self.assertEqual(self.move(self.session, 0, "restart").status_code, 200)
        step = self.read_step()
        self.assertEqual((step["state"], [(attempt["number"], attempt["counts"]) for attempt in step["attempts"]]), ("ready", [(1, False)]))
        self.assertFalse(self.can_continue())

        # The next attempt is the second, and the step follows it
        second = add_attempt(self.step, end_reason="", active=True)
        step   = self.read_step()
        self.assertEqual((step["state"], [(attempt["number"], attempt["chat_session"], attempt["counts"]) for attempt in step["attempts"]]), ("running", [(1, first.id, False), (2, second.id, True)]))

    # A chat going on in a step ends when its step is skipped or restarted, or its session ends
    def test_a_move_that_ends_a_step_ends_the_chat_going_on_in_it(self) -> None:
        moves = (lambda: self.move(self.session, 0, "restart"), lambda: self.move(self.session, 0, "skip"), lambda: self.end(self.session))
        for move in moves:
            running = add_attempt(self.step, end_reason="", active=True)
            with patch(SEND_END_CHAT) as send_end_chat, self.captureOnCommitCallbacks(execute=True):
                self.assertEqual(move().status_code, 200)
            send_end_chat.assert_called_once_with(running.id)
            ChatSession.objects.filter(id=running.id).update(is_active=False, end_reason="listener")

        # A chat that is already over is sent nothing
        with patch(SEND_END_CHAT) as send_end_chat, self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.end(self.session).status_code, 400)
        send_end_chat.assert_not_called()

    # End chat ends the chat going on in a step and nothing else, and needs one to be going on
    def test_end_chat_needs_a_chat_going_on(self) -> None:
        refused = self.move(self.session, 0, "end-chat")
        self.assertEqual((refused.status_code, str(refused.data[0])), (400, "No chat is going on in this step."))

        running = add_attempt(self.step, end_reason="", active=True)
        with patch(SEND_END_CHAT) as send_end_chat:
            self.assertEqual(self.move(self.session, 0, "end-chat").status_code, 200)
        send_end_chat.assert_called_once_with(running.id)
        self.assertEqual(self.states(self.session), ["running", "waiting"])

        # A chat whose end is already on record isn't going on any more
        ChatSession.objects.filter(id=running.id).update(end_reason="client")
        self.assertEqual(self.move(self.session, 0, "end-chat").status_code, 400)

    # Restarting an earlier step waits for the chat the participant is in to end
    def test_a_restart_elsewhere_waits_for_a_running_chat(self) -> None:
        self.end(self.session)
        session = self.start([PAGE, chat_step()], "Page first")
        self.complete(session, 0)
        running = add_attempt(StudyStep.objects.get(id=session["steps"][1]["id"]), end_reason="", active=True)

        with patch(SEND_END_CHAT) as send_end_chat, self.captureOnCommitCallbacks(execute=True):
            refused = self.move(session, 0, "restart")
        self.assertEqual(refused.status_code, 400)
        self.assertIn("End that chat first", str(refused.data[0]))
        send_end_chat.assert_not_called()
        self.assertEqual(self.states(session), ["completed", "running"])

        # Once the researcher has ended that chat, the earlier step restarts
        ChatSession.objects.filter(id=running.id).update(is_active=False, end_reason="listener")
        self.assertEqual(self.move(session, 0, "restart").status_code, 200)
        self.assertEqual(self.states(session), ["ready", "waiting"])

        # Back on the chat step, the chat the researcher ended is its attempt: a normal end
        self.complete(session, 0)
        self.assertEqual(self.states(session), ["completed", "ended"])


# ================================================================================
# Which Chat a Connection May Open
# ================================================================================
class ChatForTests(StudySessionTestCase):
    # The chat the participant's connection asks for, by its `study_step` value
    def chat_for(self, study_step: str | None, selection: tuple = (None, None, None), user: object = None) -> StepChat | None:
        return StudyService.chat_for(user or self.participant, study_step, selection)

    # Whether a connection is refused
    def refused(self, study_step: str | None, selection: tuple = (None, None, None), user: object = None) -> bool:
        try:                 self.chat_for(study_step, selection, user)
        except StudyRefused: return True
        return False

    # A chat step that is open supplies everything its chat runs with, in the session's language
    def test_an_open_chat_step_supplies_its_whole_chat(self) -> None:
        Profile.objects.filter(id=self.account.id).update(language="de-DE")
        session = self.start([chat_step(condition="no_cues", features={**ALL_OFF, "overlap": True}, subtitles=True, avatar="robot", show_reveal=True)])
        step_id = session["steps"][0]["id"]
        self.assertEqual(self.chat_for(str(step_id)), StepChat(
            step_id     = step_id,
            chat_type   = "speech_elicitation",
            condition   = "no_cues",
            variant     = "pet_person",
            features    = {**ALL_OFF, "overlap": True},
            prop        = "none",
            language    = "de-DE",
            avatar      = "robot",
            subtitles   = True,
            show_reveal = True,
        ))

    # A study account opens a chat only as its step, and nobody else names a step
    def test_a_step_is_for_a_study_account_and_a_study_account_only_opens_steps(self) -> None:
        session = self.start([chat_step()])
        step    = str(session["steps"][0]["id"])
        regular = get_user_model().objects.create_user(username="chat_for_regular")
        Profile.objects.create(account=Account.objects.create(user=regular, role="patient"))

        self.assertIsNone(self.chat_for(None, user=regular))
        self.assertTrue(self.refused(step, user=regular))
        self.assertTrue(self.refused(None))
        self.assertTrue(self.refused(None, ("map_task", None, None)))

    # The step comes alone, as an id, and must be the chat step the account's own session is on
    def test_the_step_must_be_the_chat_step_the_session_is_on(self) -> None:
        session    = self.start([PAGE, chat_step(), chat_step(variant="retirement_spot")])
        page, task = str(session["steps"][0]["id"]), str(session["steps"][1]["id"])

        # Not yet: the session is on its page of text
        self.assertTrue(self.refused(page))
        self.assertTrue(self.refused(task))
        self.complete(session, 0)
        self.assertFalse(self.refused(task))

        # Refused: a selection sent with it, what isn't an id, the next chat step, and no such step
        for selection in (("map_task", None, None), (None, "cues", None), (None, None, "pet_person")): self.assertTrue(self.refused(task, selection))
        for study_step in ("", "abc", f"{task}.0", f"-{task}", str(session["steps"][2]["id"]), "999999"): self.assertTrue(self.refused(study_step), study_step)

        # Another study account can't open this account's step
        other = make_study_account("chat_for_p2")
        self.assertTrue(self.refused(task, user=other.account.user))

        # Nor can anyone once the session is over
        self.end(session)
        self.assertTrue(self.refused(task))

    # A step takes a new attempt while it is ready, interrupted, or (replacing it) running
    def test_a_step_takes_a_new_attempt_only_while_it_is_open(self) -> None:
        session = self.start([chat_step(gate=True)])
        step    = StudyStep.objects.get(id=session["steps"][0]["id"])
        self.assertTrue(self.refused(str(step.id)))

        self.move(session, 0, "release")
        self.assertFalse(self.refused(str(step.id)))
        running = add_attempt(step, end_reason="", active=True)
        self.assertFalse(self.refused(str(step.id)))
        ChatSession.objects.filter(id=running.id).update(is_active=False, end_reason="disconnected")
        self.assertFalse(self.refused(str(step.id)))

        # A chat that ended normally is the step's last, until the researcher restarts it
        add_attempt(step, end_reason="task")
        self.assertTrue(self.refused(str(step.id)))
        self.move(session, 0, "restart")
        self.move(session, 0, "release")
        self.assertFalse(self.refused(str(step.id)))
