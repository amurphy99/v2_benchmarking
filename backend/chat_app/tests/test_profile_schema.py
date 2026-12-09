"""Profile provenance, counting, validation, and read-only API authorization."""
from datetime import date, datetime, timezone as datetime_timezone

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from chat_app.models import Access, Account, Activity, ChatMessage, ChatSession, Profile, ProfileEntry, ProfileEvidence, ProfilingJob


class ProfileSchemaTests(TestCase):
    def setUp(self) -> None:
        User = get_user_model()
        self.owner = User.objects.create_user(username="profile_owner")
        self.other = User.objects.create_user(username="profile_other")
        self.caregiver = User.objects.create_user(username="profile_caregiver")
        self.staff = User.objects.create_user(username="profile_staff", is_staff=True)
        self.profile = Profile.objects.create(account=Account.objects.create(user=self.owner), timezone_name="America/Chicago")
        self.other_profile = Profile.objects.create(account=Account.objects.create(user=self.other))
        Access.objects.create(account=Account.objects.create(user=self.caregiver), profile=self.profile)
        self.session = ChatSession.objects.create(profile=self.profile, chat_type="activity", is_active=False)
        self.other_session = ChatSession.objects.create(profile=self.other_profile, chat_type="activity", is_active=False)
        self.observed_at = datetime(2026, 12, 8, 18, 0, tzinfo=datetime_timezone.utc)
        self.message = ChatMessage.objects.create(session=self.session, role="user", content="I have a wedding to attend in a week.")
        self.job = ProfilingJob.objects.create(
            session=self.session, transcript_hash="a" * 64, pipeline_version="profile-v1",
            schema_version="1", prompt_version="1", model_name="test-model", timezone_name="America/Chicago",
        )
        self.entry = ProfileEntry.objects.create(
            profile=self.profile, summary="Plans to attend a wedding on December 15, 2026.",
            tags=["people", "routine_plans"], kind="event", event_date_start=date(2026, 12, 15),
            event_timezone="America/Chicago", date_precision="day", event_status="planned",
        )
        self.api = APIClient()

    # Build an observation using the complete original message unless a test changes it.
    def evidence(self, **changes) -> ProfileEvidence:
        values = dict(
            entry=self.entry, message=self.message, source_job=self.job, quote=self.message.content,
            quote_start=0, quote_end=len(self.message.content), tags=["people", "routine_plans"],
            speaker="participant", observed_at=self.observed_at, timezone_name="America/Chicago",
            temporal_expression="in a week", temporal_reference_at=self.observed_at,
        )
        values.update(changes)
        return ProfileEvidence(**values)

    def test_date_only_event_and_original_evidence_remain_separate(self) -> None:
        evidence = self.evidence()
        self.entry.full_clean()
        evidence.full_clean()
        evidence.save()
        self.entry.refresh_from_db()
        self.assertEqual(self.entry.event_date_start, date(2026, 12, 15))
        self.assertIsNone(self.entry.event_start_at)
        self.assertEqual(self.entry.event_status, "planned")
        self.assertEqual(evidence.quote, self.message.content)

    def test_multiple_spans_and_retired_observations_do_not_inflate_mentions(self) -> None:
        self.evidence().save()
        self.evidence(quote="wedding", quote_start=9, quote_end=16).save()
        other_message = ChatMessage.objects.create(session=self.session, role="user", content="Looking forward to it.")
        self.evidence(message=other_message, quote=other_message.content, quote_end=len(other_message.content), is_active=False).save()
        stats = ProfileEntry.objects.with_mention_stats().get(id=self.entry.id)
        self.assertEqual(stats.mention_count, 1)
        self.assertEqual(stats.session_count, 1)
        self.assertEqual(stats.last_mentioned_at, self.observed_at)

    def test_unknown_or_care_partner_speech_is_not_counted_as_participant_mentions(self) -> None:
        evidence = self.evidence(speaker="care_partner")
        evidence.save()
        self.assertEqual(ProfileEntry.objects.with_mention_stats().get(id=self.entry.id).mention_count, 0)

    def test_duplicate_evidence_is_rejected_by_database(self) -> None:
        self.evidence().save()
        with self.assertRaises(IntegrityError), transaction.atomic(): self.evidence().save()

    def test_duplicate_job_is_rejected_but_new_pipeline_version_is_allowed(self) -> None:
        values = dict(session=self.session, transcript_hash="a" * 64, pipeline_version="profile-v1", schema_version="1", prompt_version="1", model_name="test", timezone_name="UTC")
        with self.assertRaises(IntegrityError), transaction.atomic(): ProfilingJob.objects.create(**values)
        values["pipeline_version"] = "profile-v2"
        ProfilingJob.objects.create(**values)

    def test_evidence_rejects_other_participant_or_wrong_session_job(self) -> None:
        self.entry.profile = self.other_profile
        with self.assertRaises(ValidationError): self.evidence().full_clean()
        self.entry.profile = self.profile
        self.job.session = self.other_session
        with self.assertRaises(ValidationError): self.evidence().full_clean()

    def test_evidence_rejects_assistant_claims_and_inexact_quotes(self) -> None:
        assistant = ChatMessage.objects.create(session=self.session, role="assistant", content=self.message.content)
        with self.assertRaises(ValidationError): self.evidence(message=assistant).full_clean()
        with self.assertRaises(ValidationError): self.evidence(quote="Attended a wedding.").full_clean()
        with self.assertRaises(ValidationError): self.evidence(quote_end=999).full_clean()

    def test_context_must_belong_to_same_session(self) -> None:
        context = ChatMessage.objects.create(session=self.other_session, role="assistant", content="A question.")
        with self.assertRaises(ValidationError): self.evidence(context_message_ids=[context.id]).full_clean()

    def test_invalid_tags_are_rejected_by_model_and_database(self) -> None:
        for tags in ([], ["people", "people"], ["made_up_tag"]):
            self.entry.tags = tags
            with self.assertRaises(ValidationError): self.entry.full_clean()
        for tags in ([], ["made_up_tag"]):
            with self.assertRaises(IntegrityError), transaction.atomic():
                ProfileEntry.objects.filter(id=self.entry.id).update(tags=tags)

    def test_replacement_cannot_cross_participants_or_reference_itself(self) -> None:
        replacement = ProfileEntry.objects.create(profile=self.other_profile, summary="Another fact.", tags=["work"], kind="fact")
        self.entry.superseded_by = replacement
        with self.assertRaises(ValidationError): self.entry.full_clean()
        with self.assertRaises(IntegrityError), transaction.atomic():
            ProfileEntry.objects.filter(id=self.entry.id).update(superseded_by=self.entry)

    def test_timezone_and_event_bounds_are_validated(self) -> None:
        self.profile.timezone_name = "not-a-timezone"
        with self.assertRaises(ValidationError): self.profile.full_clean()
        self.entry.event_date_end = date(2026, 12, 14)
        with self.assertRaises(ValidationError): self.entry.full_clean()
        with self.assertRaises(ValidationError): self.evidence(observed_at=datetime(2026, 12, 8)).full_clean()

    def test_mixed_naive_and_aware_event_times_report_a_validation_error(self) -> None:
        self.entry.event_start_at = self.observed_at
        self.entry.event_end_at = datetime(2026, 12, 8, 19, 0)
        with self.assertRaises(ValidationError): self.entry.full_clean()

    def test_owner_caregiver_and_staff_can_inspect_evidence(self) -> None:
        self.evidence().save()
        endpoint = reverse("profile_entry-detail", kwargs={"pk": self.entry.id})
        for user in (self.owner, self.caregiver, self.staff):
            self.api.force_authenticate(user=user)
            response = self.api.get(endpoint)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.data["mention_count"], 1)
            self.assertEqual(response.data["evidence"][0]["quote"], self.message.content)
        self.api.force_authenticate(user=self.other)
        self.assertEqual(self.api.get(endpoint).status_code, 404)

    def test_list_filters_never_override_participant_access(self) -> None:
        endpoint = reverse("profile_entry-list")
        self.api.force_authenticate(user=self.other)
        self.assertEqual(self.api.get(endpoint, {"profile_id": self.profile.id}).data, [])
        self.api.force_authenticate(user=self.owner)
        self.assertEqual(len(self.api.get(endpoint, {"tag": "routine_plans"}).data), 1)
        self.assertEqual(self.api.get(endpoint, {"tag": "work"}).data, [])
        self.assertEqual(self.api.get(endpoint, {"tag": "made_up_tag"}).status_code, 400)
        self.assertEqual(self.api.get(endpoint, {"profile_id": "invalid"}).status_code, 400)

    def test_generated_memories_are_read_only_and_require_authentication(self) -> None:
        endpoint = reverse("profile_entry-detail", kwargs={"pk": self.entry.id})
        self.assertIn(self.api.get(endpoint).status_code, (401, 403))
        self.api.force_authenticate(user=self.staff)
        self.assertEqual(self.api.patch(endpoint, {"summary": "Changed"}, format="json").status_code, 405)
        self.assertEqual(self.api.delete(endpoint).status_code, 405)

    def test_job_status_is_staff_only_and_hides_checkpoint(self) -> None:
        endpoint = reverse("profiling_job-list")
        self.api.force_authenticate(user=self.owner)
        self.assertEqual(self.api.get(endpoint).status_code, 403)
        self.api.force_authenticate(user=self.staff)
        response = self.api.get(endpoint, {"session_id": self.session.id})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data[0]["profile"], self.profile.id)
        self.assertNotIn("reviewed_result", response.data[0])

    def test_profile_timezone_is_editable_but_memory_revision_is_read_only(self) -> None:
        self.api.force_authenticate(user=self.owner)
        endpoint = reverse("profile")
        response = self.api.patch(endpoint, {"timezone_name": "Europe/London", "memory_revision": 99}, format="json")
        self.assertEqual(response.status_code, 200)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.timezone_name, "Europe/London")
        self.assertEqual(self.profile.memory_revision, 0)
        self.assertEqual(self.api.patch(endpoint, {"timezone_name": "invalid"}, format="json").status_code, 400)

    # This test permits only the main DB: instruction CRUD must no longer touch legacy vectors.
    def test_instruction_edits_work_without_the_vector_database(self) -> None:
        Activity.objects.create(name="memory_activity")
        self.api.force_authenticate(user=self.staff)
        response = self.api.post(reverse("rag_instructions-list"), {
            "name": "profile_schema_test", "instructions": "Ask about a favorite memory.", "description": "Test state",
        }, format="json")
        self.assertEqual(response.status_code, 201)
        endpoint = reverse("rag_instructions-detail", kwargs={"pk": response.data["id"]})
        self.assertEqual(self.api.patch(endpoint, {"instructions": "Ask one open question."}, format="json").status_code, 200)
        self.assertEqual(self.api.delete(endpoint).status_code, 204)
