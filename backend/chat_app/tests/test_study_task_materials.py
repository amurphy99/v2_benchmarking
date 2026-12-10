"""
The speech task materials: what each variant holds, and who reads them.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_study_task_materials`

`/api/study/tasks/` gives the Study Materials page every map, planning scenario,
and elicitation topic a protocol's chat step can name, in each content language
its chat type runs in. These tests check that staff and researchers get every
variant whole, that a scenario's card is the one a chat starts with, and that
nobody else gets them: they hold the avatar's map and its private constraints.

"""
from django.contrib.auth import get_user_model
from django.test         import TestCase
from django.urls         import reverse

from rest_framework.test import APIClient

# From this project
from chat_app.models                                              import Account
from chat_app.services.study.library                              import STUDY_CONTENTS
from chat_app.websocket.harnesses.cooperative_planning.harness    import PLANNING_SCENARIOS, PLANNING_VARIANTS
from chat_app.websocket.harnesses.cooperative_planning.plan_state import PLANNING_CARD_LABELS
from chat_app.websocket.harnesses.map_task.harness                import MAP_TASK_VARIANTS
from chat_app.websocket.harnesses.map_task.prompts                import MAP_TASK_INTRO
from chat_app.websocket.harnesses.speech_elicitation.topics       import ELICITATION_OPENINGS, ELICITATION_VARIANTS


# ================================================================================
# Task Materials Endpoint
# ================================================================================
# What staff and researchers get, and who is refused
class TaskMaterialsEndpointTests(TestCase):
    # One login of each kind
    def setUp(self) -> None:
        User = get_user_model()
        self.staff      = User.objects.create_user(username="tasks_staff", is_staff=True)
        self.researcher = User.objects.create_user(username="tasks_researcher")
        self.caregiver  = User.objects.create_user(username="tasks_caregiver")
        self.patient    = User.objects.create_user(username="tasks_patient")
        for user, role in ((self.researcher, "researcher"), (self.caregiver, "caregiver"), (self.patient, "patient")): Account.objects.create(user=user, role=role)

        self.api = APIClient()
        self.url = reverse("study_tasks")

    # One chat type's variants from a response, by id
    def variants_of(self, tasks: list[dict[str, object]], chat_type: str) -> dict[str, dict[str, object]]:
        task = next(task for task in tasks if task["chat_type"] == chat_type)
        return {variant["id"]: variant for variant in task["variants"]}

    # --------------------------------------------------------------------------------
    # What Is Sent
    # --------------------------------------------------------------------------------
    # Every variant of the three task chat types, in the order clients pick them and in every language
    def test_staff_and_researchers_read_every_variant(self) -> None:
        for user in (self.staff, self.researcher):
            self.api.force_authenticate(user=user)
            response = self.api.get(self.url)
            self.assertEqual(response.status_code, 200)

            tasks = response.data["tasks"]
            self.assertEqual([task["chat_type"] for task in tasks], ["map_task", "cooperative_planning", "speech_elicitation"])
            self.assertEqual([[variant["id"] for variant in task["variants"]] for task in tasks], [list(MAP_TASK_VARIANTS), list(PLANNING_VARIANTS), list(ELICITATION_VARIANTS)])
            for task in tasks:
                for variant in task["variants"]: self.assertEqual(list(variant["translations"]), list(STUDY_CONTENTS))

    # A map carries both maps as a client draws them, with its landmarks named in each language
    def test_a_map_has_both_maps_and_the_opening_lines(self) -> None:
        self.api.force_authenticate(user=self.researcher)
        demo = self.variants_of(self.api.get(self.url).data["tasks"], "map_task")["demo"]["translations"]

        english = demo["en"]
        self.assertIn("castle", [landmark["id"] for landmark in english["giver"   ]["landmarks"]])
        self.assertIn("lake",   [landmark["id"] for landmark in english["follower"]["landmarks"]])
        self.assertEqual((english["giver"]["route"][0], english["follower"]["start"]), ([0.30, 0.66], [0.30, 0.66]))
        self.assertEqual(english["lines"], {"about": MAP_TASK_INTRO["en"].about, "rules": MAP_TASK_INTRO["en"].rules, "start": MAP_TASK_INTRO["en"].start})

        # A translation keeps the map and renames its landmarks
        german = demo["de"]
        self.assertEqual([landmark["at"] for landmark in german["giver"]["landmarks"]], [landmark["at"] for landmark in english["giver"]["landmarks"]])
        self.assertNotEqual([landmark["label"] for landmark in german["giver"]["landmarks"]], [landmark["label"] for landmark in english["giver"]["landmarks"]])

    # A scenario carries the card a chat starts with, the avatar's own side, and the avatar's lines
    def test_a_scenario_has_the_starting_card_and_the_avatars_side(self) -> None:
        self.api.force_authenticate(user=self.researcher)
        dinner = self.variants_of(self.api.get(self.url).data["tasks"], "cooperative_planning")["dinner_party"]["translations"]

        for content in STUDY_CONTENTS:
            scenario, card = PLANNING_SCENARIOS[content]["dinner_party"], dinner[content]["card"]
            with self.subTest(content=content):
                # The card as a participant first sees it: their own side, and a blank line per item
                self.assertEqual((card["title"], card["brief"], card["labels"]), (scenario.title, scenario.participant.brief, PLANNING_CARD_LABELS[content]))
                self.assertEqual(card["constraints"], [constraint.text for constraint in scenario.participant.constraints])
                self.assertEqual([(item["id"], item["value"]) for item in card["items"]], [(item_id, None) for item_id in scenario.item_ids])
                self.assertFalse(card["complete"])

                # The avatar's side, what to agree on, and its first and last lines
                self.assertEqual(dinner[content]["avatar"], {"brief": scenario.avatar.brief, "constraints": [constraint.text for constraint in scenario.avatar.constraints]})
                self.assertEqual([item["label"] for item in dinner[content]["items"]], [item.label for item in scenario.items])
                self.assertEqual((dinner[content]["lines"]["about"], dinner[content]["lines"]["start"], dinner[content]["lines"]["closing"]), (scenario.intro, scenario.start_line, scenario.closing_line))

        # The card is marked with a language that speaks its content
        self.assertEqual([dinner[content]["card"]["language"] for content in ("en", "de", "el")], ["en-US", "de-DE", "el-GR"])

    # A topic carries its opening in each language, and the same angles in all of them
    def test_a_topic_has_its_opening_and_angles(self) -> None:
        self.api.force_authenticate(user=self.researcher)
        topic = self.variants_of(self.api.get(self.url).data["tasks"], "speech_elicitation")["pet_person"]["translations"]

        self.assertEqual({content: topic[content]["opening"] for content in STUDY_CONTENTS}, {content: ELICITATION_OPENINGS[content]["pet_person"] for content in STUDY_CONTENTS})
        self.assertEqual(topic["de"]["angles"], topic["en"]["angles"])
        self.assertGreater(len(topic["en"]["angles"]), 0)

    # --------------------------------------------------------------------------------
    # Who Is Refused
    # --------------------------------------------------------------------------------
    # A caregiver, a participant, and a logged-out visitor are refused (it holds the avatar's side)
    def test_everyone_else_is_refused(self) -> None:
        for user in (self.caregiver, self.patient):
            self.api.force_authenticate(user=user)
            self.assertEqual(self.api.get(self.url).status_code, 403)

        self.api.force_authenticate(user=None)
        self.assertEqual(self.api.get(self.url).status_code, 401)
