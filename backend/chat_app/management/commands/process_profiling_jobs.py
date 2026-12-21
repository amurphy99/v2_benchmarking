"""Optional diagnostics and recovery commands for automatic activity profiling."""
import asyncio
import logging
import os

from channels.db import database_sync_to_async
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from chat_app.models import ChatSession, ProfilingJob
from chat_app.services import logging_utils as lu
from chat_app.services.activity_services import activity_chat_settings as settings
from chat_app.services.activity_services.profiling import enqueue_session_profiling
from chat_app.services.activity_services.profiling_runner import create_profiling_client, run_profiling_queue
from rag_vectorstore.services.profile_embeddings import ProfileEmbeddingProvider

logger = logging.getLogger(__name__)


@transaction.atomic
def retry_job(job_id, *, reindex=False):
    """Reset an unclaimed job's attempts while keeping any usable extraction checkpoint."""
    job = ProfilingJob.objects.select_for_update().get(id=job_id)
    if job.status == "running" and job.lease_expires_at and job.lease_expires_at > timezone.now():
        raise CommandError("That job is currently owned by a worker; wait for it to finish.")
    if reindex and not job.reviewed_result.get("committed"):
        raise CommandError("Only a job with committed profile entries can be reindexed.")
    # Keep reviewed data intact so reindexing does not need another agent call.
    job.status, job.attempt_count, job.last_error = "queued", 0, ""
    job.available_at, job.finished_at = timezone.now(), None
    job.lease_token, job.lease_expires_at = None, None
    if reindex: job.stage = "embedding"
    job.save()
    return job.id


class Command(BaseCommand):
    """Expose the backend's profiling processor for explicit tests and recovery."""
    help = "Extract, review, save and embed profiles queued after completed activity chats."

    def add_arguments(self, parser):
        """Expose continuous processing, one-time testing, and checkpoint recovery modes."""
        parser.add_argument("--once", action="store_true", help="Drain currently ready jobs and exit.")
        parser.add_argument("--poll-seconds", type=float, default=2, help="Idle wait for a long-running worker.")
        group = parser.add_mutually_exclusive_group()
        group.add_argument("--session-id", type=int, help="Queue/reuse one eligible completed activity session and process it once.")
        group.add_argument("--retry-job", type=int, help="Reset one failed job's attempts and process its saved checkpoint once.")
        group.add_argument("--reindex-job", type=int, help="Re-embed a committed job's entries without calling the profiling agent.")
        group.add_argument("--check-embedding", action="store_true", help="Check IU embedding shape with synthetic text only.")

    def handle(self, *args, **options):
        """Check runtime settings before opening clients or consuming any queued work."""
        # Standalone diagnostic commands do not import the live-chat logging setup.
        # Use basicConfig here only; normal backend profiling keeps its existing loggers.
        logging.basicConfig(level=logging.INFO)
        if os.getenv("USE_LLM", "true").lower() != "true":
            raise CommandError("Profiling requires USE_LLM=true; no IU requests were made.")
        if not settings.PROFILING_ENABLED: raise CommandError("PROFILING_ENABLED is false.")
        if options["poll_seconds"] <= 0: raise CommandError("--poll-seconds must be positive.")
        try: asyncio.run(self.run_worker(options))
        except KeyboardInterrupt: self.stdout.write("Profiling worker stopped.")
        except (ChatSession.DoesNotExist, ProfilingJob.DoesNotExist) as error:
            raise CommandError("The requested session/job does not exist.") from error

    async def run_worker(self, options):
        """Run optional diagnostics through the same processor the backend starts automatically."""
        if options["check_embedding"]:
            async with create_profiling_client() as client:
                embeddings = ProfileEmbeddingProvider(client)
                # Use synthetic text without a catalog-specific tag so this
                # compatibility check still works if the tag catalog changes.
                vectors = await embeddings.embed(["title: Participant profile | text: Enjoys quilting."])
                self.stdout.write(self.style.SUCCESS(f"IU embedding check passed: {len(vectors[0])} dimensions; normalized finite vector."))
                return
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
        logger.info(f"{lu.CYAN}[Profiling] Manual diagnostic run started.{lu.RESET}")
        await run_profiling_queue(once=options["once"] or job_id is not None, poll_seconds=options["poll_seconds"], job_id=job_id)
