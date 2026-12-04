"""
A study session from the participant's side: what their page is sent, and moves.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_study_participant`

A study account's page asks what to show, and the participant completes a page
of text, answers a questionnaire, and continues after a chat. These tests check
what the page is sent (and never sent: a chat step's condition, and the files'
notes for researchers), that it comes in the session's language, which language
the page's own words are in, and what each of the participant's moves needs.
How a chat step follows its attempts is in `test_study_chat_steps.py`.

"""
from unittest.mock import patch

import json

from django.contrib.auth import get_user_model
from django.urls         import reverse

from rest_framework.response import Response
from rest_framework.test     import APIClient

# From this project
from chat_app.models                    import Account, Profile, QuestionnaireResponse, StudyStep
from chat_app.services.study.library    import QUESTIONNAIRES, TEXT_PAGES
from chat_app.tests.test_study_sessions import ALL_OFF, GATED_BREAK, PAGE, QUESTIONNAIRE, StudySessionTestCase
from chat_app.tests.test_study_sessions import add_attempt, chat_step, make_protocol, make_study_account, real_answers

# What a chat step's condition would appear as in anything a participant is sent
CONDITION_KEYS = ("condition", "variant", "features", "no_cues", "backchannels")


# ================================================================================
# The Participant's Page
# ================================================================================
# A study account signed in to `page`, beside the researcher signed in to `api`
class ParticipantPageTests(StudySessionTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.page = APIClient()
        self.page.force_authenticate(user=self.participant)

    # What the page is told to show now
    def shown(self) -> dict[str, object] | None:
        return self.page.get(reverse("study_participant")).data["session"]

    # The participant's own moves, as their page makes them
    def post_complete(self, step_id: int) -> Response:
        return self.page.post(reverse("study_participant_complete", kwargs={"step_id": step_id}))

    def post_answers(self, step_id: int, answers: object) -> Response:
        return self.page.post(reverse("study_participant_response", kwargs={"step_id": step_id}), {"answers": answers}, format="json")

    # --------------------------------------------------------------------------------
    # Access
    # --------------------------------------------------------------------------------
    # Nothing is shown until a session has run on the account, and the answer is never cached
    def test_nothing_is_shown_until_a_session_starts(self) -> None:
        response = self.page.get(reverse("study_participant"))
        self.assertEqual((response.status_code, response.data), (200, {"session": None, "content_language": "en"}))
        self.assertEqual(response["Cache-Control"], "private, no-store")

    # The researcher, a regular participant, and a logged-out visitor have no study page
    def test_only_a_study_account_reaches_its_session(self) -> None:
        session = self.start([PAGE])
        regular = get_user_model().objects.create_user(username="page_regular")
        Profile.objects.create(account=Account.objects.create(user=regular, role="patient"))

        for user in (self.researcher, regular, None):
            self.page.force_authenticate(user=user)
            refused = 401 if (user is None) else 403
            self.assertEqual(self.page.get(reverse("study_participant")).status_code,         refused)
            self.assertEqual(self.post_complete(session["steps"][0]["id"]).status_code,        refused)
            self.assertEqual(self.post_answers(session["steps"][0]["id"], {}).status_code,     refused)
        self.assertEqual(self.states(session), ["ready"])

    # --------------------------------------------------------------------------------
    # A Whole Session
    # --------------------------------------------------------------------------------
    # A page of text, a questionnaire, and a chat, each shown with what the page needs, then the end
    def test_a_participant_walks_through_a_session(self) -> None:
        session           = self.start([PAGE, QUESTIONNAIRE, chat_step(condition="no_cues", features=ALL_OFF, subtitles=True, avatar="robot", show_reveal=True)])
        page, form, task = [step["id"] for step in session["steps"]]

        # 1) The page of text, as its file is written but without the researchers' description
        shown = self.shown()
        self.assertEqual((shown["id"], shown["status"], shown["language"], shown["progress"]), (session["id"], "active", "en-US", {"part": 1, "of": 3}))
        self.assertEqual((shown["step"]["id"], shown["step"]["state"], shown["step"]["kind"]),  (page, "ready", "text_page"))
        self.assertEqual(set(shown["step"]["text_page"]), {"kind", "title", "blocks"})
        self.assertEqual(shown["step"]["text_page"]["title"], TEXT_PAGES["sample_instructions"]["en"].title)

        # 2) Continue: the questionnaire, as a client draws it
        shown = self.post_complete(page).data["session"]
        self.assertEqual((shown["progress"], shown["step"]["id"], shown["step"]["kind"]), ({"part": 2, "of": 3}, form, "questionnaire"))
        self.assertEqual(shown["step"]["questionnaire"]["title"], QUESTIONNAIRES["sample_mid_session"]["en"].title)
        self.assertNotIn("description", shown["step"]["questionnaire"])
        self.assertEqual(self.post_complete(form).status_code, 400)

        # 3) Its answers: the chat step, with how it is shown and nothing of what it runs
        shown = self.post_answers(form, real_answers("sample_mid_session")).data["session"]
        self.assertEqual(shown["step"], {"id": task, "state": "ready", "kind": "chat", "chat": {"chat_type": "speech_elicitation", "avatar": "robot", "subtitles": True, "show_reveal": True}})
        for key in CONDITION_KEYS: self.assertNotIn(key, json.dumps(shown, default=str))

        # 4) A chat that ended normally, with the participant's speech, can be continued from
        self.assertEqual(self.post_complete(task).status_code, 400)
        add_attempt(StudyStep.objects.get(id=task), end_reason="task")
        self.assertEqual(self.shown()["step"]["state"], "ended")
        over = self.post_complete(task).data["session"]

        # 5) After its last step the session is over, which is all the page is told
        self.assertEqual(set(over), {"id", "status", "ended_at"})
        self.assertEqual((over["id"], over["status"]), (session["id"], "completed"))
        self.assertEqual(self.read(session)["status"], "completed")

    # A step waiting for its release shows nothing of itself, and can't be moved on from
    def test_a_gated_step_shows_nothing_until_it_is_released(self) -> None:
        session = self.start([GATED_BREAK])
        step_id = session["steps"][0]["id"]
        self.assertEqual(self.shown()["step"], {"id": step_id, "state": "gated"})
        self.assertEqual(self.post_complete(step_id).status_code, 400)
        self.assertIsNone(StudyStep.objects.get(id=step_id).opened_at)

        # Released, it is shown, and that first showing is when the participant got it
        self.move(session, 0, "release")
        self.assertEqual((self.shown()["step"]["state"], self.shown()["step"]["kind"]), ("ready", "text_page"))
        opened = StudyStep.objects.get(id=step_id).opened_at
        self.assertIsNotNone(opened)
        self.shown()
        self.assertEqual(StudyStep.objects.get(id=step_id).opened_at, opened)

    # Pages come in the language the session started in, whatever the account is set to later
    def test_a_session_is_shown_in_its_own_language(self) -> None:
        Profile.objects.filter(id=self.account.id).update(language="de-DE")
        session = self.start([PAGE, QUESTIONNAIRE])
        Profile.objects.filter(id=self.account.id).update(language="en-US")

        shown = self.shown()
        self.assertEqual((shown["language"], shown["step"]["text_page"]["title"]), ("de-DE", TEXT_PAGES["sample_instructions"]["de"].title))
        shown = self.post_complete(session["steps"][0]["id"]).data["session"]
        self.assertEqual(shown["step"]["questionnaire"]["title"], QUESTIONNAIRES["sample_mid_session"]["de"].title)

        # Its answers are saved with that language
        self.post_answers(session["steps"][1]["id"], real_answers("sample_mid_session"))
        self.assertEqual(QuestionnaireResponse.objects.get().language, "de-DE")

    # A pilot's untranslated file comes in English and says so, and its answers record that language
    def test_a_pilot_is_shown_an_untranslated_file_in_english(self) -> None:
        Profile.objects.filter(id=self.account.id).update(language="de-DE")
        with patch.dict(QUESTIONNAIRES["sample_mid_session"]):
            del QUESTIONNAIRES["sample_mid_session"]["de"]
            session = self.start([QUESTIONNAIRE, PAGE], is_pilot=True)

            # The page's own words stay German, and the questionnaire is the English file
            view  = self.page.get(reverse("study_participant")).data
            shown = view["session"]["step"]
            self.assertEqual((view["content_language"], shown["untranslated"]), ("de", True))
            self.assertEqual(shown["questionnaire"]["title"], QUESTIONNAIRES["sample_mid_session"]["en"].title)

            # Its answers say which language was read, and the translated page after it is German
            shown = self.post_answers(session["steps"][0]["id"], real_answers("sample_mid_session")).data["session"]["step"]
            self.assertEqual(QuestionnaireResponse.objects.get().language, "en-US")
            self.assertEqual((shown["untranslated"], shown["text_page"]["title"]), (False, TEXT_PAGES["sample_instructions"]["de"].title))

        # Answers read in English keep the session a pilot, even once the translation exists
        url = reverse("study_session-detail", kwargs={"pk": session["id"]})
        self.assertEqual(self.api.patch(url, {"is_pilot": False}, format="json").status_code, 400)

    # The page's own words follow the account until a session runs on it, and then that session
    def test_the_pages_own_words_follow_the_account_then_the_session(self) -> None:
        words = lambda: self.page.get(reverse("study_participant")).data["content_language"]

        # No session yet: the account's language (English for one no chat runs in)
        Profile.objects.filter(id=self.account.id).update(language="es-ES")
        self.assertEqual(words(), "en")
        Profile.objects.filter(id=self.account.id).update(language="el-GR")
        self.assertEqual(words(), "el")

        # A session keeps the language it started in, running and once it is over
        Profile.objects.filter(id=self.account.id).update(language="de-DE")
        session = self.start([PAGE, PAGE])
        Profile.objects.filter(id=self.account.id).update(language="el-GR")
        self.assertEqual(words(), "de")
        self.assertEqual(self.post_complete(session["steps"][0]["id"]).data["content_language"], "de")
        self.end(session)
        self.assertEqual((self.shown()["status"], words()), ("ended_early", "de"))

    # A protocol that hides the progress marker sends none
    def test_progress_is_left_out_when_the_protocol_hides_it(self) -> None:
        self.assertEqual(self.post_start(make_protocol([PAGE], show_progress=False)).status_code, 201)
        self.assertIsNone(self.shown()["progress"])

    # The page keeps showing a session's end until the next session starts on the account
    def test_the_next_session_replaces_the_last_ones_end(self) -> None:
        first = self.start([PAGE, PAGE])
        self.end(first)
        self.assertEqual((self.shown()["id"], self.shown()["status"]), (first["id"], "ended_early"))

        second = self.start([PAGE], "Next")
        self.assertEqual((self.shown()["id"], self.shown()["status"]), (second["id"], "active"))

    # --------------------------------------------------------------------------------
    # Moves
    # --------------------------------------------------------------------------------
    # Answers that are missing or not valid save nothing and say what is wrong, by item
    def test_answers_are_checked_before_anything_is_saved(self) -> None:
        session = self.start([QUESTIONNAIRE, PAGE])
        step_id = session["steps"][0]["id"]
        answers = real_answers("sample_mid_session")
        needed  = next(item.id for section in QUESTIONNAIRES["sample_mid_session"]["en"].sections for item in section.items if item.required)

        refused = self.post_answers(step_id, {**{key: value for key, value in answers.items() if key != needed}, "made_up": 3})
        self.assertEqual(refused.status_code, 400)
        self.assertEqual({key: str(error) for key, error in refused.data["answers"].items()}, {needed: "required", "made_up": "unknown_item"})
        self.assertEqual(self.post_answers(step_id, [3, 4]).status_code, 400)
        self.assertFalse(QuestionnaireResponse.objects.exists())
        self.assertEqual(self.states(session), ["ready", "waiting"])

        # Real answers are saved by item id, with the questionnaire's version, and the step is done
        self.assertEqual(self.post_answers(step_id, answers).status_code, 200)
        saved = QuestionnaireResponse.objects.get()
        self.assertEqual((saved.step_id, saved.questionnaire, saved.version, saved.language), (step_id, "sample_mid_session", QUESTIONNAIRES["sample_mid_session"]["en"].version, "en-US"))
        self.assertEqual(saved.answers, answers)

        # The researcher reads them with the step, and a second set is refused: the session has moved on
        read = self.read(session)["steps"][0]
        self.assertEqual((read["state"], read["response"]["answers"], read["response"]["version"]), ("completed", answers, saved.version))
        self.assertEqual(self.post_answers(step_id, answers).status_code, 400)
        self.assertEqual(QuestionnaireResponse.objects.count(), 1)

    # Only the step the session is on takes a move, and only the move its kind takes
    def test_a_move_must_be_on_the_step_the_session_is_on(self) -> None:
        session    = self.start([PAGE, QUESTIONNAIRE])
        page, form = [step["id"] for step in session["steps"]]

        # Refused: the next step, a step that doesn't exist, and answers to a page of text
        self.assertEqual(self.post_complete(form).status_code,                                400)
        self.assertEqual(self.post_complete(form + 1_000).status_code,                        400)
        self.assertEqual(self.post_answers(page, real_answers("sample_mid_session")).status_code, 400)
        self.assertEqual(self.states(session), ["ready", "waiting"])

        # Another account's session takes none of this account's moves
        other      = make_study_account("page_p2")
        other_page = APIClient()
        other_page.force_authenticate(user=other.account.user)
        self.assertEqual(other_page.post(reverse("study_participant_complete", kwargs={"step_id": page})).status_code, 400)
        self.assertEqual(other_page.get(reverse("study_participant")).data, {"session": None, "content_language": "en"})
        self.assertEqual(self.states(session), ["ready", "waiting"])

        # A session that is over takes none either
        self.end(session)
        self.assertEqual(self.post_complete(page).status_code, 400)
