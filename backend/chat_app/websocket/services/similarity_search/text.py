"""Rank participant memories with the existing EmbeddingGemma index and canonical checks."""
import asyncio
import logging

from channels.db import database_sync_to_async
from django.db.models import Q
from django.utils import timezone
from pgvector.django import CosineDistance

from chat_app.models import ChatSession, Profile, ProfileEntry
from chat_app.services import logging_utils as lu
from chat_app.services.activity_services import activity_chat_settings as settings
from chat_app.services.activity_services.profile_schema import ProfileTag
from rag_vectorstore.models import ProfileEntryEmbedding
from rag_vectorstore.services.profile_embeddings import EMBEDDING_CONFIG, INDEX_VERSION

# Retrieval queries match the document format already used when indexing profiles.
# https://gemma.ai/models/embeddinggemma/model-card-v1/#prompt-instructions
QUERY_PREFIX = "task: search result | query: "
logger = logging.getLogger(__name__)


def _entries(profile_id: int):
    """Require active, owned memories with active evidence from the same participant."""
    return ProfileEntry.objects.filter(
        profile_id=profile_id, status="active", evidence__is_active=True,
        evidence__message__role="user", evidence__message__session__profile_id=profile_id,
    ).distinct()


def _memories(profile_id: int):
    """Keep restricted memories and avoidance notes out of spontaneous callbacks."""
    return _entries(profile_id).filter(use_policy="normal").exclude(
        Q(kind="avoidance") | Q(tags__contains=[ProfileTag.AVOID.value]),
    )


@database_sync_to_async
def _candidates(profile_id: int, tags: list[str]) -> dict[int, int]:
    """Read eligible IDs/revisions first, so empty profiles need no embedding call."""
    entries = _memories(profile_id)
    if tags:
        entries = entries.filter(tags__overlap=tags)
    return dict(entries.order_by("-updated_at", "id").values_list("id", "revision"))


@database_sync_to_async
def _rank(profile_id: int, candidates: dict, vector: list[float], minimum_score: float | None) -> list[dict]:
    """Order compatible vectors, skipping stale revisions before applying the result limit."""
    rows = ProfileEntryEmbedding.objects.filter(
        profile_id=profile_id, entry_id__in=list(candidates), index_version=INDEX_VERSION,
        embedding_model=EMBEDDING_CONFIG["model"], embedding_dimensions=EMBEDDING_CONFIG["dimensions"],
        embedding_config=EMBEDDING_CONFIG,
    ).annotate(distance=CosineDistance("embedding", vector)).order_by("distance", "entry_id")
    if minimum_score is not None:
        rows = rows.filter(distance__lte=1 - minimum_score)
    matches = []
    for row in rows.values("entry_id", "entry_revision", "distance").iterator(chunk_size=100):
        if candidates.get(row["entry_id"]) != row["entry_revision"]:
            continue
        matches.append({"id": row["entry_id"], "revision": row["entry_revision"],
                        "score": round(1 - row["distance"], 4)})
        if len(matches) >= settings.PROFILE_RETRIEVAL_LIMIT:
            break
    return matches


class ProfileTextSearch:
    """Search existing vectors; cache only IDs/scores and read facts from the main DB."""

    def __init__(self, embeddings) -> None:
        """Reuse the profile embedding provider instead of loading another model."""
        self.embeddings = embeddings

    async def search(self, profile_id: int, query: str, *, tags=(), minimum_score=None) -> list[dict]:
        """Rank a focused tag query or a thresholded recent-conversation query."""
        candidates = await _candidates(profile_id, list(tags))
        if not candidates or not query.strip():
            return []
        try:
            vectors = await asyncio.wait_for(self.embeddings.embed([QUERY_PREFIX + query[:1800]]), timeout=8.0)
            matches = await _rank(profile_id, candidates, vectors[0], minimum_score)
        except Exception as error:
            if not tags or minimum_score is not None:
                raise
            logger.warning(f"{lu.YELLOW}[ProfileSearch] profile=%s using tag fallback error=%s.{lu.RESET}",
                           profile_id, type(error).__name__)
            matches = []
        # Focused tag lookups can still use canonical memories while indexing catches
        # up. Automatic conversation searches require a current similarity match.
        if tags and minimum_score is None:
            found = {match["id"] for match in matches}
            matches.extend({"id": key, "revision": revision, "score": None}
                           for key, revision in candidates.items() if key not in found)
        return matches[:settings.PROFILE_RETRIEVAL_LIMIT]

    @database_sync_to_async
    def context(self, profile_id: int, matches: list[dict]) -> dict:
        """Recheck cached candidates and load boundaries/dated continuity without hosted calls."""
        profile = Profile.objects.values("memory_revision", "timezone_name").get(pk=profile_id)
        entries = {entry.id: entry for entry in _memories(profile_id).filter(id__in=[row["id"] for row in matches])}
        memories = []
        for match in matches:
            entry = entries.get(match["id"])
            if entry is None or entry.revision != match["revision"]:
                continue
            memories.append({
                "id": entry.id, "summary": entry.summary[:1500], "tags": entry.tags,
                "kind": entry.kind, "subject": entry.subject, "certainty": entry.certainty,
                "recorded_at": entry.updated_at.isoformat(), "source": match["source"], "score": match["score"],
                "event_date_start": entry.event_date_start, "event_date_end": entry.event_date_end,
                "event_start_at": entry.event_start_at, "event_end_at": entry.event_end_at,
                "event_timezone": entry.event_timezone, "event_status": entry.event_status,
                "recurrence": entry.recurrence_text,
            })
            if len(memories) >= settings.PROFILE_RETRIEVAL_LIMIT:
                break
        boundaries = _entries(profile_id).exclude(use_policy="excluded").filter(
            Q(kind="avoidance") | Q(tags__contains=[ProfileTag.AVOID.value]),
        ).values_list("summary", flat=True)
        previous = ChatSession.objects.filter(profile_id=profile_id, is_active=False).exclude(
            summary__isnull=True,
        ).exclude(summary="").order_by("-date").values("date", "summary").first()
        # Convert database dates once, keeping both agent payloads JSON-compatible.
        for memory in memories:
            for key in ("event_date_start", "event_date_end", "event_start_at", "event_end_at"):
                value = memory[key]
                memory[key] = value.isoformat() if value is not None else None
        if previous:
            previous = {"date": previous["date"].isoformat(), "summary": previous["summary"][:4000]}
        return {"memories": memories, "avoid": list(boundaries), "previous_session": previous,
                "profile_revision": profile["memory_revision"], "current_time": timezone.now().isoformat(),
                "timezone": profile["timezone_name"] or settings.PROFILING_DEFAULT_TIMEZONE}
