"""Activity closure, automatic processing, grounded profiling, and vector retry recovery."""
import asyncio
import json
import math
from datetime import date, datetime, timedelta, timezone as datetime_timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from zoneinfo import ZoneInfo

import httpx
import instructor
from asgiref.sync import async_to_sync
from channels.db import database_sync_to_async
from django.contrib.auth import get_user_model
from django.core.management import call_command, CommandError
from django.db import transaction
from django.test import SimpleTestCase, TransactionTestCase
from django.utils import timezone
from openai import AsyncOpenAI

from chat_app.management.commands.process_profiling_jobs import retry_job
from chat_app.models import Account, ChatMessage, ChatSession, Profile, ProfileEntry, ProfileEvidence, ProfilingJob
from chat_app.services.activity_services.profile_schema import ProfileTag, PROFILE_TAG_CHOICES, PROFILE_TAGS, PROFILE_TAG_GUIDE, validate_profile_tags
from chat_app.services.db_services import ChatService
from chat_app.services.activity_services import activity_chat_settings, profiling_runner
from chat_app.services.activity_services.profiling import agent_payload, claim_job, enqueue_session_profiling, process_job, prune_profile_embeddings
from chat_app.websocket.agents.profiling import EntryProposal, ProfileExtraction, ProfileReconciliation, ProfilingAgent, ProfilingOutputLimit, SYSTEM_PROMPT
from rag_vectorstore.models import ProfileEntryEmbedding
from rag_vectorstore.services.profile_embeddings import ProfileEmbeddingProvider


class ProfilingIntegrationTests(TransactionTestCase):
    databases = {"default", "vector"}

    def setUp(self):
        configuration = patch.multiple(activity_chat_settings, PROFILING_ENABLED=True,
                                       PROFILING_DEFAULT_TIMEZONE="America/Indiana/Indianapolis", PROFILING_RETRY_SEC=0)
        configuration.start()
        self.addCleanup(configuration.stop)
        self.user = get_user_model().objects.create_user(username="profiling_participant")
        self.profile = Profile.objects.create(account=Account.objects.create(user=self.user))
        self.session = ChatSession.objects.create(profile=self.profile, chat_type="activity", source="webapp")
        # UTC has reached December 9; Indiana is still on December 8.
        self.spoken_at = datetime(2026, 12, 9, 1, 0, tzinfo=datetime_timezone.utc)
        self.message = ChatMessage.objects.create(session=self.session, role="user", content="I have a wedding to attend in a week.", start_ts=self.spoken_at)

    def proposal(self, message=None, **changes):
        message = message or self.message
        values = dict(summary="Plans to attend a wedding on December 15, 2026.", tags=["people", "routine_plans"], kind="event",
            event_date_start=date(2026, 12, 15), event_timezone="America/Indiana/Indianapolis", date_precision="day", event_status="planned",
            evidence=[dict(message_id=message.id, quote=message.content, speaker="participant", tone="positive", life_period="recent",
                           temporal_expression="in a week", temporal_resolution="Seven calendar days after the source's local December 8 date.")])
        values.update(changes)
        return EntryProposal.model_validate(values)

    def agent(self, proposal=None):
        proposal = proposal or self.proposal()
        def extract(payload):
            ids = [message["id"] for message in payload["messages"]]
            return ProfileExtraction(covered_message_ids=ids, entries=[proposal] if proposal.evidence[0].message_id in ids else [])
        return SimpleNamespace(extract=AsyncMock(side_effect=extract), review=AsyncMock(side_effect=lambda payload, draft: draft),
                               reconcile=AsyncMock(return_value=ProfileReconciliation(decisions=[])))

    def embeddings(self):
        return SimpleNamespace(embed=AsyncMock(side_effect=lambda texts: [[1 / math.sqrt(768)] * 768 for _ in texts]))

    def queue(self):
        ChatService.deactivate_session(self.session.id)
        return ProfilingJob.objects.get(session=self.session)

    def run_job(self, job, agent=None, embeddings=None):
        claim = claim_job(job.id)
        self.assertIsNotNone(claim)
        return async_to_sync(process_job)(*claim, agent or self.agent(), embeddings or self.embeddings())

    def test_deactivate_atomically_queues_once_without_llm_calls(self):
        job = self.queue()
        ChatService.deactivate_session(self.session.id)
        self.assertEqual(ProfilingJob.objects.filter(session=self.session).count(), 1)
        self.assertEqual(job.timezone_name, "America/Indiana/Indianapolis")
        self.assertTrue(job.timezone_assumed)
        with self.assertRaises(RuntimeError):
            with transaction.atomic():
                another = ChatSession.objects.create(profile=self.profile, chat_type="activity", is_active=False)
                ChatMessage.objects.create(session=another, role="user", content="I like music.")
                enqueue_session_profiling(another)
                raise RuntimeError("rollback")
        self.assertEqual(ProfilingJob.objects.count(), 1)

    def test_new_session_freezes_participant_timezone_or_indiana_default(self):
        ChatService.deactivate_session(self.session.id)
        self.profile.timezone_name = "Europe/London"
        self.profile.save()
        session = ChatService.get_or_create_active_session(self.user, source="webapp", chat_type="activity", condition="", variant="")
        self.assertEqual(session.timezone_name, "Europe/London")
        self.assertFalse(session.timezone_assumed)

    def test_non_activity_demo_empty_and_active_sessions_are_not_queued(self):
        self.assertIsNone(enqueue_session_profiling(self.session))
        ChatService.deactivate_session(self.session.id)
        for changes in ({"chat_type": "unguided"}, {"source": "demo"}, {"source": "transcript"}):
            values = dict(profile=self.profile, chat_type="activity", source="webapp", is_active=False)
            values.update(changes)
            session = ChatSession.objects.create(**values)
            ChatMessage.objects.create(session=session, role="user", content="I like quilting.")
            self.assertIsNone(enqueue_session_profiling(session))
        self.assertIsNone(enqueue_session_profiling(ChatSession.objects.create(profile=self.profile, chat_type="activity", is_active=False)))

    def test_summary_failure_cannot_lose_the_profiling_job(self):
        with patch("chat_app.services.db_services.start_background_profiling") as start, \
             patch("chat_app.services.db_services.post_chat_analysis", new=AsyncMock(side_effect=RuntimeError("summary unavailable"))):
            with self.assertRaises(RuntimeError): async_to_sync(ChatService.close_session)(self.user.id, self.session.id)
        start.assert_called_once()
        self.assertEqual(ProfilingJob.objects.get(session=self.session).status, "queued")

    def test_session_close_automatically_creates_profile_even_when_summary_fails(self):
        """Closing the session must run profiling without a manual worker or summary success."""
        agent, embeddings = self.agent(), self.embeddings()

        async def run():
            """Keep the application loop alive until the automatic task commits this profile."""
            with patch.dict("os.environ", {"USE_LLM": "true"}), \
                 patch.object(profiling_runner, "_profiling_task", None), \
                 patch.object(profiling_runner, "ProfilingAgent", return_value=agent), \
                 patch.object(profiling_runner, "ProfileEmbeddingProvider", return_value=embeddings), \
                 patch("chat_app.services.db_services.post_chat_analysis", new=AsyncMock(side_effect=RuntimeError("summary unavailable"))):
                try:
                    with self.assertRaises(RuntimeError):
                        await ChatService.close_session(self.user.id, self.session.id)

                    async def wait_for_profile():
                        """Observe the durable job instead of assuming a fixed inference delay."""
                        while True:
                            job = await database_sync_to_async(ProfilingJob.objects.get)(session_id=self.session.id)
                            if job.status in {"succeeded", "failed"}: return job
                            await asyncio.sleep(0.01)
                    job = await asyncio.wait_for(wait_for_profile(), timeout=5)
                    self.assertEqual(job.status, "succeeded", job.last_error)
                finally:
                    task = profiling_runner._profiling_task
                    if task is not None:
                        task.cancel()
                        await asyncio.gather(task, return_exceptions=True)

        async_to_sync(run)()
        self.assertEqual(ProfileEntry.objects.count(), 1)
        self.assertEqual(ProfileEntryEmbedding.objects.count(), 1)
        agent.extract.assert_awaited_once()

    def test_reconnect_and_startup_recovery_queue_activity_sessions(self):
        ChatService.close_any_active_session(self.user)
        self.assertEqual(ProfilingJob.objects.count(), 1)
        session = ChatSession.objects.create(profile=self.profile, chat_type="activity")
        ChatMessage.objects.create(session=session, role="user", content="I enjoy gardening.")
        call_command("close_stale_sessions", verbosity=0)
        self.assertEqual(ProfilingJob.objects.count(), 2)

    def test_original_local_timestamp_and_indiana_dst_are_in_the_prompt(self):
        job = self.queue()
        payload = agent_payload(job, [{"id": self.message.id, "role": "user", "text": self.message.content, "observed_at": self.spoken_at.isoformat()}])
        self.assertIn("December 08, 2026", payload["messages"][0]["local_time"]["readable"])
        self.assertTrue(payload["messages"][0]["local_time"]["iso"].endswith("-05:00"))
        summer = datetime(2026, 7, 1, tzinfo=ZoneInfo(job.timezone_name))
        self.assertEqual(summer.utcoffset(), timedelta(hours=-4))

    def test_end_to_end_persists_grounded_raw_entries_and_separate_vectors(self):
        job = self.queue()
        agent = self.agent()
        with self.assertLogs("chat_app.services.activity_services.profiling", level="INFO") as logs:
            self.assertTrue(self.run_job(job, agent))
        job.refresh_from_db()
        entry = ProfileEntry.objects.with_mention_stats().get()
        evidence = ProfileEvidence.objects.get()
        vector = ProfileEntryEmbedding.objects.get()
        self.assertEqual((job.status, job.stage), ("succeeded", "complete"))
        self.assertEqual(entry.event_date_start, date(2026, 12, 15))
        self.assertEqual(entry.event_status, "planned")
        self.assertEqual(entry.mention_count, 1)
        self.assertEqual(evidence.quote, self.message.content)
        self.assertEqual(evidence.temporal_reference_at, self.spoken_at)
        self.assertEqual(vector.entry_id, entry.id)
        self.assertEqual(vector.entry_revision, entry.revision)
        self.assertIn(entry.summary, vector.input_text)
        self.assertIn("event_date_start: 2026-12-15", vector.input_text)
        self.assertIn("event_status: planned", vector.input_text)
        self.assertEqual(job.reviewed_result["new_entry_count"], 1)
        # We report completed calls and committed rows in order, without logging
        # the participant's transcript or the contents of their profile entries.
        messages = [record.getMessage() for record in logs.records]
        stages = ["Calling LLM extraction", "LLM extraction succeeded", "Calling LLM review", "LLM review succeeded",
                  "Starting database insertion", "Database insertion committed", "Completed: 1 new profile entries added"]
        positions = [next(index for index, message in enumerate(messages) if stage in message) for stage in stages]
        self.assertEqual(positions, sorted(positions))
        self.assertNotIn(self.message.content, "\n".join(messages))
        agent.extract.assert_awaited_once()
        agent.review.assert_awaited_once()

    def test_embedding_retry_resumes_committed_checkpoint_without_llm_calls(self):
        job = self.queue()
        bad = SimpleNamespace(embed=AsyncMock(side_effect=TimeoutError("embedding unavailable")))
        self.assertFalse(self.run_job(job, embeddings=bad))
        job.refresh_from_db()
        self.assertEqual((job.status, job.stage), ("retry", "embedding"))
        self.assertEqual(job.reviewed_result["new_entry_count"], 1)
        self.assertEqual(ProfileEntry.objects.count(), 1)
        self.assertEqual(ProfileEntryEmbedding.objects.count(), 0)
        agent = self.agent()
        with self.assertLogs("chat_app.services.activity_services.profiling", level="INFO") as logs:
            self.assertTrue(self.run_job(job, agent))
        agent.extract.assert_not_awaited()
        agent.review.assert_not_awaited()
        self.assertTrue(any("Completed: 1 new profile entries added" in record.getMessage() for record in logs.records))
        self.assertEqual(ProfileEntry.objects.count(), 1)
        self.assertEqual(ProfileEntryEmbedding.objects.count(), 1)

    def test_repeated_claim_in_another_session_attaches_evidence_without_duplicate_entry(self):
        self.assertTrue(self.run_job(self.queue()))
        session = ChatSession.objects.create(profile=self.profile, chat_type="activity", is_active=False)
        message = ChatMessage.objects.create(session=session, role="user", content=self.message.content, start_ts=self.spoken_at)
        job = enqueue_session_profiling(session)
        agent = self.agent(self.proposal(message))
        self.assertTrue(self.run_job(job, agent))
        job.refresh_from_db()
        self.assertEqual(job.reviewed_result["new_entry_count"], 0)
        self.assertEqual(ProfileEntry.objects.count(), 1)
        self.assertEqual(ProfileEntry.objects.with_mention_stats().get().mention_count, 2)
        self.assertEqual(ProfileEntryEmbedding.objects.count(), 1)
        agent.reconcile.assert_not_awaited()

    def test_unsupported_quote_never_commits_a_profile(self):
        proposal = self.proposal()
        proposal.evidence[0].quote = "An invented statement."
        job = self.queue()
        self.assertFalse(self.run_job(job, self.agent(proposal)))
        self.assertEqual(ProfileEntry.objects.count(), 0)
        self.assertEqual(ProfileEvidence.objects.count(), 0)
        job.refresh_from_db()
        self.assertEqual(job.status, "retry")

    def test_wrong_relative_date_is_rejected_against_original_local_calendar(self):
        proposal = self.proposal(event_date_start=date(2026, 12, 16))
        job = self.queue()
        self.assertFalse(self.run_job(job, self.agent(proposal)))
        self.assertEqual(ProfileEntry.objects.count(), 0)

    def test_date_only_event_inherits_the_frozen_timezone_when_agent_omits_it(self):
        proposal = self.proposal(event_timezone="")
        self.assertTrue(self.run_job(self.queue(), self.agent(proposal)))
        self.assertEqual(ProfileEntry.objects.get().event_timezone, "America/Indiana/Indianapolis")

    def test_unknown_speaker_cannot_establish_a_participant_claim(self):
        proposal = self.proposal()
        proposal.evidence[0].speaker = "unknown"
        self.assertTrue(self.run_job(self.queue(), self.agent(proposal)))
        self.assertEqual(ProfileEntry.objects.count(), 0)

    def test_review_can_remove_bad_draft_and_successful_empty_result_is_recorded(self):
        job = self.queue()
        agent = self.agent()
        agent.review.side_effect = lambda payload, draft: ProfileExtraction(covered_message_ids=draft.covered_message_ids, entries=[])
        self.assertTrue(self.run_job(job, agent))
        job.refresh_from_db()
        self.assertEqual(job.status, "succeeded")
        self.assertEqual(ProfileEntry.objects.count(), 0)

    def test_changed_transcript_supersedes_job_and_queues_current_snapshot(self):
        job = self.queue()
        claim = claim_job(job.id)
        ChatMessage.objects.filter(id=self.message.id).update(content="I like music.")
        agent = self.agent()
        self.assertFalse(async_to_sync(process_job)(*claim, agent, self.embeddings()))
        agent.extract.assert_not_awaited()
        job.refresh_from_db()
        self.assertEqual(job.status, "superseded")
        self.assertEqual(ProfilingJob.objects.filter(session=self.session, status="queued").count(), 1)

    def test_expired_lease_rejects_old_worker_and_serializes_same_participant(self):
        job = self.queue()
        old_claim = claim_job(job.id)
        self.assertIsNone(claim_job())
        ProfilingJob.objects.filter(id=job.id).update(lease_expires_at=timezone.now() - timedelta(seconds=1))
        current_claim = claim_job(job.id)
        self.assertNotEqual(old_claim[1], current_claim[1])
        self.assertFalse(async_to_sync(process_job)(*old_claim, self.agent(), self.embeddings()))
        job.refresh_from_db()
        self.assertEqual(job.lease_token, current_claim[1])
        self.assertEqual(job.status, "running")

    def test_reindex_reuses_raw_entries_without_extracting_again(self):
        job = self.queue()
        self.assertTrue(self.run_job(job))
        retry_job(job.id, reindex=True)
        agent = self.agent()
        self.assertTrue(self.run_job(job, agent))
        agent.extract.assert_not_awaited()
        self.assertEqual(ProfileEntryEmbedding.objects.count(), 1)

    def test_explicit_event_correction_preserves_date_and_removes_old_vector(self):
        self.assertTrue(self.run_job(self.queue()))
        original = ProfileEntry.objects.get()
        session = ChatSession.objects.create(profile=self.profile, chat_type="activity", is_active=False)
        message = ChatMessage.objects.create(session=session, role="user", content="Actually, the wedding was cancelled.", start_ts=self.spoken_at + timedelta(days=1))
        proposal = self.proposal(message, summary="The planned wedding was cancelled.", event_date_start=None, event_timezone="", date_precision="unknown", event_status="cancelled")
        proposal.evidence[0].temporal_expression = ""
        agent = self.agent(proposal)
        agent.reconcile.return_value = ProfileReconciliation.model_validate({"decisions": [{"candidate_index": 0, "action": "supersedes", "target_entry_id": original.id}]})
        self.assertTrue(self.run_job(enqueue_session_profiling(session), agent))
        original.refresh_from_db()
        replacement = original.superseded_by
        self.assertEqual(original.status, "superseded")
        self.assertEqual(replacement.event_status, "cancelled")
        self.assertEqual(replacement.event_date_start, date(2026, 12, 15))
        self.assertEqual(list(ProfileEntryEmbedding.objects.values_list("entry_id", flat=True)), [replacement.id])

    def test_older_evidence_cannot_overwrite_a_more_recent_memory(self):
        self.assertTrue(self.run_job(self.queue()))
        original = ProfileEntry.objects.get()
        session = ChatSession.objects.create(profile=self.profile, chat_type="activity", is_active=False)
        message = ChatMessage.objects.create(session=session, role="user", content="Actually, the wedding was cancelled.", start_ts=self.spoken_at - timedelta(days=1))
        proposal = self.proposal(message, summary="The wedding was cancelled.", event_date_start=None, event_timezone="", date_precision="unknown", event_status="cancelled")
        proposal.evidence[0].temporal_expression = ""
        agent = self.agent(proposal)
        agent.reconcile.return_value = ProfileReconciliation.model_validate({"decisions": [{"candidate_index": 0, "action": "supersedes", "target_entry_id": original.id}]})
        with self.assertLogs("chat_app.services.activity_services.profiling", level="INFO") as logs:
            self.assertFalse(self.run_job(enqueue_session_profiling(session), agent))
        self.assertFalse(any("Database insertion committed" in record.getMessage() for record in logs.records))
        self.assertFalse(any("Completed:" in record.getMessage() for record in logs.records))
        original.refresh_from_db()
        self.assertEqual(original.status, "active")
        self.assertEqual(ProfileEntry.objects.count(), 1)

    def test_worker_cleanup_removes_orphaned_vector_rows_after_participant_deletion(self):
        self.assertTrue(self.run_job(self.queue()))
        self.profile.delete()
        self.assertEqual(ProfileEntryEmbedding.objects.count(), 1)
        self.assertEqual(prune_profile_embeddings(), 1)
        self.assertEqual(ProfileEntryEmbedding.objects.count(), 0)

    def test_new_extraction_version_retires_entries_removed_from_the_transcript_profile(self):
        self.assertTrue(self.run_job(self.queue()))
        with patch.object(activity_chat_settings, "PROFILING_MAX_TOKENS", 9000):
            job = enqueue_session_profiling(self.session)
            agent = self.agent()
            agent.review.side_effect = lambda payload, draft: ProfileExtraction(covered_message_ids=draft.covered_message_ids, entries=[])
            self.assertTrue(self.run_job(job, agent))
        self.assertEqual(ProfileEntry.objects.get().status, "superseded")
        self.assertEqual(ProfileEvidence.objects.filter(is_active=True).count(), 0)
        self.assertEqual(ProfileEntryEmbedding.objects.count(), 0)

    def test_truncated_output_splits_messages_and_checkpoints_complete_coverage(self):
        ChatMessage.objects.create(session=self.session, role="assistant", content="That sounds lovely.")
        job = self.queue()
        agent = self.agent()
        ordinary = agent.extract.side_effect
        def extract(payload):
            if len(payload["messages"]) > 1: raise ProfilingOutputLimit("truncated")
            return ordinary(payload)
        agent.extract.side_effect = extract
        self.assertTrue(self.run_job(job, agent))
        job.refresh_from_db()
        covered = {value for batch in job.reviewed_result["batches"] for value in batch["covered_message_ids"]}
        self.assertEqual(covered, set(self.session.messages.values_list("id", flat=True)))
        self.assertEqual(ProfileEntry.objects.count(), 1)

    def test_no_hosted_requests_are_allowed_when_use_llm_is_false(self):
        with patch.dict("os.environ", {"USE_LLM": "false"}):
            with self.assertRaises(CommandError): call_command("process_profiling_jobs", once=True)


class ProfilingClientTests(SimpleTestCase):
    @patch.object(activity_chat_settings, "PROFILING_ENABLED", True)
    def test_automatic_processor_starts_once_per_event_loop(self):
        """Multiple requests/closures share one task that outlives an individual request."""
        async def run():
            gate = asyncio.Event()
            async def process():
                """Keep the processor alive until the test cancels the application-owned task."""
                await gate.wait()
            with patch.dict("os.environ", {"USE_LLM": "true"}), \
                 patch.object(profiling_runner, "_profiling_task", None), \
                 patch.object(profiling_runner, "run_profiling_queue", new=AsyncMock(side_effect=process)) as queue:
                task = profiling_runner.start_background_profiling()
                self.assertIs(task, profiling_runner.start_background_profiling())
                await asyncio.sleep(0)
                queue.assert_awaited_once()
                self.assertFalse(task.done())
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
                replacement = profiling_runner.start_background_profiling()
                self.assertIsNot(replacement, task)
                await asyncio.sleep(0)
                self.assertEqual(queue.await_count, 2)
                replacement.cancel()
                await asyncio.gather(replacement, return_exceptions=True)
        async_to_sync(run)()

    @patch.object(activity_chat_settings, "PROFILING_ENABLED", True)
    def test_dummy_llm_mode_does_not_start_background_requests(self):
        """Local dummy-chat tests must not launch the hosted profiling client."""
        with patch.dict("os.environ", {"USE_LLM": "false"}), \
             patch.object(profiling_runner, "fire_and_log") as background:
            self.assertIsNone(profiling_runner.start_background_profiling())
        background.assert_not_called()

    def test_asgi_wrapper_starts_processing_without_delaying_the_request(self):
        """Serving HTTP traffic automatically wakes durable jobs left by an earlier process."""
        application = AsyncMock()
        scope = {"type": "http"}
        receive, send = AsyncMock(), AsyncMock()
        with patch.object(profiling_runner, "start_background_profiling") as start:
            async_to_sync(profiling_runner.ProfilingBackgroundApp(application))(scope, receive, send)
        start.assert_called_once()
        application.assert_awaited_once_with(scope, receive, send)

    def test_automatic_queue_reuses_the_existing_job_processor(self):
        """The backend processes already-queued work through the same leased job path."""
        async def run():
            async with AsyncOpenAI(api_key="test", base_url="http://test/v1") as client:
                # Special methods are looked up on the class, so provide an ordinary
                # async context manager instead of relying on instance attributes.
                class ClientContext:
                    async def __aenter__(self):
                        """Supply a client whose model requests are replaced by the processor mock."""
                        return client
                    async def __aexit__(self, *args):
                        """Let the surrounding client context perform its own cleanup."""
                        return False
                with patch.object(profiling_runner, "create_profiling_client", return_value=ClientContext()), \
                     patch.object(profiling_runner, "prune_profile_embeddings", return_value=0), \
                     patch.object(profiling_runner, "claim_job", side_effect=[(12, "token"), None]), \
                     patch.object(profiling_runner, "process_job", new=AsyncMock(return_value=True)) as process:
                    self.assertEqual(await profiling_runner.run_profiling_queue(once=True), 1)
                    self.assertEqual(process.await_args.args[:2], (12, "token"))
        async_to_sync(run)()

    def test_catalog_drives_agent_schema_models_filters_and_prompt(self):
        """Keep the agent, storage/API choices, and prompt tied to one tag catalog."""
        from chat_app.api.serializers import ProfileEntryFilterSerializer

        values = [tag.value for tag in ProfileTag]
        schema = EntryProposal.model_json_schema()
        self.assertEqual(schema["$defs"]["ProfileTag"]["enum"], values)
        self.assertEqual(schema["properties"]["tags"]["maxItems"], len(values))
        self.assertEqual(list(PROFILE_TAGS), values)
        self.assertEqual(PROFILE_TAG_CHOICES, [(tag.value, tag.label) for tag in ProfileTag])
        self.assertEqual(list(ProfileEntryFilterSerializer().fields["tag"].choices), values)
        for model in (ProfileEntry, ProfileEvidence, ProfileEntryEmbedding):
            self.assertEqual(list(model._meta.get_field("tags").base_field.choices), PROFILE_TAG_CHOICES)
        for tag in ProfileTag:
            validate_profile_tags([tag.value])
            self.assertIn(f"{tag.value}: {tag.description}", PROFILE_TAG_GUIDE)
        self.assertIn(PROFILE_TAG_GUIDE, SYSTEM_PROMPT)
        sample = next(iter(ProfileTag))
        self.assertEqual(str(sample), sample.value)

    def test_iu_embedding_shape_and_order_are_checked_and_vectors_normalized(self):
        client = SimpleNamespace(embeddings=SimpleNamespace(create=AsyncMock(return_value=SimpleNamespace(data=[
            SimpleNamespace(index=1, embedding=[2.0] * 768), SimpleNamespace(index=0, embedding=[1.0] * 768)]))))
        vectors = async_to_sync(ProfileEmbeddingProvider(client).embed)(["first", "second"])
        self.assertAlmostEqual(sum(value * value for value in vectors[0]), 1.0)
        client.embeddings.create.return_value.data = [SimpleNamespace(index=0, embedding=[1.0] * 384)]
        with self.assertRaises(ValueError): async_to_sync(ProfileEmbeddingProvider(client).embed)(["first"])

    def test_agent_uses_real_instructor_schema_without_hidden_request_retries(self):
        calls = []
        def respond(request):
            calls.append(json.loads(request.content))
            return httpx.Response(200, json={"id": "test", "object": "chat.completion", "created": 0, "model": "test-model",
                "choices": [{"index": 0, "message": {"role": "assistant", "content": '{"covered_message_ids": [1], "entries": []}'}, "finish_reason": "stop"}]})
        async def run():
            async with AsyncOpenAI(api_key="test", base_url="http://test/v1", http_client=httpx.AsyncClient(transport=httpx.MockTransport(respond))) as client:
                agent = ProfilingAgent(instructor.from_openai(client, mode=instructor.Mode.JSON_SCHEMA), "test-model")
                return await agent.extract({"messages": [{"id": 1, "role": "user", "text": "Hello"}]})
        result = async_to_sync(run)()
        self.assertEqual(result.entries, [])
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0]["reasoning_effort"], "high")
        self.assertEqual(calls[0]["response_format"]["type"], "json_schema")
        self.assertIn("OUTPUT_SCHEMA", calls[0]["messages"][0]["content"])
