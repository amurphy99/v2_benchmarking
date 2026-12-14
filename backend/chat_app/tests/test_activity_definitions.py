"""Database authoring/lease/publication regressions; hosted inference is not used."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from chat_app.services.activity_services.schema import StateDefinition
from chat_app.models import Activity, InstructionCompilationJob, RAGInstructions
from chat_app.services.activity_services.activity_definitions import (DefinitionConflict, claim_compilation, create_instruction,
    finish_compilation, preview_instruction, publish_instruction, request_compilation, update_instruction)


@override_settings(ACTIVITY_COMPILER_MAX_ATTEMPTS=2, ACTIVITY_COMPILER_MODEL="test-model",
                   ACTIVITY_COMPILER_LEASE_SEC=600, ACTIVITY_COMPILER_RETRY_SEC=0)
class ActivityDefinitionTests(TransactionTestCase):
    # Async database helpers close old connections, so their reads need committed
    # fixtures rather than TestCase's outer, uncommitted atomic transaction.
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="state_editor", is_staff=True)
        Activity.objects.create(name="memory_activity")
        self.instruction = create_instruction({"name": "start_conversation", "description": "Greeting", "instructions": "Greet the participant.", "instruction_order": 1})
        self.spec = StateDefinition(goals=[{"id": "greet", "description": "Greets the participant", "actor": "assistant"}]).model_dump()

    def compile(self):
        """Commit a deterministic compiler candidate through the real leased write path."""
        claim = claim_compilation()
        self.assertIsNotNone(claim)
        self.assertTrue(finish_compilation(*claim[:2], spec=self.spec))
        self.instruction.refresh_from_db()
        return claim

    def test_creation_queues_work_without_publishing(self):
        self.assertEqual(self.instruction.compilation_status, "queued")
        self.assertEqual(self.instruction.published_revision, 0)
        self.assertEqual(InstructionCompilationJob.objects.count(), 1)

    def test_compilation_requires_explicit_publication(self):
        self.compile()
        self.assertEqual(self.instruction.published_revision, 0)
        published = publish_instruction(self.instruction.pk, self.instruction.revision, self.user)
        self.assertEqual(published.published_definition["spec"], self.spec)
        self.assertEqual(published.published_by_id, self.user.pk)

    def test_source_edit_retains_publication_and_queues_new_revision(self):
        self.compile()
        original = publish_instruction(self.instruction.pk, 1, self.user).published_definition
        edited = update_instruction(self.instruction.pk, {"instructions": "A warmer greeting."}, 1)
        self.assertEqual(edited.published_definition, original)
        self.assertEqual(edited.spec_revision, 0)
        self.assertEqual(edited.compilation_status, "queued")
        with self.assertRaises(ValueError):
            publish_instruction(edited.pk, edited.revision, self.user)

    def test_stale_editor_cannot_replace_newer_source(self):
        update_instruction(self.instruction.pk, {"description": "Updated"}, 1)
        with self.assertRaises(DefinitionConflict):
            update_instruction(self.instruction.pk, {"instructions": "Stale"}, 1)

    def test_old_compiler_cannot_replace_manual_specification(self):
        claim = claim_compilation()
        manual = update_instruction(self.instruction.pk, {"draft_spec": self.spec}, 1)
        self.assertFalse(finish_compilation(*claim[:2], spec=self.spec))
        manual.refresh_from_db()
        self.assertEqual((manual.revision, manual.spec_revision, manual.compilation_status), (2, 2, "ready"))

    def test_expired_lease_is_reclaimed_and_old_result_rejected(self):
        claim = claim_compilation()
        InstructionCompilationJob.objects.filter(pk=claim[0]).update(lease_expires_at=timezone.now() - timedelta(seconds=1))
        replacement = claim_compilation()
        self.assertNotEqual(claim[1], replacement[1])
        self.assertFalse(finish_compilation(*claim[:2], spec=self.spec))
        self.assertTrue(finish_compilation(*replacement[:2], spec=self.spec))

    def test_failures_retry_then_stop(self):
        for _ in range(2):
            claim = claim_compilation()
            self.assertFalse(finish_compilation(*claim[:2], error="Temporary model failure"))
        self.instruction.refresh_from_db()
        self.assertEqual(self.instruction.compilation_status, "failed")
        self.assertIsNone(claim_compilation())

    def test_manual_values_and_specifications_are_previewed_before_publication(self):
        self.spec["goals"][0]["description"] = "Greets {{name}}"
        self.spec["variables"] = [{"name": "name", "label": "Name", "type": "text", "required": True, "default": None}]
        draft = update_instruction(self.instruction.pk, {"instructions": "Greet {{name}}", "draft_spec": self.spec}, 1)
        with self.assertRaises(ValueError):
            preview_instruction(draft, draft.revision)
        draft = update_instruction(draft.pk, {"variable_values": {"name": "Pat"}}, draft.revision)
        self.assertEqual(preview_instruction(draft, draft.revision)["instructions"], "Greet Pat")

    def test_regeneration_preserves_publication(self):
        self.compile()
        published = publish_instruction(self.instruction.pk, 1, self.user)
        regenerated = request_compilation(published.pk, 1)
        self.assertEqual(regenerated.published_revision, 1)
        self.assertEqual(regenerated.revision, 2)

    def test_invalid_specification_rolls_back_the_edit(self):
        with self.assertRaises(ValueError):
            update_instruction(self.instruction.pk, {"draft_spec": {"goals": []}}, 1)
        self.instruction.refresh_from_db()
        self.assertEqual(self.instruction.revision, 1)

    def test_staff_endpoints_require_authentication_and_staff_role(self):
        client = APIClient()
        self.assertIn(client.get("/api/rags/").status_code, (401, 403))
        self.user.is_staff = False
        self.user.save(update_fields=["is_staff"])
        client.force_authenticate(self.user)
        for path in ("/api/rags/", "/api/rags/authoring-schema/"):
            self.assertEqual(client.get(path).status_code, 403)
        self.assertEqual(client.post(f"/api/rags/{self.instruction.pk}/publish/", {"expected_revision": 1}, format="json").status_code, 403)

    def test_legacy_and_current_update_routes_share_revision_checks(self):
        client = APIClient()
        client.force_authenticate(self.user)
        response = client.patch(f"/api/rag/{self.instruction.pk}/", {"description": "Updated", "expected_revision": 1}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        response = client.patch(f"/api/rags/{self.instruction.pk}/", {"description": "Stale", "expected_revision": 1}, format="json")
        self.assertEqual(response.status_code, 409, response.data)

    def test_publication_endpoint_requires_a_current_specification(self):
        client = APIClient()
        client.force_authenticate(self.user)
        path = f"/api/rags/{self.instruction.pk}/publish/"
        self.assertEqual(client.post(path, {}, format="json").status_code, 400)
        self.assertEqual(client.post(path, {"expected_revision": 1}, format="json").status_code, 400)
        self.compile()
        response = client.post(path, {"expected_revision": 1}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["published_revision"], 1)

    def test_loader_uses_publication_after_source_changes(self):
        from asgiref.sync import async_to_sync
        from chat_app.websocket.harnesses.activity.repository import load_definition

        # Cover the existing activity-owned loading path alongside the new library workflow.
        RAGInstructions.objects.filter(pk=self.instruction.pk).update(activity=Activity.objects.get(name="memory_activity"))
        self.compile()
        publish_instruction(self.instruction.pk, 1, self.user)
        update_instruction(self.instruction.pk, {"instructions": "Unreviewed new instructions"}, 1)
        rows = async_to_sync(load_definition)("memory_activity")
        self.assertEqual(rows[0]["instructions"], "Greet the participant.")
        self.assertEqual(rows[0]["spec"].goals[0].id, "greet")
        self.assertEqual(rows[0]["revision"], 1)

    def test_publication_cannot_move_the_entry_state_behind_another_state(self):
        memory = Activity.objects.get(name="memory_activity")
        RAGInstructions.objects.filter(pk=self.instruction.pk).update(activity=memory)
        self.compile()
        publish_instruction(self.instruction.pk, 1, self.user)
        another = create_instruction({"name": "main_topic", "description": "Topic", "instructions": "Discuss a topic.", "instruction_order": 2})
        RAGInstructions.objects.filter(pk=another.pk).update(activity=memory)
        another = update_instruction(another.pk, {"draft_spec": self.spec}, another.revision)
        publish_instruction(another.pk, another.revision, self.user)
        entry = update_instruction(self.instruction.pk, {"instruction_order": 3}, 1)
        with self.assertRaises(ValueError):
            publish_instruction(entry.pk, entry.revision, self.user)
