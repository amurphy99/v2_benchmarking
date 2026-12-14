"""Process durable instruction-compilation jobs in the existing backend process."""
import asyncio
import logging
import os
import time

import instructor
from channels.db import database_sync_to_async
from django.conf import settings
from django.db import DatabaseError
from openai import AsyncOpenAI

from .. import logging_utils as lu
from .activity_definitions import claim_compilation, finish_compilation
from ..llm.endpoint import API_KEY, LLM_URL
from ...websocket.agents.activity_compiler import ActivityCompilerAgent
from ...websocket.services.bg_helpers import fire_and_log

logger = logging.getLogger(__name__)
_compiler_task: asyncio.Task | None = None


def start_background_compilation():
    """Start one application-owned compiler processor per event loop when enabled."""
    global _compiler_task
    if not settings.ACTIVITY_COMPILER_ENABLED or os.getenv("USE_LLM", "true").lower() != "true":
        return None
    loop = asyncio.get_running_loop()
    if _compiler_task is None or _compiler_task.done() or _compiler_task.get_loop() is not loop:
        _compiler_task = fire_and_log(run_compilation_queue(), name="activity-compiler::process-queue")
    return _compiler_task


class ActivityCompilationBackgroundApp:
    """Recover compiler work on backend traffic without delaying the incoming request."""

    def __init__(self, application):
        """Wrap the existing ASGI application without creating another service."""
        self.application = application

    async def __call__(self, scope, receive, send):
        """Wake the processor for HTTP/WebSocket traffic, including restart recovery."""
        if scope["type"] in {"http", "websocket"}:
            start_background_compilation()
        return await self.application(scope, receive, send)


async def process_compilation(claim, agent):
    """Run inference outside transactions and persist only a current leased result."""
    job_id, token, source = claim
    started = time.monotonic()
    logger.info(f"{lu.CYAN}[ActivityCompiler] Started job=%s state=%s.{lu.RESET}", job_id, source["name"])
    try:
        result = await agent.compile(source)
        saved = await database_sync_to_async(finish_compilation)(job_id, token, spec=result.model_dump())
        logger.info(f"{lu.CYAN}[ActivityCompiler] Completed job=%s result=%s goals=%s elapsed=%.1fs.{lu.RESET}",
                    job_id, "draft saved" if saved else "stale result discarded", len(result.goals), time.monotonic() - started)
    except asyncio.CancelledError:
        # An abandoned lease is recoverable after a process stop; never mark it done.
        raise
    except Exception as error:
        category = f"Compilation failed ({type(error).__name__}). Generate again if retries are exhausted."
        await database_sync_to_async(finish_compilation)(job_id, token, error=category)
        logger.warning(f"{lu.CYAN}[ActivityCompiler] Failed job=%s category=%s elapsed=%.1fs; retry status persisted.{lu.RESET}",
                       job_id, type(error).__name__, time.monotonic() - started)


async def run_compilation_queue(*, once=False, poll_seconds=2):
    """Process queued and expired-lease jobs with bounded retries and no hosted calls in transactions."""
    processed = 0
    async with AsyncOpenAI(base_url=LLM_URL, api_key=API_KEY, timeout=settings.ACTIVITY_COMPILER_TIMEOUT_SEC, max_retries=0) as client:
        agent = ActivityCompilerAgent(instructor.from_openai(client, mode=instructor.Mode.JSON_SCHEMA),
            settings.ACTIVITY_COMPILER_MODEL, timeout_sec=settings.ACTIVITY_COMPILER_TIMEOUT_SEC,
            max_tokens=settings.ACTIVITY_COMPILER_MAX_TOKENS, reasoning_effort=settings.ACTIVITY_COMPILER_REASONING_EFFORT)
        logger.info(f"{lu.CYAN}[ActivityCompiler] Queue processor started.{lu.RESET}")
        while True:
            try:
                claim = await database_sync_to_async(claim_compilation)()
                if claim:
                    await process_compilation(claim, agent)
                    processed += 1
                    continue
            except DatabaseError as error:
                if once:
                    raise
                logger.warning(f"{lu.CYAN}[ActivityCompiler] Database unavailable (%s); retrying in %ss.{lu.RESET}", type(error).__name__, poll_seconds)
            if once:
                break
            await asyncio.sleep(poll_seconds)
    return processed
