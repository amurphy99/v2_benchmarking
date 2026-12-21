"""Activity-specific goal generation, review guards, and deletion without hosted calls."""
from copy import deepcopy
from datetime import timedelta
import json
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

from asgiref.sync import async_to_sync
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from chat_app.models import Activity, ActivityStateBinding, InstructionCompilationJob, RAGInstructions
from chat_app.services.activity_services import activity_chat_settings
from chat_app.services.activity_services.activity_composer import save_activity, preview_activity, publish_activity, delete_activity
from chat_app.services.activity_services.activity_definitions import (create_instruction, update_instruction, publish_instruction,
    request_compilation, claim_compilation, finish_compilation, DefinitionConflict)
from chat_app.services.activity_services.activity_state_specs import request_binding_compilation, claim_binding_compilation, finish_binding_compilation
from chat_app.services.activity_services.activity_compilation_runner import process_compilation
from chat_app.services.activity_services.schema import StateDefinition
from chat_app.websocket.agents.activity_compiler import ActivityCompilerAgent, ACTIVITY_STATE_PROMPT
from chat_app.websocket.harnesses.activity.repository import load_definition


class ActivityStateSpecificationTests(TransactionTestCase):
    def setUp(self):
        configuration = patch.multiple(activity_chat_settings, ACTIVITY_COMPILER_MAX_ATTEMPTS=2,
                                       ACTIVITY_COMPILER_MODEL="test-model", ACTIVITY_COMPILER_LEASE_SEC=600,
                                       ACTIVITY_COMPILER_RETRY_SEC=0)
        configuration.start()
        self.addCleanup(configuration.stop)
        self.user = get_user_model().objects.create_user(username="activity_goal_editor", is_staff=True)
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.base = StateDefinition(goals=[
            {"id": "introduce", "description": "Introduces itself when first meeting is {{first_meeting}}", "actor": "assistant"},
            {"id": "detail", "description": "Shares a detail about {{topic}}", "actor": "user"}],
            target_duration_seconds=180).model_dump()
        source = create_instruction({"name": "week1_greeting", "description": "A reusable greeting",
            "instructions": "First meeting: {{first_meeting}}. Discuss {{topic}}.",
            "variable_values": {"first_meeting": "yes", "topic": "a favorite place"}})
        source = update_instruction(source.pk, {"draft_spec": self.base}, source.revision)
        self.source = publish_instruction(source.pk, source.revision, self.user)
        self.activity = self.make_activity("day1", "hometown")

    def make_activity(self, name, topic, first_meeting="yes"):
        """Reference the same source instructions with independent per-state values."""
        return save_activity({"name": name, "title": name, "bindings": [{"instruction_id": self.source.pk,
            "key": "start_conversation", "enabled": True, "variable_values": {"first_meeting": first_meeting, "topic": topic}}]})

    def binding_data(self, activity=None):
        """Use the API's actual placement IDs and writable fields for subsequent saves."""
        activity = activity or self.activity
        return list(activity.state_bindings.values("id", "instruction_id", "key", "enabled", "variable_values"))

    def candidate(self, topic="hometown"):
        """Represent adaptation that preserves an unaffected ID and removes an inapplicable goal."""
        return {**deepcopy(self.base), "goals": [{"id": "detail", "description": f"Shares a detail about {topic}", "actor": "user", "required": True}]}

    def save_custom(self, activity=None):
        """Apply a manual custom specification through the ordinary activity save path."""
        activity = activity or self.activity
        bindings = self.binding_data(activity)
        bindings[0]["custom_spec"] = self.candidate(bindings[0]["variable_values"]["topic"])
        return save_activity({"bindings": bindings}, activity_id=activity.pk, expected_revision=activity.revision)

    def queue(self, activity=None):
        """Queue adaptation and obtain the real revision-bound lease."""
        activity = activity or self.activity
        updated = request_binding_compilation(activity.pk, activity.state_bindings.first().pk, activity.revision)
        claim = claim_binding_compilation()
        self.assertIsNotNone(claim)
        return updated, claim

    def test_job_snapshots_both_template_and_resolved_inputs(self):
        activity, claim = self.queue()
        context = claim[2]["context"]
        self.assertIn("{{topic}}", context["template_instructions"])
        self.assertIn("{{topic}}", context["template_spec"]["goals"][1]["description"])
        self.assertIn("hometown", context["resolved_instructions"])
        self.assertEqual(context["resolved_spec"]["goals"][1]["id"], "detail")
        self.assertEqual(activity.revision, self.activity.revision + 1)
        with self.assertRaisesRegex(ValueError, "generation"):
            preview_activity(activity, activity.revision)

    def test_adapted_goals_apply_only_to_this_activity_and_load_in_the_runtime(self):
        other = self.make_activity("day2", "travel", "no")
        original = deepcopy(self.source.published_definition)
        activity, claim = self.queue()
        agent = SimpleNamespace(adapt=AsyncMock(return_value=StateDefinition.model_validate(self.candidate())), compile=AsyncMock())
        async_to_sync(process_compilation)(claim, agent)
        agent.adapt.assert_awaited_once()
        agent.compile.assert_not_awaited()
        preview = preview_activity(activity, activity.revision)
        self.assertEqual([goal["id"] for goal in preview["states"][0]["spec"]["goals"]], ["detail"])
        self.assertTrue(preview["states"][0]["customized"])
        published = publish_activity(activity.pk, activity.revision, preview["source_revisions"], self.user)
        self.assertEqual(len(async_to_sync(load_definition)(published.name)[0]["spec"].goals), 1)
        self.assertEqual(len(preview_activity(other, other.revision)["states"][0]["spec"]["goals"]), 2)
        self.source.refresh_from_db()
        self.assertEqual(self.source.published_definition, original)

    def test_values_outdate_custom_goals_and_reset_restores_shared_goals(self):
        activity = self.save_custom()
        bindings = self.binding_data(activity)
        bindings[0]["variable_values"]["topic"] = "music"
        activity = save_activity({"bindings": bindings}, activity_id=activity.pk, expected_revision=activity.revision)
        data = self.client.get(f"/api/activities/{activity.pk}/").data
        self.assertFalse(data["bindings"][0]["spec_current"])
        with self.assertRaisesRegex(ValueError, "changed"):
            preview_activity(activity, activity.revision)
        bindings = self.binding_data(activity)
        bindings[0]["custom_spec"] = None
        activity = save_activity({"bindings": bindings}, activity_id=activity.pk, expected_revision=activity.revision)
        self.assertEqual(len(preview_activity(activity, activity.revision)["states"][0]["spec"]["goals"]), 2)

    def test_late_generation_cannot_overwrite_changed_values(self):
        activity, claim = self.queue()
        bindings = self.binding_data(activity)
        bindings[0]["variable_values"]["topic"] = "music"
        save_activity({"bindings": bindings}, activity_id=activity.pk, expected_revision=activity.revision)
        self.assertFalse(finish_binding_compilation(*claim[:2], spec=self.candidate()))
        self.assertEqual(activity.state_bindings.first().draft_spec, {})

    def test_manual_goal_edit_supersedes_a_running_job(self):
        activity, claim = self.queue()
        activity = self.save_custom(activity)
        self.assertFalse(finish_binding_compilation(*claim[:2], spec=self.base))
        self.assertEqual(activity.state_bindings.first().draft_spec, self.candidate())

    def test_new_source_publication_rejects_an_inflight_result(self):
        activity, claim = self.queue()
        source = update_instruction(self.source.pk, {"description": "A revised greeting", "draft_spec": self.base}, self.source.revision)
        publish_instruction(source.pk, source.revision, self.user)
        self.assertFalse(finish_binding_compilation(*claim[:2], spec=self.candidate()))
        self.assertEqual(activity.state_bindings.first().compilation_status, "superseded")

    def test_published_source_changes_outdate_existing_custom_goals(self):
        activity = self.save_custom()
        source = update_instruction(self.source.pk, {"description": "A revised greeting", "draft_spec": self.base}, self.source.revision)
        publish_instruction(source.pk, source.revision, self.user)
        self.assertFalse(self.client.get(f"/api/activities/{activity.pk}/").data["bindings"][0]["spec_current"])
        with self.assertRaises(ValueError):
            preview_activity(activity, activity.revision)

    def test_reordering_and_renaming_preserve_placement_ids_and_running_work(self):
        bindings = self.binding_data()
        bindings.append({**bindings[0], "id": None, "key": "second", "variable_values": {"first_meeting": "no", "topic": "music"}})
        activity = save_activity({"bindings": bindings}, activity_id=self.activity.pk, expected_revision=self.activity.revision)
        activity, claim = self.queue(activity)
        bindings = self.binding_data(activity)
        original_ids = [item["id"] for item in bindings]
        bindings.reverse()
        bindings[0]["key"], bindings[1]["key"] = "start_conversation", "second"
        activity = save_activity({"bindings": bindings}, activity_id=activity.pk, expected_revision=activity.revision)
        self.assertEqual(list(activity.state_bindings.values_list("id", flat=True)), original_ids[::-1])
        self.assertTrue(finish_binding_compilation(*claim[:2], spec=self.candidate()))
        self.assertEqual(activity.state_bindings.get(pk=original_ids[0]).draft_spec, self.candidate())

    def test_expired_lease_is_recovered_and_old_worker_is_rejected(self):
        _, claim = self.queue()
        InstructionCompilationJob.objects.filter(pk=claim[0]).update(lease_expires_at=timezone.now() - timedelta(seconds=1))
        replacement = claim_binding_compilation()
        self.assertIsNotNone(replacement)
        self.assertNotEqual(claim[1], replacement[1])
        self.assertFalse(finish_binding_compilation(*claim[:2], spec=self.candidate()))
        self.assertTrue(finish_binding_compilation(*replacement[:2], spec=self.candidate()))

    def test_failures_retry_then_stop_without_erasing_previous_goals(self):
        activity = self.save_custom()
        activity, claim = self.queue(activity)
        for attempt in range(2):
            self.assertFalse(finish_binding_compilation(*claim[:2], error="Mock model failure"))
            if attempt == 0:
                claim = claim_binding_compilation()
                self.assertIsNotNone(claim)
        self.assertIsNone(claim_binding_compilation())
        binding = activity.state_bindings.first()
        self.assertEqual(binding.compilation_status, "failed")
        self.assertEqual(binding.draft_spec, self.candidate())

    def test_copy_preserves_custom_goals_and_detects_changed_values(self):
        activity = self.save_custom()
        original = activity.state_bindings.first()
        values = deepcopy(original.variable_values)
        copied = save_activity({"name": "copy", "bindings": [{"instruction_id": self.source.pk, "key": "greeting",
            "variable_values": values, "copy_from": original.pk}]})
        self.assertTrue(preview_activity(copied, copied.revision)["states"][0]["customized"])
        values["topic"] = "music"
        changed = save_activity({"name": "changed_copy", "bindings": [{"instruction_id": self.source.pk, "key": "greeting",
            "variable_values": values, "copy_from": original.pk}]})
        with self.assertRaises(ValueError):
            preview_activity(changed, changed.revision)

    def test_foreign_placement_ids_are_rejected_and_rolled_back(self):
        other = self.make_activity("other", "music")
        bindings = self.binding_data(other)
        response = self.client.put(f"/api/activities/{self.activity.pk}/", {"expected_revision": self.activity.revision, "bindings": bindings}, format="json")
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(self.activity.state_bindings.first().key, "start_conversation")
        response = self.client.post(f"/api/activities/{self.activity.pk}/states/{bindings[0]['id']}/compile/", {"expected_revision": self.activity.revision}, format="json")
        self.assertEqual(response.status_code, 400, response.data)

    def test_deletion_cascades_customizations_and_jobs_and_late_workers_cannot_restore_them(self):
        activity = self.save_custom()
        activity, claim = self.queue(activity)
        binding_id = activity.state_bindings.first().pk
        response = self.client.delete(f"/api/activities/{activity.pk}/", {"expected_revision": activity.revision}, format="json")
        self.assertEqual(response.status_code, 204, response.data)
        self.assertFalse(Activity.objects.filter(pk=activity.pk).exists())
        self.assertFalse(ActivityStateBinding.objects.filter(pk=binding_id).exists())
        self.assertFalse(InstructionCompilationJob.objects.filter(pk=claim[0]).exists())
        self.assertTrue(RAGInstructions.objects.filter(pk=self.source.pk).exists())
        self.assertFalse(finish_binding_compilation(*claim[:2], spec=self.candidate()))

    def test_old_preview_and_stale_delete_are_rejected_after_queuing_adaptation(self):
        preview = preview_activity(self.activity, self.activity.revision)
        activity, _ = self.queue()
        with self.assertRaises(DefinitionConflict):
            publish_activity(activity.pk, self.activity.revision, preview["source_revisions"], self.user)
        with self.assertRaises(DefinitionConflict):
            delete_activity(activity.pk, self.activity.revision)
        self.assertTrue(Activity.objects.filter(pk=activity.pk).exists())

    def test_two_activities_can_queue_the_same_shared_state_revision_independently(self):
        other = self.make_activity("day2", "travel", "no")
        first = request_binding_compilation(self.activity.pk, self.activity.state_bindings.first().pk, self.activity.revision)
        second = request_binding_compilation(other.pk, other.state_bindings.first().pk, other.revision)
        claims = [claim_binding_compilation(), claim_binding_compilation()]
        self.assertTrue(all(claims))
        self.assertNotEqual(claims[0][0], claims[1][0])
        for claim in claims:
            topic = claim[2]["context"]["variable_values"]["topic"]
            self.assertTrue(finish_binding_compilation(*claim[:2], spec=self.candidate(topic)))
        self.assertIn("hometown", preview_activity(first, first.revision)["states"][0]["spec"]["goals"][0]["description"])
        self.assertIn("travel", preview_activity(second, second.revision)["states"][0]["spec"]["goals"][0]["description"])

    def test_deleting_an_old_owned_activity_cleans_up_its_own_bindings_and_running_shared_job(self):
        RAGInstructions.objects.filter(pk=self.source.pk).update(activity=self.activity)
        source = request_compilation(self.source.pk, self.source.revision)
        claim = claim_compilation() or claim_compilation()
        self.assertIsNotNone(claim)
        self.assertEqual(claim[2]["name"], source.name)
        delete_activity(self.activity.pk, self.activity.revision)
        self.assertFalse(RAGInstructions.objects.filter(pk=self.source.pk).exists())
        self.assertFalse(finish_compilation(*claim[:2], spec=self.base))

    def test_other_activity_references_protect_owned_instructions_and_roll_back_deletion(self):
        other = self.make_activity("day2", "travel")
        RAGInstructions.objects.filter(pk=self.source.pk).update(activity=self.activity)
        own_binding = self.activity.state_bindings.first().pk
        response = self.client.delete(f"/api/activities/{self.activity.pk}/", {"expected_revision": self.activity.revision}, format="json")
        self.assertEqual(response.status_code, 400, response.data)
        self.assertTrue(ActivityStateBinding.objects.filter(pk=own_binding).exists())
        self.assertTrue(other.state_bindings.exists())
        self.assertTrue(RAGInstructions.objects.filter(pk=self.source.pk).exists())

    def test_staff_api_queues_custom_goals_and_enforces_authentication(self):
        binding = self.activity.state_bindings.first()
        path = f"/api/activities/{self.activity.pk}/states/{binding.pk}/compile/"
        response = self.client.post(path, {"expected_revision": self.activity.revision}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["bindings"][0]["compilation_status"], "queued")
        self.assertEqual(self.client.post(path, {"expected_revision": self.activity.revision}, format="json").status_code, 409)
        self.user.is_staff = False
        self.user.save(update_fields=["is_staff"])
        self.assertEqual(self.client.post(path, {"expected_revision": response.data["revision"]}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(f"/api/activities/{self.activity.pk}/", {"expected_revision": response.data["revision"]}, format="json").status_code, 403)
        self.client.force_authenticate(None)
        self.assertIn(self.client.post(path, {"expected_revision": 1}, format="json").status_code, (401, 403))


class ActivityAdaptationAgentTests(unittest.IsolatedAsyncioTestCase):
    async def test_adaptation_receives_original_and_resolved_instructions_and_keeps_structured_high_reasoning(self):
        spec = StateDefinition(goals=[{"id": "detail", "description": "Shares a detail about travel", "actor": "user"}])
        generate = AsyncMock(return_value=spec)
        agent = ActivityCompilerAgent(SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=generate))), "test-model")
        context = {"template_instructions": "Discuss {{topic}}.", "template_spec": spec.model_dump(),
                   "resolved_instructions": "Discuss travel.", "resolved_spec": spec.model_dump(), "variable_values": {"topic": "travel"}}
        result = await agent.adapt({"context": context})
        self.assertEqual(result.goals[0].id, "detail")
        request = generate.call_args.kwargs
        self.assertEqual(request["reasoning_effort"], "high")
        self.assertEqual(request["response_model"], StateDefinition)
        self.assertEqual(request["messages"][0]["content"], ACTIVITY_STATE_PROMPT)
        self.assertEqual(json.loads(request["messages"][1]["content"])["source"], context)
