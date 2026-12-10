"""IU profile embeddings, isolated from the legacy instruction-vector provider."""
import hashlib
import json
import math

from ..config import PROFILE_EMBED_DIM, PROFILE_EMBED_MODEL_NAME


EMBEDDING_CONFIG = {
    "model": PROFILE_EMBED_MODEL_NAME, "dimensions": PROFILE_EMBED_DIM,
    "document_template": "title: Participant profile: {tags} | text: {summary}{event_context}",
    "normalization": "l2", "version": 2,
}
INDEX_VERSION = "profile-" + hashlib.sha256(json.dumps(EMBEDDING_CONFIG, sort_keys=True).encode()).hexdigest()[:24]


def embedding_text(entry) -> str:
    """Build the exact search text from the memory and its resolved event metadata."""
    # Keep resolved dates searchable even if the model's narrative still uses relative wording.
    event_fields = []
    for name in ("event_date_start", "event_date_end", "event_start_at", "event_end_at"):
        value = getattr(entry, name)
        if value is not None: event_fields.append(f"{name}: {value.isoformat()}")
    if entry.event_status != "unknown": event_fields.append(f"event_status: {entry.event_status}")
    if event_fields and entry.event_timezone: event_fields.append(f"timezone: {entry.event_timezone}")
    if entry.recurrence_text: event_fields.append(f"recurrence: {entry.recurrence_text}")
    context = "\n" + "; ".join(event_fields) if event_fields else ""
    return EMBEDDING_CONFIG["document_template"].format(tags=", ".join(sorted(entry.tags)), summary=entry.summary, event_context=context)


class ProfileEmbeddingProvider:
    """Request IU vectors and validate them before the runtime stores the projection."""

    def __init__(self, client) -> None:
        """Reuse an injected client so the worker controls timeouts and request retries."""
        self.client = client

    async def embed(self, texts: list[str]) -> list[list[float]]:
        """Return complete, ordered, finite vectors normalized to unit length."""
        if not texts: return []
        response = await self.client.embeddings.create(model=PROFILE_EMBED_MODEL_NAME, input=texts, encoding_format="float")
        # We restore input order and reject missing/duplicate rows before pairing
        # a returned vector with a canonical profile entry.
        rows = sorted(response.data, key=lambda row: row.index)
        if [row.index for row in rows] != list(range(len(texts))):
            raise ValueError("IU returned an incomplete or duplicate embedding batch.")
        vectors = []
        for row in rows:
            vector = [float(value) for value in row.embedding]
            if len(vector) != PROFILE_EMBED_DIM or not all(math.isfinite(value) for value in vector):
                raise ValueError(f"IU must return {PROFILE_EMBED_DIM} finite values per profile embedding.")
            # We normalize explicitly so the stored index has one consistent
            # convention even when the serving endpoint's defaults change.
            norm = math.sqrt(sum(value * value for value in vector))
            if not math.isfinite(norm) or norm == 0: raise ValueError("IU returned an invalid zero/non-finite embedding.")
            vectors.append([value / norm for value in vector])
        return vectors
