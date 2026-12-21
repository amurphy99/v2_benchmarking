"""Profile isolation, real cosine ranking, and background lifecycle checks with mocked models."""
import asyncio
import json
import math
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from asgiref.sync import async_to_sync
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase
from django.utils import timezone

from chat_app.models import Account, ChatMessage, ChatSession, Profile, ProfileEntry, ProfileEvidence, ProfilingJob
from chat_app.services.activity_services import activity_chat_settings
from chat_app.websocket.agents.planner import PlannerMemory, ResponsePlan
from chat_app.websocket.agents.profile_retrieval import ProfileSearchPlan
from chat_app.websocket.harnesses.activity.pipeline import generate_turn
from chat_app.websocket.harnesses.activity.state_specs import GoalSpec, StateSpec
from chat_app.websocket.services.similarity_search.profile_context import ProfileContext
from chat_app.websocket.services.similarity_search.text import ProfileTextSearch
from rag_vectorstore.models import ProfileEntryEmbedding
from rag_vectorstore.services.profile_embeddings import EMBEDDING_CONFIG, INDEX_VERSION


class ProfileLookupTests(TransactionTestCase):
    databases = {"default", "vector"}

    def setUp(self):
        """Create owned evidence and deterministic vectors without calling hosted models."""
        self.sources = []
        for name in ("listener", "another_listener"):
            user = get_user_model().objects.create_user(username=name)
            profile = Profile.objects.create(account=Account.objects.create(user=user))
            session = ChatSession.objects.create(profile=profile, is_active=False, summary="Discussed music.")
            message = ChatMessage.objects.create(session=session, role="user", content="I enjoy music.")
            job = ProfilingJob.objects.create(session=session, transcript_hash="a" * 64, pipeline_version="test")
            self.sources.append((profile, message, job))
        self.search = ProfileTextSearch(SimpleNamespace(embed=AsyncMock(return_value=[[1.0] + [0.0] * 767])))

    def memory(self, *, owner=0, score=0.8, indexed=True, **values):
        """Attach each memory to real user evidence and an optional compatible vector."""
        profile, message, job = self.sources[owner]
        entry = ProfileEntry.objects.create(profile=profile, summary="Enjoys music", kind="preference",
                                            tags=["music_media"], **values)
        ProfileEvidence.objects.create(entry=entry, message=message, source_job=job, quote=message.content,
            quote_start=0, quote_end=len(message.content), tags=entry.tags, observed_at=timezone.now(), timezone_name="UTC")
        if indexed:
            ProfileEntryEmbedding.objects.create(profile_id=profile.pk, entry_id=entry.pk, entry_revision=entry.revision,
                tags=entry.tags, index_version=INDEX_VERSION, embedding_config=EMBEDDING_CONFIG,
                input_text=entry.summary, input_hash="b" * 64, embedding=[score, math.sqrt(1 - score ** 2)] + [0.0] * 766)
        return entry

    @patch.object(activity_chat_settings, "PROFILE_RETRIEVAL_LIMIT", 10)
    def test_cosine_search_filters_ownership_policies_stale_vectors_and_weak_matches(self):
        """Return ten valid matches even when higher-scoring projections are ineligible."""
        stale = self.memory(score=1.0)
        ProfileEntry.objects.filter(pk=stale.pk).update(revision=2)
        self.memory(owner=1, score=1.0)
        self.memory(score=1.0, use_policy="excluded")
        self.memory(score=1.0, use_policy="participant_initiated_only")
        self.memory(score=1.0, status="superseded")
        self.memory(score=0.2)
        eligible = {self.memory().pk for _ in range(12)}
        results = async_to_sync(self.search.search)(self.sources[0][0].pk, "music", minimum_score=0.55)
        self.assertEqual(len(results), 10)
        self.assertTrue({row["id"] for row in results} <= eligible)
        self.assertTrue(all(abs(row["score"] - 0.8) < 0.001 for row in results))

    def test_context_rechecks_candidates_and_loads_boundaries_without_embeddings(self):
        """Unindexed tag matches work, stale caches are excluded, and boundaries stay separate."""
        entry = self.memory(indexed=False)
        boundary = self.memory(indexed=False, use_policy="participant_initiated_only", subject="conversation boundary")
        ProfileEntry.objects.filter(pk=boundary.pk).update(kind="avoidance", summary="Do not discuss work.")
        profile_id = self.sources[0][0].pk
        results = async_to_sync(self.search.search)(profile_id, "music", tags=["music_media"])
        context = async_to_sync(self.search.context)(profile_id, [{**row, "source": "focused"} for row in results])
        self.assertEqual([row["id"] for row in context["memories"]], [entry.pk])
        self.assertEqual(context["avoid"], ["Do not discuss work."])
        self.assertEqual(context["previous_session"]["summary"], "Discussed music.")
        json.dumps(context)
        ProfileEntry.objects.filter(pk=entry.pk).update(revision=2)
        refreshed = async_to_sync(self.search.context)(profile_id, [{**results[0], "source": "focused"}])
        self.assertEqual(refreshed["memories"], [])


class BackgroundProfileTests(unittest.IsolatedAsyncioTestCase):
    def controller(self, search):
        """Use a real background controller with model and database boundaries replaced."""
        agent = SimpleNamespace(select=AsyncMock(return_value=ProfileSearchPlan(should_fetch=False)))
        search.context = AsyncMock(return_value={"profile_revision": 0, "memories": [], "avoid": []})
        return ProfileContext(1, 2, agent, search)

    def row(self, name="topic"):
        """Supply the same minimal runtime state used by the activity pipeline."""
        return {"name": name, "instructions": "Discuss music", "spec": StateSpec((GoalSpec("share", "Shares a detail", "user"),))}

    async def test_search_does_not_block_reply_context_and_refreshes_are_coalesced(self):
        """An unfinished lookup cannot delay a reply or publish results for an old query."""
        started, release = asyncio.Event(), asyncio.Event()
        async def lookup(*args, **kwargs):
            """Hold the lookup open while the reply reads its available context."""
            started.set()
            await release.wait()
            return [{"id": 1, "revision": 1, "score": 0.9}]
        search = SimpleNamespace(search=AsyncMock(side_effect=lookup))
        controller = self.controller(search)
        controller.agent.select.side_effect = RuntimeError("temporarily unavailable")
        try:
            controller.update(self.row(), [{"role": "user", "text": "Music"}])
            await started.wait()
            first = controller._task
            self.assertEqual((await asyncio.wait_for(controller.snapshot(), timeout=0.1))["memories"], [])
            controller.update(self.row(), [{"role": "user", "text": "Gardening"}])
            release.set()
            await first
            await asyncio.sleep(0)
            self.assertEqual(controller._matches["conversation"], [])
            self.assertIsNotNone(controller._timer)
            self.assertTrue(controller._needs_focus)
            self.assertEqual(search.search.await_count, 1)
            controller.agent.select.side_effect = None
            controller.update(self.row(), [{"role": "user", "text": "Gardening"}], request="Favorite artists")
            self.assertIsNone(controller._timer)
            await controller._task
            self.assertEqual(controller.agent.select.call_args.args[0]["profile_query"], "Favorite artists")
        finally:
            controller.stop()

    async def test_interruption_and_state_change_reject_late_results(self):
        """A provider that completes after cancellation cannot overwrite a newer state's cache."""
        started, release = asyncio.Event(), asyncio.Event()
        async def lookup(profile_id, query, **kwargs):
            """Simulate a provider finishing an obsolete request after cancellation."""
            if query == "Old":
                started.set()
                try:
                    await release.wait()
                except asyncio.CancelledError:
                    await release.wait()
                return [{"id": 1, "revision": 1, "score": 0.9}]
            return [{"id": 2, "revision": 1, "score": 0.9}]
        controller = self.controller(SimpleNamespace(search=AsyncMock(side_effect=lookup)))
        try:
            controller.update(self.row(), [{"role": "user", "text": "Old"}])
            await started.wait()
            old = controller._task
            controller.invalidate()
            controller.update(self.row("new_topic"), [{"role": "user", "text": "New"}])
            await controller._task
            release.set()
            await asyncio.gather(old, return_exceptions=True)
            self.assertEqual(controller._matches["conversation"][0]["id"], 2)
        finally:
            release.set()
            controller.stop()

    async def test_both_chat_agents_share_context_and_profile_requests_stay_out_of_goal_evidence(self):
        """Retrieval enriches the response payload while current goals still require transcript evidence."""
        row = self.row()
        plan = ResponsePlan(acknowledge="", answer="", required_content=[], follow_up="What music do you enjoy?",
            target_goal_ids=["share"], avoid_repeating=[], next_state="topic", transition_reason="continue", exit_quote="", evidence=[],
            updated_memory=PlannerMemory(), profile_query="Which artists does the participant like?")
        planner = SimpleNamespace(generate=AsyncMock(return_value=plan))
        responder = SimpleNamespace(generate=AsyncMock(return_value=("What music do you enjoy?", None)))
        context = {"memories": [{"id": 4, "summary": "Enjoys jazz"}], "avoid": []}
        state = {"current_scenario": "topic"}
        _, log = await generate_turn(definition=[row], rag_state=state, user_text="Hello", known_name="", planner=planner,
                                     responder=responder, profile_context=context)
        self.assertIs(planner.generate.call_args.args[0]["PROFILE_CONTEXT"], context)
        self.assertIs(responder.generate.call_args.args[0]["PROFILE_CONTEXT"], context)
        self.assertEqual(state["_goal_progress"]["topic"], {})
        self.assertEqual(log["agents_data"]["planner_output"]["profile_query"], plan.profile_query)
        self.assertEqual(log["agents_data"]["profile_entry_ids"], [4])
