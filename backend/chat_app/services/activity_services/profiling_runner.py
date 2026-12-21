"""Run queued profiling automatically in the backend's existing event loop."""
import asyncio
import logging
import os

import instructor
from channels.db import database_sync_to_async
from django.db import DatabaseError
from openai import AsyncOpenAI

from .. import logging_utils as lu
from . import activity_chat_settings as settings
from ..llm.endpoint import API_KEY, LLM_URL
from .profiling import claim_job, process_job, prune_profile_embeddings
from ...websocket.agents.profiling import ProfilingAgent
from ...websocket.services.bg_helpers import fire_and_log
from rag_vectorstore.services.profile_embeddings import ProfileEmbeddingProvider

logger = logging.getLogger(__name__)
_profiling_task: asyncio.Task | None = None


def create_profiling_client():
    """Build a shared IU client without making a request until a job needs it."""
    return AsyncOpenAI(base_url=LLM_URL, api_key=API_KEY, timeout=settings.PROFILING_TIMEOUT_SEC, max_retries=0)


def start_background_profiling():
    """Start one application-owned queue processor per event loop when hosted LLMs are enabled."""
    global _profiling_task
    if not settings.PROFILING_ENABLED or os.getenv("USE_LLM", "true").lower() != "true": return None
    loop = asyncio.get_running_loop()
    if _profiling_task is not None and not _profiling_task.done() and _profiling_task.get_loop() is loop:
        return _profiling_task

    # We use the same strong-reference background helper as post-chat analysis.
    # The task belongs to the application, so closing one WebSocket does not cancel it.
    _profiling_task = fire_and_log(run_profiling_queue(), name="profiling::process-queue")
    return _profiling_task


class ProfilingBackgroundApp:
    """Start/recover profiling when the backend begins handling HTTP or WebSocket traffic."""

    def __init__(self, application):
        """Wrap the existing router without changing its chat or HTTP behavior."""
        self.application = application

    async def __call__(self, scope, receive, send):
        """Wake queued work without waiting for profiling before serving the request."""
        if scope["type"] in {"http", "websocket"}: start_background_profiling()
        return await self.application(scope, receive, send)


async def run_profiling_queue(*, once=False, poll_seconds=2, job_id=None):
    """Process ready jobs and their retries, reusing the same path for automatic and manual runs."""
    processed = 0
    async with create_profiling_client() as client:
        agent = ProfilingAgent(instructor.from_openai(client, mode=instructor.Mode.JSON_SCHEMA), settings.PROFILING_MODEL,
            timeout_sec=settings.PROFILING_TIMEOUT_SEC, max_tokens=settings.PROFILING_MAX_TOKENS,
            reasoning_effort=settings.PROFILING_REASONING_EFFORT)
        embeddings = ProfileEmbeddingProvider(client)
        next_cleanup = 0
        logger.info(f"{lu.CYAN}[Profiling] Background processing started (%s).{lu.RESET}", "one-time run" if once else "automatic retries enabled")
        while True:
            # We prune separately so a vector outage does not prevent raw profile extraction.
            if asyncio.get_running_loop().time() >= next_cleanup:
                try: await database_sync_to_async(prune_profile_embeddings)()
                except DatabaseError:
                    logger.warning(f"{lu.CYAN}[Profiling] Index cleanup unavailable; raw profiling will continue.{lu.RESET}")
                next_cleanup = asyncio.get_running_loop().time() + 60

            try:
                claim = await database_sync_to_async(claim_job)(job_id)
                if claim is not None:
                    await process_job(*claim, agent, embeddings)
                    processed += 1
                    if job_id is not None: break
                    continue
            except DatabaseError as error:
                # We keep retrying temporary database failures in the backend.
                # Explicit one-time commands still return their failure to the caller.
                if once: raise
                logger.warning(f"{lu.CYAN}[Profiling] Database unavailable (%s); retrying in %ss.{lu.RESET}", type(error).__name__, poll_seconds)

            if once: break
            await asyncio.sleep(poll_seconds)
    return processed
