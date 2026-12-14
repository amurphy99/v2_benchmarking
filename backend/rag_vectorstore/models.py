from django.db import models
from django.contrib.postgres.fields import ArrayField
from django.contrib.postgres.indexes import GinIndex
from django.utils import timezone
from pgvector.django import VectorField
from chat_app.services.activity_services.profile_schema import PROFILE_TAG_CHOICES, PROFILE_TAGS, SHA256_VALIDATOR, validate_profile_tags
from .config import EMBED_DIM, PROFILE_EMBED_DIM, PROFILE_EMBED_MODEL_NAME


class RAGInstructionChunkEmbedding(models.Model):
    """
    One row per *chunk* of a RAGInstructions record.
    """

    # ID of the RAGInstructions row in the main Chat DB
    instruction_id = models.IntegerField(db_index=True)

    # db_index to create a non-unique index for faster lookups
    activity_id = models.IntegerField(null=True, blank=True, db_index=True)
    name        = models.CharField(max_length=100, db_index=True)

    # Chunk info
    chunk_index = models.IntegerField()       # 0, 1, 2, ...
    content     = models.TextField()          # the original text of the chunk

    # The embedding dimension depends on the model used to generate it, it is 384 for minilm-l6-v2
    # we should probably read this from config or env variable later
    embedding = VectorField(dimensions=EMBED_DIM)

    # Used for upsert / partial rebuild logic
    last_indexed_at = models.DateTimeField()

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        # One row per (instruction, chunk_index)
        constraints = [
            models.UniqueConstraint(
                fields=["instruction_id", "chunk_index"],
                name="unique_instruction_chunk",
            )
        ]

    def __str__(self) -> str:
        return f"RAGInstructionChunkEmbedding(instr={self.instruction_id}, chunk={self.chunk_index})"


class ProfileEntryEmbedding(models.Model):
    """Replaceable search projection of a canonical chat_app.ProfileEntry."""
    # Scalar IDs only: Django cannot enforce foreign keys across the two databases.
    profile_id     = models.PositiveBigIntegerField(db_index=True)
    entry_id       = models.PositiveBigIntegerField(db_index=True)
    entry_revision = models.PositiveIntegerField()
    tags           = ArrayField(models.CharField(max_length=32, choices=PROFILE_TAG_CHOICES), validators=[validate_profile_tags])

    index_version        = models.CharField(max_length=64) # Identifies model, prefixes, normalization, and text template together
    embedding_model      = models.CharField(max_length=128, default=PROFILE_EMBED_MODEL_NAME)
    embedding_dimensions = models.PositiveSmallIntegerField(default=PROFILE_EMBED_DIM)
    embedding_config     = models.JSONField(default=dict, blank=True)
    input_text           = models.TextField() # Exact text submitted to the embedding endpoint, including any client-added prefix
    input_hash           = models.CharField(max_length=64, validators=[SHA256_VALIDATOR])
    embedding            = VectorField(dimensions=PROFILE_EMBED_DIM)
    last_indexed_at      = models.DateTimeField(default=timezone.now)
    created_at           = models.DateTimeField(auto_now_add=True)
    updated_at           = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=["profile_id", "index_version"], name="profile_vector_owner_idx"),
            GinIndex(fields=["tags"], name="profile_vector_tags_idx"),
        ]
        constraints = [
            models.UniqueConstraint(fields=["entry_id", "index_version"], name="unique_profile_entry_index"),
            models.CheckConstraint(check=models.Q(profile_id__gte=1, entry_id__gte=1, entry_revision__gte=1), name="profile_vector_ids_valid"),
            models.CheckConstraint(check=models.Q(embedding_dimensions=PROFILE_EMBED_DIM), name="profile_vector_dim_valid"),
            models.CheckConstraint(check=models.Q(tags__len__gte=1) & models.Q(tags__contained_by=list(PROFILE_TAGS)), name="profile_vector_tags_valid"),
        ]

    def __str__(self): return f"ProfileEntryEmbedding(entry={self.entry_id}, index={self.index_version})"
