from django.test import TestCase
from django.db import IntegrityError, transaction
from backend.db_routers import VectorDBRouter
from chat_app.models import ProfileEntry
from .models import ProfileEntryEmbedding, RAGInstructionChunkEmbedding

# Create your tests here.


class ProfileEmbeddingSchemaTests(TestCase):
    databases = {"default", "vector"}

    def values(self, **changes):
        values = dict(profile_id=1, entry_id=1, entry_revision=1, tags=["work"], index_version="embeddinggemma-v1",
                      input_text="Was a teacher.", input_hash="b" * 64, embedding=[0.1] * 768)
        values.update(changes)
        return values

    def test_routing_keeps_canonical_entries_and_embeddings_in_separate_databases(self) -> None:
        router = VectorDBRouter()
        self.assertIsNone(router.db_for_write(ProfileEntry))
        self.assertEqual(router.db_for_write(ProfileEntryEmbedding), "vector")
        self.assertFalse(router.allow_migrate("default", "rag_vectorstore"))
        self.assertFalse(router.allow_migrate("vector", "chat_app"))
        self.assertEqual(RAGInstructionChunkEmbedding._meta.get_field("embedding").dimensions, 384)

    def test_profile_vector_round_trip_and_index_versions(self) -> None:
        row = ProfileEntryEmbedding.objects.create(**self.values())
        row.refresh_from_db()
        self.assertEqual(row._state.db, "vector")
        self.assertEqual(len(row.embedding), 768)
        self.assertEqual(row.embedding_model, "embeddinggemma-300m")
        self.assertEqual(row.input_text, "Was a teacher.")
        with self.assertRaises(IntegrityError), transaction.atomic(using="vector"):
            ProfileEntryEmbedding.objects.create(**self.values())
        ProfileEntryEmbedding.objects.create(**self.values(index_version="embeddinggemma-v2"))
        self.assertEqual(ProfileEntryEmbedding.objects.count(), 2)

    def test_incorrect_dimension_metadata_is_rejected(self) -> None:
        with self.assertRaises(IntegrityError), transaction.atomic(using="vector"):
            ProfileEntryEmbedding.objects.create(**self.values(embedding_dimensions=384))
