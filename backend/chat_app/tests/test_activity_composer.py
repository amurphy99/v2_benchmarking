"""Database/API checks for activity composition; no hosted-model calls are used."""
from copy import deepcopy

from asgiref.sync import async_to_sync
from django.contrib.auth import get_user_model
from django.db.models.deletion import ProtectedError
from django.test import TransactionTestCase
from rest_framework.test import APIClient

from chat_app.services.activity_services.schema import StateDefinition
from chat_app.models import Activity, RAGInstructions
from chat_app.services.activity_services.activity_composer import preview_activity, publish_activity, save_activity
from chat_app.services.activity_services.activity_definitions import DefinitionConflict, create_instruction, publish_instruction, update_instruction
from chat_app.websocket.harnesses.activity.repository import load_definition


class ActivityComposerTests(TransactionTestCase):
    # Exercise the actual async loader against committed fixtures, matching live use.
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="activity_editor", is_staff=True)
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.spec = StateDefinition(goals=[{"id": "detail", "description": "Discusses {{topic}}", "actor": "user"}]).model_dump()
        self.states = []
        for key in ("warm_greeting", "callback", "main_topic", "something_fun", "close_activity"):
            state = create_instruction({"name": key, "description": key, "instructions": "Talk about {{topic}}.", "variable_values": {"topic": ""}})
            state = update_instruction(state.pk, {"draft_spec": self.spec}, state.revision)
            self.states.append(publish_instruction(state.pk, state.revision, self.user))

    def draft(self, name, topic):
        """Give both day drafts the same shared states, with distinct activity values."""
        return {"name": name, "title": name, "variable_values": {"topic": topic}, "bindings": [
            {"instruction_id": state.pk, "key": state.name, "enabled": True, "variable_values": {}} for state in self.states]}

    def publish(self, activity):
        """Use the exact state-revision guards returned by the preview."""
        preview = preview_activity(activity, activity.revision)
        return publish_activity(activity.pk, activity.revision, preview["source_revisions"], self.user)

    def test_two_activities_share_five_states_and_keep_values_independent(self):
        day1 = self.publish(save_activity(self.draft("week1_day1", "where you grew up")))
        day2 = self.publish(save_activity(self.draft("week1_day2", "places you love")))
        rows1 = async_to_sync(load_definition)(day1.name)
        rows2 = async_to_sync(load_definition)(day2.name)
        self.assertEqual([row["instruction_id"] for row in rows1], [row["instruction_id"] for row in rows2])
        self.assertEqual(rows1[2]["instructions"], "Talk about where you grew up.")
        self.assertEqual(rows2[2]["instructions"], "Talk about places you love.")
        self.assertEqual(RAGInstructions.objects.count(), 5)

    def test_new_library_state_can_publish_with_empty_text_for_an_activity_to_replace(self):
        self.assertFalse(Activity.objects.exists())
        self.assertIsNone(self.states[0].activity_id)
        self.assertEqual(self.states[0].published_definition["source_instructions"], "Talk about {{topic}}.")

    def test_state_publication_does_not_change_either_activity_until_republished(self):
        day1 = self.publish(save_activity(self.draft("week1_day1", "music")))
        day2 = self.publish(save_activity(self.draft("week1_day2", "food")))
        state = self.states[2]
        state = update_instruction(state.pk, {"instructions": "A new question about {{topic}}.", "draft_spec": self.spec}, state.revision)
        publish_instruction(state.pk, state.revision, self.user)
        day1.refresh_from_db()
        day2.refresh_from_db()
        self.assertEqual(day1.published_definition["states"][2]["instructions"], "Talk about music.")
        self.assertEqual(day2.published_definition["states"][2]["instructions"], "Talk about food.")
        updated = self.publish(day1)
        self.assertGreater(updated.published_revision, day1.published_revision)
        self.assertEqual(updated.published_definition["states"][2]["instructions"], "A new question about music.")

    def test_source_changed_since_preview_requires_a_new_review(self):
        activity = save_activity(self.draft("week1_day1", "music"))
        preview = preview_activity(activity, activity.revision)
        state = self.states[2]
        state = update_instruction(state.pk, {"description": "Changed", "draft_spec": self.spec}, state.revision)
        publish_instruction(state.pk, state.revision, self.user)
        with self.assertRaises(DefinitionConflict):
            publish_activity(activity.pk, activity.revision, preview["source_revisions"], self.user)

    def test_draft_edits_and_cancellation_do_not_mutate_the_publication(self):
        activity = self.publish(save_activity(self.draft("week1_day1", "music")))
        original = deepcopy(activity.published_definition)
        edited = save_activity({"variable_values": {"topic": "food"}}, activity_id=activity.pk, expected_revision=activity.revision)
        self.assertEqual(edited.published_definition, original)
        with self.assertRaises(DefinitionConflict):
            save_activity({"title": "Stale"}, activity_id=activity.pk, expected_revision=activity.revision)

    def test_referenced_state_deletion_is_protected_and_explained_by_the_api(self):
        save_activity(self.draft("week1_day1", "music"))
        with self.assertRaises(ProtectedError):
            self.states[0].delete()
        response = self.client.delete(f"/api/rags/{self.states[0].pk}/")
        self.assertEqual(response.status_code, 400, response.data)

    def test_invalid_binding_replacement_rolls_back_the_activity_draft(self):
        activity = save_activity(self.draft("week1_day1", "music"))
        bad = self.draft("week1_day1", "music")
        bad["bindings"][1]["key"] = bad["bindings"][0]["key"]
        with self.assertRaises(ValueError):
            save_activity(bad, activity_id=activity.pk, expected_revision=activity.revision)
        activity.refresh_from_db()
        self.assertEqual(activity.revision, 1)
        self.assertEqual(activity.state_bindings.count(), 5)

    def test_nontext_activity_and_binding_values_are_rejected_before_saving(self):
        for scope in ("activity", "binding"):
            for value in (None, 3, False, ["music"]):
                with self.subTest(scope=scope, value=value):
                    data = self.draft("invalid_values", "music")
                    target = data if scope == "activity" else data["bindings"][0]
                    target["variable_values"] = {"topic": value}
                    response = self.client.post("/api/activities/", data, format="json")
                    self.assertEqual(response.status_code, 400, response.data)
        self.assertFalse(Activity.objects.filter(name="invalid_values").exists())

    def test_staff_api_saves_previews_and_publishes_the_resolved_activity(self):
        response = self.client.post("/api/activities/", self.draft("week1_day1", "music"), format="json")
        self.assertEqual(response.status_code, 201, response.data)
        path = f"/api/activities/{response.data['id']}"
        preview = self.client.post(f"{path}/preview/", {"expected_revision": response.data["revision"]}, format="json")
        self.assertEqual(preview.status_code, 200, preview.data)
        publication = self.client.post(f"{path}/publish/", {"expected_revision": response.data["revision"], "source_revisions": preview.data["source_revisions"]}, format="json")
        self.assertEqual(publication.status_code, 200, publication.data)
        self.assertEqual(publication.data["published_definition"]["states"][2]["instructions"], "Talk about music.")

    def test_nonstaff_and_unauthenticated_callers_cannot_access_composition(self):
        activity = save_activity(self.draft("week1_day1", "music"))
        self.client.force_authenticate(None)
        self.assertIn(self.client.get("/api/activities/").status_code, (401, 403))
        self.user.is_staff = False
        self.user.save(update_fields=["is_staff"])
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.get("/api/activities/").status_code, 403)
        self.assertEqual(self.client.post(f"/api/activities/{activity.pk}/preview/", {"expected_revision": 1}, format="json").status_code, 403)
