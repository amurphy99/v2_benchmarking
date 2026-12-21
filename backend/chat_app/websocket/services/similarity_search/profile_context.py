"""Connection-local profile prefetching; searches never own conversation progress."""
import asyncio
import logging
import time
from dataclasses import asdict
from itertools import zip_longest

from chat_app.services import logging_utils as lu
from chat_app.services.activity_services import activity_chat_settings as settings
from chat_app.websocket.services.bg_helpers import fire_and_log

logger = logging.getLogger(__name__)


class ProfileContext:
    """Coalesce background searches and expose a rechecked snapshot to each reply."""

    def __init__(self, profile_id: int, session_id: int, agent, search) -> None:
        """Keep identity fixed by the authenticated session, never by model output."""
        self.profile_id, self.session_id = profile_id, session_id
        self.agent, self.search = agent, search
        self._state = ""
        self._query = ""
        self._request = ""
        self._latest = None
        self._pending = False
        self._needs_focus = False
        self._generation = 0
        self._task = None
        self._timer = None
        self._last_run = float("-inf")
        self._profile_revision = None
        self._matches = {"focused": [], "conversation": []}
        self._avoid = []
        self._closed = False

    def update(self, row: dict, history: list[dict], *, request: str = "") -> None:
        """Refresh at state entry/on request, or after changed conversation has cooled down."""
        if self._closed:
            return
        # User words drive incidental similarity; assistant suggestions are not facts.
        user_texts = [item["text"] for item in history if item["role"] == "user" and item["text"].strip()]
        query = "\n".join(text[:300] for text in user_texts[-6:][::-1])[:1800]
        request = request.strip()[:600]
        force = row["name"] != self._state or bool(request and request.casefold() != self._request.casefold())
        if not force and query == self._query and not self._needs_focus:
            return
        if force:
            self.invalidate()
            self._needs_focus = True
            if row["name"] != self._state:
                self._matches["focused"] = []
                self._request = ""
        self._state, self._query = row["name"], query
        if request:
            self._request = request
        self._latest = {
            "state": row["name"], "instructions": row["instructions"],
            "goals": [asdict(goal) for goal in row["spec"].goals],
            "recent_context": [{"role": item["role"], "text": item["text"][:1000]}
                               for item in history[-12:] if item.get("delivery") != "interrupted"],
            "conversation_query": query,
        }
        self._pending = True
        self._schedule(immediate=force)

    def _schedule(self, *, immediate: bool = False) -> None:
        """Keep one job and at most one delayed refresh, rather than an idle polling loop."""
        if self._closed or self._task is not None or self._timer is not None or not self._pending:
            return
        delay = 0 if immediate else max(0, self._last_run + settings.PROFILE_RETRIEVAL_REFRESH_SEC - time.monotonic())
        if delay:
            self._timer = asyncio.get_running_loop().call_later(delay, self._launch)
        else:
            self._launch()

    def _launch(self) -> None:
        """Capture the newest context once the refresh interval permits a lookup."""
        self._timer = None
        if self._closed or self._task is not None or not self._pending:
            return
        payload, focus = {**self._latest, "profile_query": self._request}, self._needs_focus
        self._pending = self._needs_focus = False
        self._last_run = time.monotonic()
        self._task = fire_and_log(self._run(payload, focus, self._generation),
                                  name=f"profile-search-session-{self.session_id}")
        self._task.add_done_callback(self._finished)

    def _finished(self, task) -> None:
        """Only the current job can release its slot and schedule coalesced work."""
        if self._task is task:
            self._task = None
            self._schedule()

    async def _run(self, payload: dict, focus: bool, generation: int) -> None:
        """Run independent focused and conversation lookups, publishing valid results early."""
        started = time.monotonic()
        logger.info(f"{lu.CYAN}[ProfileSearch] session=%s state=%s started focused=%s.{lu.RESET}",
                    self.session_id, payload["state"], focus)

        async def lookup(source):
            """One lookup failure must not suppress results from the other search path."""
            try:
                if source == "focused":
                    plan = await self.agent.select(payload)
                    matches = await self.search.search(self.profile_id, plan.query, tags=plan.tags) if (
                        plan.should_fetch and plan.tags and plan.query.strip()
                    ) else []
                else:
                    matches = await self.search.search(self.profile_id, payload["conversation_query"],
                                                       minimum_score=settings.PROFILE_RETRIEVAL_MIN_SIMILARITY)
                # Cancellation can race provider completion; reject obsolete results too.
                if generation != self._generation or self._closed:
                    return
                if source == "conversation" and payload["conversation_query"] != self._query:
                    return
                self._matches[source] = matches
            except asyncio.CancelledError:
                raise
            except Exception as error:
                if source == "focused" and generation == self._generation:
                    self._needs_focus = True  # Retry on changed conversation, without an idle retry loop.
                logger.warning(f"{lu.YELLOW}[ProfileSearch] session=%s source=%s failed error=%s.{lu.RESET}",
                               self.session_id, source, type(error).__name__)

        sources = (["focused"] if focus else []) + (["conversation"] if payload["conversation_query"] else [])
        status = "completed"
        try:
            await asyncio.wait_for(asyncio.gather(*(lookup(source) for source in sources)), timeout=15.0)
        except asyncio.CancelledError:
            status = "cancelled"
            raise
        except asyncio.TimeoutError:
            status = "timed_out"
            if focus and generation == self._generation:
                self._needs_focus = True
        finally:
            logger.info(f"{lu.CYAN}[ProfileSearch] session=%s state=%s %s focused=%s conversation=%s ms=%s.{lu.RESET}",
                        self.session_id, payload["state"], status, len(self._matches["focused"]),
                        len(self._matches["conversation"]), int((time.monotonic() - started) * 1000))

    async def snapshot(self) -> dict:
        """Hydrate one shared context; only main-database validation enters the reply path."""
        matches, seen = [], set()
        # Interleave the two pools so callback results cannot crowd out conversation matches.
        for pair in zip_longest(self._matches["focused"], self._matches["conversation"]):
            for source, match in zip(("focused", "conversation"), pair):
                if match and match["id"] not in seen:
                    seen.add(match["id"])
                    matches.append({**match, "source": source})
        try:
            context = await self.search.context(self.profile_id, matches)
        except Exception as error:
            logger.warning(f"{lu.YELLOW}[ProfileSearch] session=%s context unavailable error=%s.{lu.RESET}",
                           self.session_id, type(error).__name__)
            return {"memories": [], "avoid": self._avoid}
        revision = context.pop("profile_revision")
        if self._latest is not None and self._profile_revision is not None and self._profile_revision != revision:
            # A prior chat may finish profiling after this chat starts. Refresh without
            # waiting for its embeddings or reusing a now-retired canonical entry.
            self.invalidate()
            self._pending = self._needs_focus = True
            self._schedule(immediate=True)
        self._profile_revision = revision
        self._avoid = context["avoid"]
        context["search_pending"] = self._task is not None or self._timer is not None
        context["last_profile_query"] = self._request
        return context

    def invalidate(self) -> None:
        """Cancel obsolete work after an interruption, state change, or newer focused request."""
        self._generation += 1
        if self._timer is not None:
            self._timer.cancel()
            self._timer = None
        if self._task is not None:
            self._task.cancel()
            self._task = None
        self._pending = False
        self._needs_focus = True
        self._matches["conversation"] = []

    def stop(self) -> None:
        """Release this connection's tasks and timers on disconnect or activity closure."""
        self._closed = True
        self.invalidate()
