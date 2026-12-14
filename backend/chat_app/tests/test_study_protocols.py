"""
Study protocols: who builds them, what a step may hold, locking, and copying.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_study_protocols`

A protocol is a named, ordered list of steps: questionnaires and text pages from
the library, and chats with everything they run with. These tests check that
only staff and researchers reach protocols, that a step is saved whole and only
when everything it names exists, that a locked protocol takes no change but its
lock, and that a copy is a new, unlocked protocol under a name of its own.

"""
import unittest

from django.contrib.auth import get_user_model
from django.test         import TestCase
from django.urls         import reverse

from rest_framework.test import APIClient

# From this project
from chat_app.models                   import Account, StudyProtocol
from chat_app.services.study.protocols import StepsRejected, check_steps

# The shared features every task chat type switches, all on (as the cues condition starts them)
ALL_ON = {"backchannels": True, "turn_end": True, "misheard": True, "overlap": True, "state_lights": True}

# One step of each kind, written out whole as the designer page saves them
PLANNING_STEP      = {"kind": "chat", "chat_type": "cooperative_planning", "condition": "cues", "variant": "dinner_party", "features": ALL_ON, "prop": "used", "subtitles": False, "avatar": "", "show_reveal": False, "gate": False}
QUESTIONNAIRE_STEP = {"kind": "questionnaire", "questionnaire": "sample_pre_session", "gate": False}
TEXT_PAGE_STEP     = {"kind": "text_page", "text_page": "sample_break", "gate": True}


# The planning step with some of its keys replaced, or left out when given as None
def planning_step(**changes: object) -> dict[str, object]:
    step = {**PLANNING_STEP, **changes}
    return {key: value for key, value in step.items() if value is not None}

# One protocol body for the API
def protocol_body(name: str = "Order A", steps: object = None, **more: object) -> dict[str, object]:
    return {"name": name, "description": "", "steps": [QUESTIONNAIRE_STEP, PLANNING_STEP, TEXT_PAGE_STEP] if (steps is None) else steps, "show_progress": True, "locked": False, **more}


# ================================================================================
# Checking Steps
# ================================================================================
class StepCheckTests(unittest.TestCase):
    # The one problem these steps are refused for
    def problem(self, steps: object) -> str:
        with self.assertRaises(StepsRejected) as refused: check_steps(steps)
        self.assertEqual(len(refused.exception.problems), 1, refused.exception.problems)
        return refused.exception.problems[0]

    # A step of each kind is kept whole, in order
    def test_whole_steps_are_kept_as_they_are(self) -> None:
        steps = [QUESTIONNAIRE_STEP, PLANNING_STEP, TEXT_PAGE_STEP]
        self.assertEqual(check_steps(steps), steps)
        self.assertEqual(check_steps([]), [])

    # A step that leaves out what has a default comes back whole
    def test_a_step_is_filled_in_where_it_has_defaults(self) -> None:
        checked = check_steps([{"kind": "text_page", "text_page": "sample_break"}, planning_step(subtitles=None, avatar=None, show_reveal=None, gate=None)])
        self.assertEqual(checked, [{**TEXT_PAGE_STEP, "gate": False}, PLANNING_STEP])

    # A chat type without conditions, variants, features, or a prop setting takes none
    def test_an_open_conversation_names_nothing(self) -> None:
        step = {"kind": "chat", "chat_type": "unguided"}
        self.assertEqual(check_steps([step]), [{**step, "condition": "", "variant": "", "features": {}, "prop": "", "subtitles": False, "avatar": "", "show_reveal": False, "gate": False}])
        self.assertIn("`condition`", self.problem([{**step, "condition": "cues"}]))
        self.assertIn("`prop`",      self.problem([{**step, "prop": "none"}]))

    # A chat step names a condition, a variant, every feature its chat type has, and a level for its prop, and only those
    def test_a_chat_step_must_fit_its_chat_type(self) -> None:
        refused = {
            "there is no chat type"  : planning_step(chat_type="bingo"),
            "`condition` must be"    : planning_step(condition="loud"),
            "`variant` must be"      : planning_step(variant="hcrc_1"),
            "`features` must switch" : planning_step(features={**ALL_ON, "telepathy": True}),
            "`prop` must be"         : planning_step(prop="raised"),
            "`avatar` must be"       : planning_step(avatar="dragon"),
        }
        for expected, step in refused.items(): self.assertIn(expected, self.problem([step]), expected)

        # Leaving one out is refused too: nothing a chat runs with is left to a default
        for key in ("condition", "variant", "prop"): self.assertIn(f"`{key}` must be", self.problem([planning_step(**{key: None})]))
        self.assertIn("`features` must switch", self.problem([planning_step(features={"backchannels": True})]))

    # A chat type whose avatar has a prop takes any of the three levels, whatever its condition, and the task
    # whose avatar has none takes `none` alone
    def test_a_prop_level_must_be_one_its_chat_type_takes(self) -> None:
        for chat_type, variant in (("cooperative_planning", "dinner_party"), ("map_task", "demo"), ("negotiation", "hotel_room")):
            for condition in ("cues", "no_cues"):
                for level in ("none", "shown", "used"):
                    step = planning_step(chat_type=chat_type, variant=variant, condition=condition, prop=level)
                    self.assertEqual(check_steps([step])[0]["prop"], level, (chat_type, condition, level))

        talking = {"chat_type": "speech_elicitation", "variant": "pet_person"}
        self.assertEqual(check_steps([planning_step(**talking, prop="none")])[0]["prop"], "none")
        for level in ("shown", "used", ""): self.assertIn("`prop` must be one of: none", self.problem([planning_step(**talking, prop=level)]), level)

    # Each feature can be switched on its own, whatever the condition
    def test_features_are_switched_one_by_one(self) -> None:
        mixed = {**ALL_ON, "overlap": False, "misheard": False}
        self.assertEqual(check_steps([planning_step(condition="no_cues", features=mixed)])[0]["features"], mixed)

    # A questionnaire or text page must be one the library has
    def test_a_library_step_must_name_a_file_the_library_has(self) -> None:
        self.assertIn("no questionnaire `nope`", self.problem([{"kind": "questionnaire", "questionnaire": "nope"}]))
        self.assertIn("no text page `nope`",     self.problem([{"kind": "text_page", "text_page": "nope"}]))
        self.assertIn("no questionnaire",        self.problem([{"kind": "questionnaire", "questionnaire": "sample_break"}]))

    # An unknown key, a value of another type, or an unknown kind is refused, naming the step
    def test_a_malformed_step_is_refused_by_its_place_in_the_list(self) -> None:
        self.assertTrue(self.problem([QUESTIONNAIRE_STEP, planning_step(colour="blue")]).startswith("Step 2, `colour`:"))
        self.assertTrue(self.problem([planning_step(subtitles="yes")]).startswith("Step 1, `subtitles`:"))
        self.assertTrue(self.problem([planning_step(features={**ALL_ON, "overlap": 1})]).startswith("Step 1, `features.overlap`:"))
        self.assertTrue(self.problem([QUESTIONNAIRE_STEP, TEXT_PAGE_STEP, {"kind": "quiz"}]).startswith("Step 3:"))
        self.assertTrue(self.problem([TEXT_PAGE_STEP, "a questionnaire"]).startswith("Step 2:"))
        self.assertTrue(self.problem({"kind": "text_page"}).startswith("Steps:"))

        # A key that shares its kind's name is still named
        self.assertTrue(self.problem([{"kind": "text_page", "text_page": 5}]).startswith("Step 1, `text_page`:"))

    # Every problem is reported at once, each with its step
    def test_every_problem_is_listed(self) -> None:
        with self.assertRaises(StepsRejected) as refused: check_steps([planning_step(variant="nope"), {"kind": "text_page", "text_page": "nope"}])
        self.assertEqual([problem.split(":")[0] for problem in refused.exception.problems], ["Step 1", "Step 2"])


# ================================================================================
# The Protocol Endpoints
# ================================================================================
# Staff and researchers build protocols; nobody else reaches them
class ProtocolEndpointTests(TestCase):
    # One login of each kind
    def setUp(self) -> None:
        User = get_user_model()
        self.staff      = User.objects.create_user(username="protocol_staff", is_staff=True)
        self.researcher = User.objects.create_user(username="protocol_researcher")
        self.caregiver  = User.objects.create_user(username="protocol_caregiver")
        self.patient    = User.objects.create_user(username="protocol_patient")
        for user, role in ((self.researcher, "researcher"), (self.caregiver, "caregiver"), (self.patient, "patient")): Account.objects.create(user=user, role=role)

        self.api      = APIClient()
        self.list_url = reverse("study_protocol-list")
        self.api.force_authenticate(user=self.researcher)

    # One saved protocol's URL, or its copy's
    def url(self, protocol_id: int, action: str = "detail") -> str:
        return reverse(f"study_protocol-{action}", kwargs={"pk": protocol_id})

    # Create a protocol as the logged-in user, and return it as saved
    def create(self, **body: object) -> dict[str, object]:
        response = self.api.post(self.list_url, protocol_body(**body), format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    # --------------------------------------------------------------------------------
    # Access
    # --------------------------------------------------------------------------------
    # A caregiver, a participant, and a logged-out visitor are refused everything
    def test_only_staff_and_researchers_reach_protocols(self) -> None:
        protocol = self.create()
        for user in (self.caregiver, self.patient, None):
            self.api.force_authenticate(user=user)
            refused = 401 if (user is None) else 403
            self.assertEqual(self.api.get (self.list_url).status_code,                                  refused)
            self.assertEqual(self.api.post(self.list_url, protocol_body("Other"), format="json").status_code, refused)
            self.assertEqual(self.api.get (self.url(protocol["id"])).status_code,                        refused)
            self.assertEqual(self.api.post(self.url(protocol["id"], "duplicate")).status_code,           refused)
        self.assertEqual(StudyProtocol.objects.count(), 1)

    # Protocols are one shared set: staff see and change what a researcher made
    def test_protocols_are_shared(self) -> None:
        protocol = self.create()
        self.assertEqual(protocol["created_by"], "protocol_researcher")

        self.api.force_authenticate(user=self.staff)
        self.assertEqual([listed["name"] for listed in self.api.get(self.list_url).data], ["Order A"])
        response = self.api.put(self.url(protocol["id"]), protocol_body("Order A", steps=[TEXT_PAGE_STEP], description="Trimmed"), format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["created_by"], "protocol_researcher")
        self.assertEqual(StudyProtocol.objects.get(id=protocol["id"]).steps, [TEXT_PAGE_STEP])

    # --------------------------------------------------------------------------------
    # Saving
    # --------------------------------------------------------------------------------
    # A protocol is saved with each step whole, in the order sent
    def test_a_protocol_is_saved_whole(self) -> None:
        protocol = self.create(steps=[{"kind": "text_page", "text_page": "sample_break"}, PLANNING_STEP], show_progress=False)
        saved    = StudyProtocol.objects.get(id=protocol["id"])
        self.assertEqual(saved.steps, [{**TEXT_PAGE_STEP, "gate": False}, PLANNING_STEP])
        self.assertEqual((saved.show_progress, saved.locked, saved.created_by), (False, False, self.researcher))
        self.assertEqual(protocol["steps"], saved.steps)

    # A protocol whose steps are refused isn't saved, and the reply lists each problem
    def test_refused_steps_save_nothing(self) -> None:
        response = self.api.post(self.list_url, protocol_body(steps=[planning_step(variant="nope"), TEXT_PAGE_STEP, {"kind": "text_page", "text_page": "nope"}]), format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual([str(problem).split(":")[0] for problem in response.data["steps"]], ["Step 1", "Step 3"])
        self.assertFalse(StudyProtocol.objects.exists())

    # Two protocols can't share a name, and a name can't be blank
    def test_a_name_is_needed_and_is_its_own(self) -> None:
        self.create()
        self.assertEqual(self.api.post(self.list_url, protocol_body("Order A"), format="json").status_code, 400)
        self.assertEqual(self.api.post(self.list_url, protocol_body("   "),     format="json").status_code, 400)
        self.assertEqual(StudyProtocol.objects.count(), 1)

    # --------------------------------------------------------------------------------
    # Locking
    # --------------------------------------------------------------------------------
    # A locked protocol refuses a change and a delete, and takes both again once unlocked
    def test_a_locked_protocol_takes_no_change_but_its_lock(self) -> None:
        protocol = self.create()
        url      = self.url(protocol["id"])
        self.assertEqual(self.api.patch(url, {"locked": True}, format="json").status_code, 200)

        # Refused: a new name, new steps, and a delete
        self.assertEqual(self.api.patch(url, {"name": "Order B"}, format="json").status_code,                   400)
        self.assertEqual(self.api.put  (url, protocol_body(steps=[TEXT_PAGE_STEP], locked=True), format="json").status_code, 400)
        self.assertEqual(self.api.delete(url).status_code,                                                       400)
        saved = StudyProtocol.objects.get(id=protocol["id"])
        self.assertEqual((saved.name, len(saved.steps), saved.locked), ("Order A", 3, True))

        # Accepted: a save that repeats what is saved, and the unlock
        self.assertEqual(self.api.put  (url, protocol_body(locked=True), format="json").status_code, 200)
        self.assertEqual(self.api.patch(url, {"locked": False}, format="json").status_code,          200)
        self.assertEqual(self.api.patch(url, {"name": "Order B"}, format="json").status_code,        200)
        self.assertEqual(self.api.delete(url).status_code,                                           204)
        self.assertFalse(StudyProtocol.objects.exists())

    # --------------------------------------------------------------------------------
    # Copying
    # --------------------------------------------------------------------------------
    # A copy has the same steps and settings, a name of its own, no lock, and its copier as its maker
    def test_a_copy_is_a_new_unlocked_protocol(self) -> None:
        protocol = self.create(description="Cues first", show_progress=False)
        self.api.patch(self.url(protocol["id"]), {"locked": True}, format="json")

        self.api.force_authenticate(user=self.staff)
        first  = self.api.post(self.url(protocol["id"], "duplicate"))
        second = self.api.post(self.url(protocol["id"], "duplicate"))
        self.assertEqual((first.status_code, second.status_code), (201, 201))
        self.assertEqual((first.data["name"], second.data["name"]), ("Order A (copy)", "Order A (copy 2)"))

        copy = StudyProtocol.objects.get(id=first.data["id"])
        self.assertEqual((copy.steps, copy.description, copy.show_progress), (protocol["steps"], "Cues first", False))
        self.assertEqual((copy.locked, copy.created_by), (False, self.staff))

    # A copy's name is cut to fit when the protocol's own is as long as a name may be
    def test_a_copy_of_a_long_name_still_fits(self) -> None:
        protocol = self.create(name="x" * 100)
        response = self.api.post(self.url(protocol["id"], "duplicate"))
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["name"], "x" * 93 + " (copy)")
