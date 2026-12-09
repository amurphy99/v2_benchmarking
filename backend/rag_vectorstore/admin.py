from django.contrib import admin

# Register your models here.
from .models import ProfileEntryEmbedding


@admin.register(ProfileEntryEmbedding)
class ProfileEntryEmbeddingAdmin(admin.ModelAdmin):
    list_display = ("id", "profile_id", "entry_id", "entry_revision", "index_version", "last_indexed_at")
    list_filter  = ("index_version", "embedding_model")

    def get_readonly_fields(self, request, obj=None):
        return tuple(field.name for field in self.model._meta.fields)

    def has_add_permission(self, request): return False
    def has_change_permission(self, request, obj=None): return False
    def has_delete_permission(self, request, obj=None): return False
