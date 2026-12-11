"""
Study sessions: starting one, who reaches it, and the researcher's moves.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_study_sessions`

A session takes one participant through a protocol's steps on a study account.
These tests check what starting one copies and refuses, that a researcher
reaches only the sessions on their own study accounts, and what each of the
researcher's moves does: releasing a gate, skipping, restarting, ending early,
and correcting what was typed. The participant's side, and a chat step's
attempts, are in `test_study_participant.py`.

The helpers here build the rows both files (and the socket tests) start from.

"""
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test         import TestCase
from django.urls         import reverse

from rest_framework.response import Response
from rest_framework.test     import APIClient

# From this project
from chat_app.models                   import Access, Account, ChatMessage, ChatRun, ChatSession, Profile, StudyProtocol, StudySession, StudyStep, UserSettings
from chat_app.services.study.library   import QUESTIONNAIRES, ChoiceItem, RatingItem, TextItem
from chat_app.services.study.protocols import check_steps
from chat_app.services.study.sessions  import StudyService

# The shared features every task chat type switches, all on and all off
ALL_ON  = {"backchannels": True, "turn_end": True, "misheard": True, "overlap": True, "state_lights": True}
ALL_OFF = dict.fromkeys(ALL_ON, False)

# One step of each kind, written out whole as a protocol holds them
QUESTIONNAIRE = {"kind": "questionnaire", "questionnaire": "sample_mid_session", "gate": False}
PAGE          = {"kind": "text_page", "text_page": "sample_instructions", "gate": False}
GATED_BREAK   = {"kind": "text_page", "text_page": "sample_break", "gate": True}


# A chat step (a speech elicitation chat with every cue), with some of its keys replaced
def chat_step(**changes: object) -> dict[str, object]:
    return {"kind": "chat", "chat_type": "speech_elicitation", "condition": "cues", "variant": "pet_person", "features": ALL_ON, "subtitles": False, "avatar": "", "show_reveal": False, "gate": False, **changes}

# A study account: a participant login whose profile is marked as one
def make_study_account(username: str, **settings: object) -> Profile:
    account = Account.objects.create(user=get_user_model().objects.create_user(username=username), role="patient")
    profile = Profile.objects.create(account=account, study_account=True, **settings)
    UserSettings.objects.create(profile=profile)
    return profile

# A researcher's login, linked to the accounts given
def make_researcher(username: str, *profiles: Profile) -> object:
    user    = get_user_model().objects.create_user(username=username)
    account = Account.objects.create(user=user, role="researcher")
    for profile in profiles: Access.objects.create(account=account, profile=profile)
    return user

# A saved protocol with these steps, each checked as the designer's save checks them
def make_protocol(steps: list[dict[str, object]], name: str = "Order A", **settings: object) -> StudyProtocol:
    return StudyProtocol.objects.create(name=name, steps=check_steps(steps), **settings)

# One attempt at a chat step: a chat whose run names the step, over one way or still going
def add_attempt(step: StudyStep, *, end_reason: str = "client", active: bool = False, spoke: bool = True) -> ChatSession:
    config = step.config
    chat   = ChatSession.objects.create(profile=step.session.profile, source="webapp", chat_type=config["chat_type"], is_active=active, end_reason=end_reason)
    ChatRun.objects.create(session=chat, condition=config["condition"], variant=config["variant"], features=config["features"], study_step=step)
    if spoke: ChatMessage.objects.create(session=chat, role="user", content="I think I am a dog person.")
    return chat

# A real answer to every item of a shipped questionnaire, whatever its questions are
def real_answers(file_id: str) -> dict[str, object]:
    answers : dict[str, object] = {}
    for section in QUESTIONNAIRES[file_id]["en"].sections:
        for item in section.items:
            if   isinstance(item, RatingItem): answers[item.id] = section.scale_of(item).numbers[0]
            elif isinstance(item, ChoiceItem): answers[item.id] = item.option_ids[0] if (item.type == "choice") else [item.option_ids[0]]
            elif isinstance(item, TextItem):   answers[item.id] = "Fine, thank you."
            else:                              answers[item.id] = int(item.min if (item.min is not None) else (item.max or 1))
    return answers


# --------------------------------------------------------------------------------
# Shared Setup
# --------------------------------------------------------------------------------
# A study account, the researcher linked to it (signed in to `api`), and staff
class StudySessionTestCase(TestCase):
    def setUp(self) -> None:
        self.account     = make_study_account("session_p1")
        self.participant = self.account.account.user
        self.researcher  = make_researcher("session_researcher", self.account)
        self.staff       = get_user_model().objects.create_user(username="session_staff", is_staff=True)
        self.api         = APIClient()
        self.api.force_authenticate(user=self.researcher)

    # Ask to start a session from a protocol (the reply may be a refusal)
    def post_start(self, protocol: StudyProtocol, **body: object) -> Response:
        return self.api.post(reverse("study_session-list"), {"profile": self.account.id, "protocol": protocol.id, "participant_code": "P07", **body}, format="json")

    # Start a session from a new protocol with these steps, and return it whole
    def start(self, steps: list[dict[str, object]], name: str = "Order A", **body: object) -> dict[str, object]:
        response = self.post_start(make_protocol(steps, name), **body)
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    # One session whole, as the researcher's page reads it
    def read(self, session: dict[str, object]) -> dict[str, object]:
        return self.api.get(reverse("study_session-detail", kwargs={"pk": session["id"]})).data

    # Where each step of a session stands, in order
    def states(self, session: dict[str, object]) -> list[str]:
        return [step["state"] for step in self.read(session)["steps"]]

    # Make one of the researcher's moves on a step, by its place in the session (from 0)
    def move(self, session: dict[str, object], place: int, move: str) -> Response:
        step_id = session["steps"][place]["id"]
        return self.api.post(reverse(f"study_session-{move}", kwargs={"pk": session["id"], "step_id": step_id}))

    # End a session early
    def end(self, session: dict[str, object]) -> Response:
        return self.api.post(reverse("study_session-end", kwargs={"pk": session["id"]}))

    # The participant's own moves on a step, by its place in the session
    def complete(self, session: dict[str, object], place: int) -> None:
        StudyService.complete(self.participant, session["steps"][place]["id"])

    def answer(self, session: dict[str, object], place: int) -> None:
        StudyService.answer(self.participant, session["steps"][place]["id"], real_answers("sample_mid_session"))


# ================================================================================
# Starting a Session
# ================================================================================
class SessionStartTests(StudySessionTestCase):
    # A session has its protocol's steps, its account's language, and what the researcher typed
    def test_a_session_starts_with_its_own_copy_of_the_steps(self) -> None:
        protocol = make_protocol([QUESTIONNAIRE, chat_step(), GATED_BREAK], show_progress=False)
        response = self.post_start(protocol, participant_code="  P07 ", is_pilot=True, notes="First pilot")
        self.assertEqual(response.status_code, 201, response.data)

        session = response.data
        self.assertEqual((session["participant_code"], session["is_pilot"], session["notes"]),        ("P07", True, "First pilot"))
        self.assertEqual((session["status"], session["language"], session["show_progress"]),          ("active", "en-US", False))
        self.assertEqual((session["username"], session["protocol_name"], session["started_by"]),      ("session_p1", "Order A", "session_researcher"))
        self.assertEqual((session["steps_total"], session["steps_done"], session["ended_at"]),        (3, 0, None))
        self.assertEqual([(step["position"], step["kind"], step["config"]) for step in session["steps"]], [(0, "questionnaire", QUESTIONNAIRE), (1, "chat", chat_step()), (2, "text_page", GATED_BREAK)])
        self.assertEqual([step["state"] for step in session["steps"]],                                ["ready", "waiting", "waiting"])

        # The protocol changed afterwards: the session keeps the steps and the switch it started with
        protocol.steps, protocol.show_progress = check_steps([PAGE]), True
        protocol.save()
        again = self.read(session)
        self.assertEqual([step["kind"] for step in again["steps"]], ["questionnaire", "chat", "text_page"])
        self.assertFalse(again["show_progress"])

    # The pilot mark and the notes may be left out
    def test_a_session_needs_only_its_account_protocol_and_participant(self) -> None:
        session = self.start([PAGE])
        self.assertEqual((session["is_pilot"], session["notes"]), (False, ""))
        self.assertEqual(self.post_start(make_protocol([PAGE], "No ID"), participant_code="   ").status_code, 400)

    # An account runs one session at a time, and a participant ID may be used again
    def test_one_participant_at_a_time_on_an_account(self) -> None:
        protocol = make_protocol([PAGE])
        first    = self.post_start(protocol).data
        refused  = self.post_start(protocol, participant_code="P08")
        self.assertEqual(refused.status_code, 400)
        self.assertIn("participant P07", str(refused.data[0]))
        self.assertEqual(StudySession.objects.count(), 1)

        # Once the first is over, the account takes the next one, under the same ID
        self.assertEqual(self.end(first).status_code, 200)
        self.assertEqual(self.post_start(protocol).status_code, 201)
        self.assertEqual(StudySession.objects.filter(participant_code="P07", protocol=protocol).count(), 2)

    # A session runs only on a study account, and a researcher's only on one linked to them
    def test_a_session_runs_only_on_the_callers_own_study_accounts(self) -> None:
        protocol = make_protocol([PAGE])
        unlinked = make_study_account("session_unlinked")
        regular  = make_study_account("session_regular")
        Profile.objects.filter(id=regular.id).update(study_account=False)
        Access.objects.create(account=Account.objects.get(user=self.researcher), profile=regular)

        for profile in (unlinked, regular):
            response = self.post_start(protocol, profile=profile.id)
            self.assertEqual(response.status_code, 400)
            self.assertEqual(str(response.data["profile"][0]), "Pick one of your study accounts.")

        # Staff reach every study account, but an account that isn't one still runs none
        self.api.force_authenticate(user=self.staff)
        self.assertEqual(self.post_start(protocol, profile=unlinked.id).status_code, 201)
        self.assertEqual(self.post_start(protocol, profile=regular.id ).status_code, 400)

    # A protocol is checked again as a session starts: one with no steps, or a stale step, runs nothing
    def test_a_protocol_that_cannot_run_starts_nothing(self) -> None:
        empty = make_protocol([], "Empty")
        stale = StudyProtocol.objects.create(name="Stale", steps=[{**QUESTIONNAIRE, "questionnaire": "gone"}, PAGE, chat_step(variant="gone")])

        self.assertEqual([str(problem) for problem in self.post_start(empty).data], ["This protocol has no steps yet."])
        refused = self.post_start(stale)
        self.assertEqual(refused.status_code, 400)
        self.assertEqual([str(problem).split(":")[0] for problem in refused.data], ["Step 1", "Step 3"])
        self.assertFalse(StudySession.objects.exists())

    # Nobody is shown another language: every file and chat type must have the account's
    def test_every_step_must_have_the_accounts_language(self) -> None:
        Profile.objects.filter(id=self.account.id).update(language="de-DE")
        protocol = make_protocol([QUESTIONNAIRE, {"kind": "chat", "chat_type": "unguided"}, PAGE])
        with patch.dict(QUESTIONNAIRES["sample_mid_session"]):
            del QUESTIONNAIRES["sample_mid_session"]["de"]
            refused = self.post_start(protocol)
        self.assertEqual(refused.status_code, 400)
        self.assertEqual([str(problem) for problem in refused.data], ["Step 1: `sample_mid_session` has no German translation yet (a pilot session can show it in English).", "Step 2: the chat type `unguided` doesn't run in German."])

        # A language no chat runs in runs no session
        Profile.objects.filter(id=self.account.id).update(language="fr-FR")
        self.assertIn("French", str(self.post_start(protocol).data[0]))
        self.assertFalse(StudySession.objects.exists())

        # With every translation there, the session runs in the account's language
        Profile.objects.filter(id=self.account.id).update(language="de-DE")
        self.assertEqual(self.start([QUESTIONNAIRE, chat_step(), PAGE], "German")["language"], "de-DE")

    # A pilot may start before its files are translated, and stays a pilot while one still isn't
    def test_a_pilot_may_start_before_its_files_are_translated(self) -> None:
        Profile.objects.filter(id=self.account.id).update(language="de-DE")
        protocol = make_protocol([QUESTIONNAIRE, PAGE, chat_step()])
        unguided = make_protocol([{"kind": "chat", "chat_type": "unguided"}], "Open")
        with patch.dict(QUESTIONNAIRES["sample_mid_session"]):
            del QUESTIONNAIRES["sample_mid_session"]["de"]

            # A real session is refused, and so is a pilot whose chat type doesn't run in the language
            self.assertEqual(self.post_start(protocol).status_code, 400)
            self.assertEqual(self.post_start(unguided, is_pilot=True).status_code, 400)

            # A pilot starts in the account's language all the same, and says which step has no translation
            session = self.post_start(protocol, is_pilot=True).data
            self.assertEqual((session["language"], session["is_pilot"]), ("de-DE", True))
            self.assertEqual([step["untranslated"] for step in session["steps"]], [True, False, False])

            # While a file is untranslated, the session can't be made a real one
            url = reverse("study_session-detail", kwargs={"pk": session["id"]})
            self.assertEqual(self.api.patch(url, {"is_pilot": False}, format="json").status_code, 400)
            self.assertTrue(StudySession.objects.get().is_pilot)

        # With the translation there, nothing of it was shown in English, and the mark can come off
        self.assertEqual([step["untranslated"] for step in self.read(session)["steps"]], [False, False, False])
        self.assertEqual(self.api.patch(url, {"is_pilot": False}, format="json").data["is_pilot"], False)

    # A protocol a session was started from can't be deleted, even once the session is over
    def test_a_protocol_with_sessions_cannot_be_deleted(self) -> None:
        protocol = make_protocol([PAGE])
        unused   = make_protocol([PAGE], "Unused")
        self.end(self.post_start(protocol).data)

        self.assertEqual(self.api.delete(reverse("study_protocol-detail", kwargs={"pk": protocol.id})).status_code, 400)
        self.assertEqual(self.api.delete(reverse("study_protocol-detail", kwargs={"pk": unused.id  })).status_code, 204)
        self.assertEqual(list(StudyProtocol.objects.values_list("name", flat=True)), ["Order A"])


# ================================================================================
# Who Reaches Sessions
# ================================================================================
class SessionAccessTests(StudySessionTestCase):
    # A caregiver, the study account itself, and a logged-out visitor are refused everything
    def test_only_staff_and_researchers_reach_sessions(self) -> None:
        protocol  = make_protocol([PAGE, PAGE])
        session   = self.post_start(protocol).data
        caregiver = get_user_model().objects.create_user(username="session_caregiver")
        Access.objects.create(account=Account.objects.create(user=caregiver, role="caregiver"), profile=self.account)

        for user in (caregiver, self.participant, None):
            self.api.force_authenticate(user=user)
            refused = 401 if (user is None) else 403
            self.assertEqual(self.api.get(reverse("study_session-list")).status_code,                              refused)
            self.assertEqual(self.post_start(protocol).status_code,                                                refused)
            self.assertEqual(self.api.get(reverse("study_session-detail", kwargs={"pk": session["id"]})).status_code, refused)
            self.assertEqual(self.move(session, 0, "skip").status_code,                                            refused)
            self.assertEqual(self.end(session).status_code,                                                        refused)
        self.assertEqual(StudySession.objects.get().status, "active")

    # A researcher lists, opens, and steers only sessions on their own accounts; staff reach them all
    def test_a_researcher_reaches_only_their_own_accounts_sessions(self) -> None:
        mine      = self.start([PAGE, PAGE])
        other     = make_study_account("session_p2")
        colleague = make_researcher("session_colleague", other)
        self.api.force_authenticate(user=colleague)
        theirs    = self.api.post(reverse("study_session-list"), {"profile": other.id, "protocol": mine["protocol"], "participant_code": "P90"}, format="json").data

        # The colleague sees only their own, and the first researcher's session isn't found
        self.assertEqual([session["id"] for session in self.api.get(reverse("study_session-list")).data], [theirs["id"]])
        self.assertEqual(self.api.get  (reverse("study_session-detail", kwargs={"pk": mine["id"]})).status_code,                          404)
        self.assertEqual(self.api.patch(reverse("study_session-detail", kwargs={"pk": mine["id"]}), {"notes": "x"}, format="json").status_code, 404)
        self.assertEqual(self.move(mine, 0, "skip").status_code,                                                                          404)
        self.assertEqual(self.end(mine).status_code,                                                                                      404)

        # A step of another session isn't found under their own
        wrong_step = reverse("study_session-skip", kwargs={"pk": theirs["id"], "step_id": mine["steps"][0]["id"]})
        self.assertEqual(self.api.post(wrong_step).status_code, 404)
        self.assertEqual(StudyStep.objects.filter(status="skipped").count(), 0)

        # Staff list both, newest first, each as a summary without its steps
        self.api.force_authenticate(user=self.staff)
        listed = self.api.get(reverse("study_session-list")).data
        self.assertEqual([(session["id"], session["steps_total"], session["steps_done"]) for session in listed], [(theirs["id"], 2, 0), (mine["id"], 2, 0)])
        self.assertNotIn("steps", listed[0])


# ================================================================================
# The Researcher's Moves
# ================================================================================
class SessionMoveTests(StudySessionTestCase):
    # A running session's summary names its step and where that stands; one that is over names none
    def test_the_list_says_what_a_running_session_is_on(self) -> None:
        session = self.start([GATED_BREAK, PAGE])
        listed  = lambda: self.api.get(reverse("study_session-list")).data[0]["current_step"]
        self.assertEqual(listed(), {"id": session["steps"][0]["id"], "position": 0, "config": GATED_BREAK, "state": "gated"})

        self.move(session, 0, "release")
        self.assertEqual(listed()["state"], "ready")
        self.complete(session, 0)
        self.assertEqual((listed()["position"], listed()["config"], listed()["state"]), (1, PAGE, "ready"))
        self.assertEqual(self.read(session)["current_step"], listed())

        self.end(session)
        self.assertIsNone(listed())

    # A gated step waits until it is released, once, and a later one can be released ahead of time
    def test_a_gate_is_released_once_and_can_be_released_ahead(self) -> None:
        session = self.start([GATED_BREAK, PAGE, GATED_BREAK])
        self.assertEqual(self.states(session), ["gated", "waiting", "waiting"])

        self.assertEqual(self.move(session, 2, "release").status_code, 200)
        self.assertEqual(self.states(session), ["gated", "waiting", "waiting"])
        self.assertEqual(self.move(session, 0, "release").status_code, 200)
        self.assertEqual(self.states(session), ["ready", "waiting", "waiting"])

        # Refused: a second release, and a step with no gate
        for place in (0, 1, 2): self.assertEqual(self.move(session, place, "release").status_code, 400)

        # The step released ahead is open as soon as the session reaches it
        self.complete(session, 0)
        self.complete(session, 1)
        self.assertEqual(self.states(session), ["completed", "completed", "ready"])

    # Skipping passes over a step still to do, ahead of time too, and the last one finishes the session
    def test_skipping_moves_past_a_step_and_can_finish_the_session(self) -> None:
        session = self.start([PAGE, QUESTIONNAIRE, PAGE])
        self.assertEqual(self.move(session, 2, "skip").status_code, 200)
        self.assertEqual(self.states(session), ["ready", "waiting", "skipped"])
        self.assertEqual(self.move(session, 0, "skip").status_code, 200)
        self.assertEqual(self.states(session), ["skipped", "ready", "skipped"])
        self.assertEqual(self.move(session, 0, "skip").status_code, 400)

        # With no step left to do, the session is finished, and takes no more moves
        finished = self.move(session, 1, "skip").data
        self.assertEqual((finished["status"], finished["steps_done"]), ("completed", 3))
        self.assertIsNotNone(finished["ended_at"])
        for move in ("release", "skip", "restart"):
            refused = self.move(session, 1, move)
            self.assertEqual((refused.status_code, str(refused.data[0])), (400, "This session is over."))
        self.assertEqual(self.end(session).status_code, 400)

    # A restarted step is to do again as it began, and afterwards the session carries on where it was
    def test_a_restart_puts_a_step_back_then_the_session_carries_on(self) -> None:
        session = self.start([GATED_BREAK, QUESTIONNAIRE, PAGE])
        self.move(session, 0, "release")
        self.complete(session, 0)
        self.answer(session, 1)
        self.assertEqual(self.states(session), ["completed", "completed", "ready"])

        # The first step again: its gate holds it until a new release, and the last step waits behind it
        restarted = self.move(session, 0, "restart").data["steps"][0]
        self.assertEqual((restarted["state"], restarted["released_at"], restarted["completed_at"]), ("gated", None, None))
        self.assertIsNotNone(restarted["restarted_at"])
        self.assertEqual(self.states(session), ["gated", "completed", "waiting"])

        # Done again, the participant is back on the step they had reached
        self.move(session, 0, "release")
        self.complete(session, 0)
        self.assertEqual(self.states(session), ["completed", "completed", "ready"])

    # A questionnaire whose answers were submitted stays as it is
    def test_a_submitted_questionnaire_cannot_be_restarted(self) -> None:
        session = self.start([QUESTIONNAIRE, PAGE])
        self.answer(session, 0)
        refused = self.move(session, 0, "restart")
        self.assertEqual(refused.status_code, 400)
        self.assertIn("can't be reopened", str(refused.data[0]))
        self.assertEqual(self.states(session), ["completed", "ready"])

    # A step the participant hasn't reached can't be restarted, but one skipped by mistake can
    def test_only_a_step_the_participant_reached_restarts(self) -> None:
        session = self.start([PAGE, QUESTIONNAIRE, PAGE])
        refused = self.move(session, 1, "restart")
        self.assertEqual(refused.status_code, 400)
        self.assertIn("hasn't reached", str(refused.data[0]))

        # The questionnaire is skipped ahead, then put back: it has no answers to keep
        self.move(session, 1, "skip")
        self.complete(session, 0)
        self.assertEqual(self.states(session), ["completed", "skipped", "ready"])
        self.assertEqual(self.move(session, 1, "restart").status_code, 200)
        self.assertEqual(self.states(session), ["completed", "ready", "waiting"])

        # The step the session is on restarts too
        self.assertEqual(self.move(session, 1, "restart").status_code, 200)
        self.assertEqual(self.states(session), ["completed", "ready", "waiting"])

    # Ending a session early leaves its steps as they were, and frees its account
    def test_ending_early_stops_the_session_where_it_is(self) -> None:
        session = self.start([PAGE, GATED_BREAK])
        self.complete(session, 0)
        ended = self.end(session).data
        self.assertEqual((ended["status"], ended["steps_done"]), ("ended_early", 1))
        self.assertIsNotNone(ended["ended_at"])

        # A step it never did is on record as still pending, and is no longer the one it is on
        self.assertEqual([(step["status"], step["state"]) for step in ended["steps"]], [("completed", "completed"), ("pending", "waiting")])
        self.assertEqual(self.end(session).status_code, 400)
        self.assertEqual(self.move(session, 1, "release").status_code, 400)
        self.assertEqual(self.start([PAGE], "Next")["status"], "active")

    # The participant ID, the pilot mark, and the notes can be corrected, during a session and after it
    def test_what_the_researcher_typed_can_be_corrected_and_nothing_else(self) -> None:
        session  = self.start([PAGE])
        other    = make_study_account("session_p2")
        url      = reverse("study_session-detail", kwargs={"pk": session["id"]})
        response = self.api.patch(url, {"participant_code": " P70 ", "is_pilot": True, "notes": "Typed P07 by mistake", "status": "completed", "language": "de-DE", "profile": other.id}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual((response.data["participant_code"], response.data["is_pilot"], response.data["notes"]), ("P70", True, "Typed P07 by mistake"))
        self.assertEqual((response.data["status"], response.data["language"], response.data["profile"]),        ("active", "en-US", self.account.id))
        self.assertEqual(len(response.data["steps"]), 1)

        # Still correctable once it is over, and never to a blank ID
        self.end(session)
        self.assertEqual(self.api.patch(url, {"notes": "Ended: fire drill"}, format="json").data["notes"], "Ended: fire drill")
        self.assertEqual(self.api.patch(url, {"participant_code": " "}, format="json").status_code, 400)
        self.assertEqual(StudySession.objects.get(id=session["id"]).participant_code, "P70")
