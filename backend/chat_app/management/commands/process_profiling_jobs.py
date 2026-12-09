"""Run the durable activity-profile queue independently of WebSocket response tasks."""
import asyncio
import logging
import os

import instructor
from channels.db import database_sync_to_async
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from openai import AsyncOpenAI

from chat_app.models import ChatSession, ProfilingJob
from chat_app.services.llm.endpoint import API_KEY, LLM_URL
from chat_app.services.profiling import claim_job, enqueue_session_profiling, process_job, prune_profile_embeddings
from chat_app.websocket.agents.profiling import ProfilingAgent
from rag_vectorstore.services.profile_embeddings import ProfileEmbeddingProvider

logger = logging.getLogger(__name__)


@transaction.atomic
def retry_job(job_id, *, reindex=False):
    job = ProfilingJob.objects.select_for_update().get(id=job_id)
    if job.status == "running" and job.lease_expires_at and job.lease_expires_at > timezone.now():
        raise CommandError("That job is currently owned by a worker; wait for it to finish.")
    if reindex and not job.reviewed_result.get("committed"):
        raise CommandError("Only a job with committed profile entries can be reindexed.")
    job.status, job.attempt_count, job.last_error = "queued", 0, ""
    job.available_at, job.finished_at = timezone.now(), None
    job.lease_token, job.lease_expires_at = None, None
    if reindex: job.stage = "embedding"
    job.save()
    return job.id


class Command(BaseCommand):
    help = "Extract, review, save and embed profiles queued after completed activity chats."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="Drain currently ready jobs and exit.")
        parser.add_argument("--poll-seconds", type=float, default=2, help="Idle wait for a long-running worker.")
        group = parser.add_mutually_exclusive_group()
        group.add_argument("--session-id", type=int, help="Queue/reuse one eligible completed activity session and process it once.")
        group.add_argument("--retry-job", type=int, help="Reset one failed job's attempts and process its saved checkpoint once.")
        group.add_argument("--reindex-job", type=int, help="Re-embed a committed job's entries without calling the profiling agent.")
        group.add_argument("--check-embedding", action="store_true", help="Check IU embedding shape with synthetic text only.")

    def handle(self, *args, **options):
        if os.getenv("USE_LLM", "true").lower() != "true":
            raise CommandError("Profiling requires USE_LLM=true; no IU requests were made.")
        if not settings.PROFILING_ENABLED: raise CommandError("PROFILING_ENABLED is false.")
        if options["poll_seconds"] <= 0: raise CommandError("--poll-seconds must be positive.")
        try: asyncio.run(self.run_worker(options))
        except KeyboardInterrupt: self.stdout.write("Profiling worker stopped.")
        except (ChatSession.DoesNotExist, ProfilingJob.DoesNotExist) as error:
            raise CommandError("The requested session/job does not exist.") from error

    async def run_worker(self, options):
        # One client per worker, with provider retries disabled: durable jobs own retry policy.
        async with AsyncOpenAI(base_url=LLM_URL, api_key=API_KEY, timeout=settings.PROFILING_TIMEOUT_SEC, max_retries=0) as client:
            embeddings = ProfileEmbeddingProvider(client)
            if options["check_embedding"]:
                vectors = await embeddings.embed(["title: Participant profile: hobbies_creative | text: Enjoys quilting."])
                self.stdout.write(self.style.SUCCESS(f"IU embedding check passed: {len(vectors[0])} dimensions; normalized finite vector."))
                return
            agent = ProfilingAgent(instructor.from_openai(client, mode=instructor.Mode.JSON_SCHEMA), settings.PROFILING_MODEL,
                timeout_sec=settings.PROFILING_TIMEOUT_SEC, max_tokens=settings.PROFILING_MAX_TOKENS,
                reasoning_effort=settings.PROFILING_REASONING_EFFORT)
            job_id = None
            if options["session_id"] is not None:
                session = await database_sync_to_async(ChatSession.objects.get)(id=options["session_id"])
                job = await database_sync_to_async(enqueue_session_profiling)(session)
                if job is None: raise CommandError("Session must be a completed, nonempty activity chat from a live client source.")
                self.stdout.write(f"Session {session.id}: profiling job {job.id} ({job.status}/{job.stage}).")
                if job.status == "succeeded": return
                job_id = job.id
            elif options["retry_job"] is not None or options["reindex_job"] is not None:
                job_id = await database_sync_to_async(retry_job)(options["retry_job"] or options["reindex_job"], reindex=options["reindex_job"] is not None)
            once = options["once"] or job_id is not None
            next_cleanup = 0
            while True:
                if asyncio.get_running_loop().time() >= next_cleanup:
                    try: await database_sync_to_async(prune_profile_embeddings)()
                    except Exception:
                        # A vector outage must not prevent canonical profile extraction.
                        logger.warning("Profile index cleanup unavailable; canonical profiling will continue.")
                    next_cleanup = asyncio.get_running_loop().time() + 60
                claim = await database_sync_to_async(claim_job)(job_id)
                if claim is None:
                    if once: break
                    await asyncio.sleep(options["poll_seconds"])
                    continue
                success = await process_job(*claim, agent, embeddings)
                self.stdout.write(f"Profiling job {claim[0]}: {'completed' if success else 'not completed; inspect its job status' }.")
                if job_id is not None: break
