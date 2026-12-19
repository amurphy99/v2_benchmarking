"""
DRF serializers for profiles, settings, chat sessions, and admin account tools.
--------------------------------------------------------------------------------
`backend.chat_app.api.serializers`

Field names follow the model fields, including the few camelCase ones (such as
`UserSettings.modelChoice`); `frontend/src/api/models.ts` mirrors them exactly.
Accounts are created only by staff (`AdminCreateAccountSerializer`); there is no
public signup.

"""
from rest_framework            import serializers
from rest_framework.exceptions import PermissionDenied
from ..models import (ChatSession, SessionAudio, ChatMessage, ChatBiomarkerScore, ChatWord, Account, Profile, Access, UserSettings, Reminder, Goal, 
                      AlbumImage, RAGInstructions, ProfileEntry, ProfileEvidence, ProfilingJob)
from ..services.activity_services.profile_schema import PROFILE_TAG_CHOICES
from ..services.activity_services.schema import (StateDefinition, validate_variable_values,
    normalize_saved_definition, normalize_saved_values, normalize_saved_publication)
from ..services.activity_services.activity_definitions import create_instruction, update_instruction, DefinitionConflict
from ..services.activity_services.composition import MAX_ACTIVITY_STATES
from ..models import Activity
from ..services.activity_services.activity_composer import save_activity
from ..services.activity_services.activity_state_specs import spec_is_current
from ..helpers.downloadHelpers import get_download_data

from django.conf                             import settings as django_settings
from django.contrib.auth                     import get_user_model
from django.contrib.auth.password_validation import validate_password as check_password_rules
from django.contrib.auth.validators          import UnicodeUsernameValidator
from django.db                               import transaction
from django.db                               import IntegrityError

# ================================================================================
# Profiles and Profile-related Data
# ================================================================================
class UserSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model  = UserSettings
        fields = ("patientViewOverall", "patientCanSchedule", "taskType", "taskSubtype", "modelChoice")
        
class ReminderSerializer(serializers.ModelSerializer):
    class Meta:
        model  = Reminder
        fields = ("id", "title", "notes", "start", "end", "startTime", "endTime", "daysOfWeek")
        read_only_fields = ("id",)
        
class GoalSerializer(serializers.ModelSerializer):
    current   = serializers.IntegerField(read_only=True)
    remaining = serializers.IntegerField(read_only=True)
    class Meta:
        model  = Goal
        fields = ("id", "target", "auto_renew", "period", "start_date", "start_dow", "current", "remaining")
        read_only_fields = ("id", "current", "remaining")

    def get_remaining(self, obj): return obj.remaining
    
class RAGInstructionsSerializer(serializers.ModelSerializer):
    """Expose drafts/publications while routing every write through revision checks."""

    expected_revision = serializers.IntegerField(write_only=True, required=False, min_value=1)
    name = serializers.RegexField(r"^[a-z][a-z0-9_]*$", max_length=100)
    instructions = serializers.CharField(max_length=30000)
    description = serializers.CharField(max_length=2000)
    instruction_order = serializers.IntegerField(min_value=1, required=False)

    class Meta:
        model  = RAGInstructions
        fields = ("id", "name", "instructions", "description", "activity", "instruction_order",
                  "revision", "draft_spec", "spec_revision", "variable_values", "compilation_status", "compilation_error",
                  "published_definition", "published_revision", "published_at", "expected_revision")
        read_only_fields = ("id", "activity", "revision", "spec_revision", "compilation_status", "compilation_error",
                            "published_definition", "published_revision", "published_at")

    def validate(self, attrs):
        """Validate generated/manual contracts with the same schema used by publication."""
        if self.instance:
            if "expected_revision" not in attrs:
                raise serializers.ValidationError({"expected_revision": "Reload this instruction and supply its revision."})
            if attrs.get("name", self.instance.name) != self.instance.name:
                raise serializers.ValidationError({"name": "The state identifier cannot be changed."})
        elif "draft_spec" in attrs:
            raise serializers.ValidationError("Create the instruction first, then review its generated specification.")
        if "draft_spec" in attrs:
            try:
                spec = StateDefinition.model_validate(attrs["draft_spec"])
                attrs["draft_spec"] = spec.model_dump()
            except ValueError as error:
                raise serializers.ValidationError({"draft_spec": str(error)}) from error
        if "variable_values" in attrs:
            try:
                validate_variable_values(attrs["variable_values"])
            except ValueError as error:
                raise serializers.ValidationError({"variable_values": str(error)}) from error
        return attrs

    def to_representation(self, instance):
        """Read existing definitions as plain text pairs without mutating a publication."""
        data = super().to_representation(instance)
        data["draft_spec"], data["variable_values"] = normalize_saved_definition(data["draft_spec"], data["variable_values"])
        data["published_definition"] = normalize_saved_publication(data["published_definition"])
        return data

    def create(self, validated_data):
        """Create a draft and queue compilation, leaving publication to the researcher."""
        validated_data.pop("expected_revision", None)
        try:
            return create_instruction(validated_data)
        except IntegrityError as error:
            raise serializers.ValidationError({"name": "A shared state with this identifier already exists."}) from error
        except ValueError as error:
            raise serializers.ValidationError(str(error)) from error

    def update(self, instance, validated_data):
        """Reject stale editors instead of silently overwriting another researcher's work."""
        expected = validated_data.pop("expected_revision")
        validated_data.pop("name", None)
        try:
            return update_instruction(instance.pk, validated_data, expected)
        except DefinitionConflict as error:
            raise InstructionRevisionConflict(str(error)) from error
        except ValueError as error:
            raise serializers.ValidationError(str(error)) from error


class InstructionRevisionConflict(serializers.ValidationError):
    """Return an explicit conflict status for concurrent authoring edits."""

    status_code = 409


class InstructionRevisionSerializer(serializers.Serializer):
    """Require the draft revision for compile, preview, and publish actions."""

    expected_revision = serializers.IntegerField(min_value=1)


class ActivityStateBindingSerializer(serializers.Serializer):
    """Expose an ordered reference to a shared state, never an editable copy of it."""

    id = serializers.IntegerField(min_value=1, required=False)
    instruction_id = serializers.IntegerField(min_value=1)
    key = serializers.RegexField(r"^[a-z][a-z0-9_]*$", max_length=100)
    enabled = serializers.BooleanField(default=True)
    variable_values = serializers.JSONField(default=dict)
    revision = serializers.IntegerField(read_only=True)
    draft_spec = serializers.JSONField(read_only=True)
    spec_current = serializers.SerializerMethodField()
    compilation_status = serializers.CharField(read_only=True)
    compilation_error = serializers.CharField(read_only=True)
    custom_spec = serializers.JSONField(required=False, allow_null=True, write_only=True)
    copy_from = serializers.IntegerField(min_value=1, required=False, write_only=True)

    def get_spec_current(self, instance):
        """Show researchers when values or published instructions outdate their goals."""
        return spec_is_current(instance)

    def validate_custom_spec(self, value):
        """Validate manual placement-specific goals with the shared specification schema."""
        if value is None:
            return None
        try:
            return StateDefinition.model_validate(value).model_dump()
        except ValueError as error:
            raise serializers.ValidationError(str(error)) from error

    def to_representation(self, instance):
        """Preserve older saved binding values as their literal text representation."""
        data = super().to_representation(instance)
        data["variable_values"] = normalize_saved_values(data["variable_values"])
        return data


class ActivitySerializer(serializers.ModelSerializer):
    """Save a complete ordered draft through the shared composition service."""

    name = serializers.RegexField(r"^[a-z][a-z0-9_]*$", max_length=100)
    title = serializers.CharField(max_length=200, allow_blank=True, required=False)
    description = serializers.CharField(max_length=4000, allow_blank=True, required=False)
    bindings = ActivityStateBindingSerializer(source="state_bindings", many=True, required=False)
    expected_revision = serializers.IntegerField(write_only=True, required=False, min_value=1)

    class Meta:
        model = Activity
        fields = ("id", "name", "title", "description", "variable_values", "bindings", "revision",
                  "published_revision", "published_definition", "published_at", "expected_revision")
        read_only_fields = ("id", "revision", "published_revision", "published_definition", "published_at")

    def validate(self, attrs):
        """Keep malformed drafts out of storage and require optimistic revisions on updates."""
        if self.instance and "expected_revision" not in attrs:
            raise serializers.ValidationError({"expected_revision": "Reload the activity and supply its revision."})
        if len(attrs.get("state_bindings", [])) > MAX_ACTIVITY_STATES:
            raise serializers.ValidationError({"bindings": f"Choose at most {MAX_ACTIVITY_STATES} states."})
        return attrs

    def to_representation(self, instance):
        """Return text values and normalized snapshots for existing activity drafts."""
        data = super().to_representation(instance)
        data["variable_values"] = normalize_saved_values(data["variable_values"])
        data["published_definition"] = normalize_saved_publication(data["published_definition"])
        return data

    def _save_draft(self, data, instance=None):
        """Translate nested serializer input into the transactional writer's shape."""
        expected = data.pop("expected_revision", None)
        if "state_bindings" in data:
            data["bindings"] = data.pop("state_bindings")
        try:
            return save_activity(data, activity_id=instance.pk if instance else None, expected_revision=expected)
        except IntegrityError as error:
            raise serializers.ValidationError({"name": "An activity with this identifier already exists."}) from error
        except DefinitionConflict as error:
            raise InstructionRevisionConflict(str(error)) from error
        except ValueError as error:
            raise serializers.ValidationError(str(error)) from error

    def create(self, validated_data):
        """Create a draft activity without affecting live selection."""
        return self._save_draft(validated_data)

    def update(self, instance, validated_data):
        """Replace draft bindings while preserving the last publication."""
        return self._save_draft(validated_data, instance)


class ActivityPublicationSerializer(InstructionRevisionSerializer):
    """Require the state revisions shown by the activity preview before publication."""

    source_revisions = serializers.DictField(child=serializers.IntegerField(min_value=1), allow_empty=False)
    
class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model  = get_user_model()
        fields = ("id", "username", "first_name", "last_name", "is_staff")
        read_only_fields = fields   # (all set by Django)

class AccountSerializer(serializers.ModelSerializer):
    user = UserSerializer(read_only=True)
    
    class Meta:
        model = Account
        fields = ("id", "user", "role")
        read_only_fields = fields
class ProfileSerializer(serializers.ModelSerializer):
    account   = AccountSerializer(read_only=True)
    settings  = UserSettingsSerializer(read_only=True, source="settings_user")
    goal      = GoalSerializer        (read_only=True)
    class Meta:
        model  = Profile
        fields = ("id", "account", "zipcode", "birthDate", "locationStatus", "timezone_name", "memory_revision", "save_audio_by_default", "settings", "goal")
        read_only_fields = ("id", "memory_revision", "save_audio_by_default")


# --------------------------------------------------------------------------------
# Admin Participant Settings
# --------------------------------------------------------------------------------
# Logins whose password startup reapplies from the server's .env on every run
def env_managed_usernames() -> frozenset[str]:
    usernames = (django_settings.ADMIN_USERNAME_0, django_settings.ADMIN_USERNAME_1, django_settings.DEMO_USERNAME_0, django_settings.BUDDY_USERNAME)
    return frozenset(username for username in usernames if username)


# One participant for the admin settings page: who they are, their chat activity, and the settings staff change
class AdminProfileSerializer(serializers.ModelSerializer):
    user              = UserSerializer(source="account.user", read_only=True)
    modelChoice       = serializers.ChoiceField(source="settings_user.modelChoice", choices=UserSettings.MODEL_CHOICES)
    chat_count        = serializers.IntegerField (read_only=True)               # Annotated by `AdminProfileViewSet` (demo sessions left out)
    last_chat_at      = serializers.DateTimeField(read_only=True)               # Start of the latest of those sessions (null without one)
    password          = serializers.CharField(write_only=True, required=False)  # New login password (staff only)
    password_from_env = serializers.SerializerMethodField()                     # Startup resets this login's password from the .env

    class Meta:
        model            = Profile
        fields           = ("id", "user", "save_audio_by_default", "language", "timezone_name", "modelChoice", "chat_count", "last_chat_at", "password", "password_from_env")
        read_only_fields = ("id",)

    # Whether the server's .env controls this participant's password
    def get_password_from_env(self, profile: Profile) -> bool:
        return profile.account.user.username in env_managed_usernames()

    # Only staff set passwords, and never one the server's .env controls
    def validate_password(self, password: str) -> str:
        if not self.context["request"].user.is_staff: raise PermissionDenied("Only staff can set passwords.")
        if self.get_password_from_env(self.instance): raise serializers.ValidationError("This password is set in the server's .env.")
        check_password_rules(password, user=self.instance.account.user)
        return password

    # Save the settings (on the profile and its settings row) and any new password together
    @transaction.atomic
    def update(self, profile: Profile, validated_data: dict[str, object]) -> Profile:
        # A PATCH may carry any setting alone, and carries a password only when one was typed
        password        = validated_data.pop("password", None)
        settings_fields = validated_data.pop("settings_user", {})
        for name, value in validated_data.items():  setattr(profile,               name, value)
        for name, value in settings_fields.items(): setattr(profile.settings_user, name, value)

        # Write only the columns that were sent (an empty `update_fields` skips that save)
        profile.save(update_fields=list(validated_data))
        profile.settings_user.save(update_fields=list(settings_fields))

        # Replace the login password last, inside the same transaction
        if password is not None:
            profile.account.user.set_password(password)
            profile.account.user.save(update_fields=["password"])
        return profile


# --------------------------------------------------------------------------------
# Admin Accounts
# --------------------------------------------------------------------------------
# New login created by staff: a participant (with their profile) or a caregiver
class AdminCreateAccountSerializer(serializers.Serializer):
    username   = serializers.CharField(max_length=150, validators=[UnicodeUsernameValidator()])
    password   = serializers.CharField(write_only=True)
    first_name = serializers.CharField(max_length=150)
    last_name  = serializers.CharField(max_length=150)
    role       = serializers.ChoiceField(choices=["patient", "caregiver"])

    # Refuse a username that is already taken
    def validate_username(self, username: str) -> str:
        if get_user_model().objects.filter(username=username).exists(): raise serializers.ValidationError("Username already exists.")
        return username

    # Apply the project's password rules (`AUTH_PASSWORD_VALIDATORS`)
    def validate_password(self, password: str) -> str:
        check_password_rules(password)
        return password

    # Create the login and its account (a participant also gets a profile, settings, and goal)
    @transaction.atomic
    def create(self, validated: dict[str, object]) -> Account:
        user = get_user_model().objects.create_user(
            username   = validated["username"  ],
            password   = validated["password"  ],
            first_name = validated["first_name"],
            last_name  = validated["last_name" ],
        )
        account = Account.objects.create(user=user, role=validated["role"])

        # New participants start on the model defaults (Smiley, recording off, English)
        if validated["role"] == "patient":
            profile = Profile.objects.create(account=account)
            UserSettings.objects.create(profile=profile)
            Goal        .objects.create(profile=profile)
        return account

    # Reply with the new account as the rest of the API shows it
    def to_representation(self, account: Account) -> dict[str, object]:
        return AccountSerializer(account).data


# One participant linked to a caregiver: their profile ID and who they are
class LinkedParticipantSerializer(serializers.ModelSerializer):
    user = UserSerializer(source="account.user", read_only=True)

    class Meta:
        model            = Profile
        fields           = ("id", "user")
        read_only_fields = fields


# One caregiver for the admin accounts page, with the participants linked to them
class AdminCaregiverSerializer(serializers.ModelSerializer):
    user            = UserSerializer(read_only=True)
    participants    = serializers.SerializerMethodField()
    participant_ids = serializers.PrimaryKeyRelatedField(many=True, write_only=True, queryset=Profile.objects.all())
    password        = serializers.CharField(write_only=True, required=False)  # New login password (sent only when one was typed)

    class Meta:
        model            = Account
        fields           = ("id", "user", "participants", "participant_ids", "password")
        read_only_fields = ("id",)

    # Apply the project's password rules (`AUTH_PASSWORD_VALIDATORS`)
    def validate_password(self, password: str) -> str:
        check_password_rules(password, user=self.instance.user)
        return password

    # Linked participants, oldest link first (the first one is what the caregiver pages show)
    def get_participants(self, account: Account) -> list[dict[str, object]]:
        links = sorted(account.account_access.all(), key=lambda access: access.id)
        return LinkedParticipantSerializer([access.profile for access in links], many=True).data

    # Replace the caregiver's links with exactly the participants sent, and any new password with them
    @transaction.atomic
    def update(self, account: Account, validated_data: dict[str, object]) -> Account:
        profiles = validated_data["participant_ids"]
        account.account_access.exclude(profile__in=profiles).delete()
        for profile in profiles: Access.objects.get_or_create(account=account, profile=profile)

        # A password is sent only when staff typed a new one
        if "password" in validated_data:
            account.user.set_password(validated_data["password"])
            account.user.save(update_fields=["password"])
        return account


# Who a profile is shared with (read-only; staff change links on the admin accounts page)
class AccessSerializer(serializers.ModelSerializer):
    account     = AccountSerializer(read_only=True)
    profile     = ProfileSerializer(read_only=True)

    class Meta:
        model   = Access
        fields  = ("id", "account", "profile")

# ================================================================================
# ChatSession Related Data
# ================================================================================
class AlbumImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = AlbumImage
        fields = ("id", "topic", "url", "photographer", "photographer_url")
        read_only_fields = fields

class ChatWordSerializer(serializers.ModelSerializer):
    class Meta:
        model  = ChatWord
        fields = ("id", "word", "start_ts", "end_ts", "index")
        read_only_fields = fields

class ChatMessageSerializer(serializers.ModelSerializer):
    words = ChatWordSerializer(many=True, read_only=True)
    class Meta:
        model  = ChatMessage
        fields = ("id", "role", "content", "ts", "start_ts", "end_ts", "words")
        read_only_fields = fields

class SessionAudioSerializer(serializers.ModelSerializer):
    class Meta:
        model  = SessionAudio
        fields = ("storage_backend", "started_at", "sample_rate", "channels", "bits_per_sample", "duration_seconds", "size_bytes", "sha256", "created_at")
        read_only_fields = fields

class BiomarkerSerializer(serializers.ModelSerializer):
    class Meta:
        model  = ChatBiomarkerScore
        fields = ("id", "score_type", "score", "ts", "message", "start_ts", "end_ts")
        read_only_fields = fields

class ChatSessionSerializer(serializers.ModelSerializer):
    profile        = ProfileSerializer    (           read_only=True)
    image          = AlbumImageSerializer (           read_only=True)
    messages       = ChatMessageSerializer(many=True, read_only=True)
    biomarkers     = BiomarkerSerializer  (many=True, read_only=True, source="biomarker_scores")
    start_ts       = serializers.SerializerMethodField()
    duration       = serializers.SerializerMethodField()
    average_scores = serializers.SerializerMethodField()
    audio          = SessionAudioSerializer(read_only=True)

    class Meta:
        model  = ChatSession
        fields = ("id", "profile", "source", "date", "is_active", "start_ts", "end_ts", "timezone_name", "timezone_assumed", "audio", "duration", "topics",
                  "sentiment", "emotion", "notes", "summary", "messages", "biomarkers", "average_scores", "taskType", "taskSubtype",
                  "image", "risk_level", "risk_quotes", "risk_reason")
        read_only_fields = fields # ToDo: "notes" shouldn't be read only...

    def get_start_ts      (self, obj): return obj.start_ts
    def get_duration      (self, obj): return obj.duration
    def get_average_scores(self, obj): return obj.average_scores


# ================================================================================
# Participant memories -- inspection only; trusted profiling code will own writes
# ================================================================================
class ProfileEvidenceSerializer(serializers.ModelSerializer):
    session = serializers.IntegerField(source="message.session_id", read_only=True)

    class Meta:
        model = ProfileEvidence
        fields = ("id", "entry", "message", "session", "source_job", "quote", "quote_start", "quote_end", "context_message_ids",
                  "tags", "speaker", "tone", "life_period", "is_active", "observed_at", "timezone_name", "timestamp_source",
                  "temporal_expression", "temporal_reference_at", "temporal_resolution", "created_at")
        read_only_fields = fields


class ProfileEntrySerializer(serializers.ModelSerializer):
    # Supplied together by ProfileEntryQuerySet.with_mention_stats(), avoiding per-entry queries.
    mention_count      = serializers.IntegerField(read_only=True)
    session_count      = serializers.IntegerField(read_only=True)
    first_mentioned_at = serializers.DateTimeField(read_only=True)
    last_mentioned_at  = serializers.DateTimeField(read_only=True)

    class Meta:
        model = ProfileEntry
        fields = ("id", "profile", "summary", "tags", "kind", "subject", "certainty", "status", "use_policy", "revision", "superseded_by",
                  "event_date_start", "event_date_end", "event_start_at", "event_end_at", "event_timezone", "date_precision", "event_status",
                  "recurrence_text", "is_favorite", "favorite_at", "last_used_at", "mention_count", "session_count", "first_mentioned_at",
                  "last_mentioned_at", "created_at", "updated_at")
        read_only_fields = fields


class ProfileEntryDetailSerializer(ProfileEntrySerializer):
    evidence = ProfileEvidenceSerializer(many=True, read_only=True)

    class Meta(ProfileEntrySerializer.Meta):
        fields = ProfileEntrySerializer.Meta.fields + ("evidence",)
        read_only_fields = fields


class ProfilingJobSerializer(serializers.ModelSerializer):
    profile = serializers.IntegerField(source="session.profile_id", read_only=True)

    class Meta:
        model = ProfilingJob
        # Reviewed transcript payloads stay in the staff-only Django admin, not list responses.
        fields = ("id", "session", "profile", "transcript_hash", "pipeline_version", "schema_version", "prompt_version", "model_name",
                  "timezone_name", "timezone_assumed", "base_profile_revision", "status", "stage", "attempt_count", "available_at",
                  "lease_expires_at", "started_at", "finished_at", "last_error", "created_at", "updated_at")
        read_only_fields = fields


class ProfileEntryFilterSerializer(serializers.Serializer):
    profile_id = serializers.IntegerField(min_value=1, required=False)
    tag        = serializers.ChoiceField(choices=PROFILE_TAG_CHOICES, required=False)
    status     = serializers.ChoiceField(choices=ProfileEntry.STATUS_CHOICES, required=False)


class ProfilingJobFilterSerializer(serializers.Serializer):
    session_id = serializers.IntegerField(min_value=1, required=False)
    status     = serializers.ChoiceField(choices=ProfilingJob.STATUS_CHOICES, required=False)

# ================================================================================
# Other Data
# ================================================================================
class DownloadDataSerializer(serializers.ModelSerializer):
    fileName = serializers.SerializerMethodField()
    fileContents = serializers.SerializerMethodField()
    
    class Meta:
        model = Profile
        fields = ("fileName", "fileContents")
    
    def get_fileName(self, obj: Profile):
        return f"{obj.account.user.first_name}_{obj.account.user.last_name}_data"
    
    def get_fileContents(self, obj):
        return get_download_data(obj)
