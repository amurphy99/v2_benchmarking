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
from ..models import ChatSession, SessionAudio, ChatMessage, ChatBiomarkerScore, ChatWord, Account, Profile, Access, UserSettings, Reminder, Goal, AlbumImage, RAGInstructions
from ..helpers.downloadHelpers import get_download_data
from  .mixins import is_researcher

from django.conf                             import settings as django_settings
from django.contrib.auth                     import get_user_model
from django.contrib.auth.password_validation import validate_password as check_password_rules
from django.contrib.auth.validators          import UnicodeUsernameValidator
from django.db                               import transaction

# ================================================================================
# Profiles and Profile-related Data
# ================================================================================
class UserSettingsSerializer(serializers.ModelSerializer):
    debug_mode = serializers.BooleanField(source="profile.debug_mode", read_only=True)  # The chat page opens in debug mode (only staff and caregivers set it)
    class Meta:
        model  = UserSettings
        fields = ("patientViewOverall", "patientCanSchedule", "taskType", "taskSubtype", "modelChoice", "debug_mode")
        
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
    class Meta:
        model  = RAGInstructions
        fields = ("id", "name", "instructions", "description", "activity", "instruction_order")
        read_only_fields = ("id", "activity")
    
class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model  = get_user_model()
        fields = ("id", "username", "first_name", "last_name", "is_staff")
        read_only_fields = fields   # (all set by Django)

class AccountSerializer(serializers.ModelSerializer):
    user          = UserSerializer(read_only=True)
    study_account = serializers.SerializerMethodField()  # Its login opens only its study session (set by staff and researchers)

    class Meta:
        model = Account
        fields = ("id", "user", "role", "study_account")
        read_only_fields = fields

    # Whether the account's own profile is a study account (only a patient account has a profile)
    def get_study_account(self, account: Account) -> bool:
        return hasattr(account, "profile_account") and account.profile_account.study_account

class ProfileSerializer(serializers.ModelSerializer):
    account   = AccountSerializer(read_only=True)
    settings  = UserSettingsSerializer(read_only=True, source="settings_user")
    goal      = GoalSerializer        (read_only=True)
    class Meta:
        model  = Profile
        fields = ("id", "account", "zipcode", "birthDate", "locationStatus", "save_audio_by_default", "settings", "goal")
        read_only_fields = ("id", "save_audio_by_default")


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
        fields           = ("id", "user", "save_audio_by_default", "run_biomarkers", "run_post_chat_analysis", "debug_mode", "study_account", "language", "modelChoice", "chat_count", "last_chat_at", "password", "password_from_env")
        read_only_fields = ("id",)

    # Whether the server's .env controls this participant's password
    def get_password_from_env(self, profile: Profile) -> bool:
        return profile.account.user.username in env_managed_usernames()

    # Only staff and researchers change which accounts are study accounts (a caregiver's save may repeat the saved value)
    def validate_study_account(self, study_account: bool) -> bool:
        changed = (study_account != self.instance.study_account)
        if changed and (not is_researcher(self.context["request"].user)): raise PermissionDenied("Only staff and researchers can change a study account.")
        return study_account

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
# New login created by staff: a participant (with their profile), a caregiver, or a researcher
class AdminCreateAccountSerializer(serializers.Serializer):
    username   = serializers.CharField(max_length=150, validators=[UnicodeUsernameValidator()])
    password   = serializers.CharField(write_only=True)
    first_name = serializers.CharField(max_length=150)
    last_name  = serializers.CharField(max_length=150)
    role       = serializers.ChoiceField(choices=["patient", "caregiver", "researcher"])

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


# One caregiver or researcher for the admin accounts page, with the participants linked to them
class AdminCaregiverSerializer(serializers.ModelSerializer):
    user            = UserSerializer(read_only=True)
    participants    = serializers.SerializerMethodField()
    participant_ids = serializers.PrimaryKeyRelatedField(many=True, write_only=True, queryset=Profile.objects.all())
    password        = serializers.CharField(write_only=True, required=False)  # New login password (sent only when one was typed)

    class Meta:
        model            = Account
        fields           = ("id", "user", "role", "participants", "participant_ids", "password")
        read_only_fields = ("id", "role")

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
        fields = ("id", "role", "content", "ts", "start_ts", "end_ts", "timing", "source", "unsaid", "words")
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

# One chat as the chat lists carry it: everything but its transcript, scores, and recording
# (`message_count` is counted by the list's query, `ChatSessionViewSet`)
class ChatSessionSummarySerializer(serializers.ModelSerializer):
    profile        = ProfileSerializer   (read_only=True)
    image          = AlbumImageSerializer(read_only=True)
    start_ts       = serializers.SerializerMethodField()
    duration       = serializers.SerializerMethodField()
    average_scores = serializers.SerializerMethodField()
    message_count  = serializers.IntegerField(read_only=True)
    condition      = serializers.SerializerMethodField()
    variant        = serializers.SerializerMethodField()

    class Meta:
        model  = ChatSession
        fields = ("id", "profile", "source", "date", "is_active", "start_ts", "end_ts", "duration", "topics",
                  "sentiment", "emotion", "notes", "summary", "message_count", "average_scores", "taskType", "taskSubtype",
                  "image", "risk_level", "risk_quotes", "risk_reason", "chat_type", "condition", "variant", "debug_mode")
        read_only_fields = fields # ToDo: "notes" shouldn't be read only...

    def get_start_ts      (self, obj): return obj.start_ts
    def get_duration      (self, obj): return obj.duration
    def get_average_scores(self, obj): return obj.average_scores

    # A task chat's cue set and task content, from its run ("" for a chat without one)
    def get_condition(self, obj: ChatSession) -> str: return "" if (obj.run_or_none is None) else obj.run.condition
    def get_variant  (self, obj: ChatSession) -> str: return "" if (obj.run_or_none is None) else obj.run.variant

# One chat in full: its summary, its starting setup, and its transcript, scores, and recording
class ChatSessionSerializer(ChatSessionSummarySerializer):
    messages      = ChatMessageSerializer (many=True, read_only=True)
    biomarkers    = BiomarkerSerializer   (many=True, read_only=True, source="biomarker_scores")
    audio         = SessionAudioSerializer(read_only=True)
    message_count = serializers.SerializerMethodField()
    avatar        = serializers.SerializerMethodField()
    subtitles     = serializers.SerializerMethodField()
    language      = serializers.SerializerMethodField()

    class Meta(ChatSessionSummarySerializer.Meta):
        fields           = (*ChatSessionSummarySerializer.Meta.fields, "avatar", "subtitles", "language", "audio", "messages", "biomarkers")
        read_only_fields = fields

    # Counted from the messages loaded for its transcript (single-chat queries prefetch them)
    def get_message_count(self, obj: ChatSession) -> int: return len(obj.messages.all())

    # A task chat's starting setup, from its run ("" or None when it has none, or didn't record it)
    def get_avatar   (self, obj: ChatSession) -> str:         return "" if (obj.run_or_none is None) else obj.run.avatar
    def get_subtitles(self, obj: ChatSession) -> bool | None: return None if (obj.run_or_none is None) else obj.run.subtitles
    def get_language (self, obj: ChatSession) -> str:         return "" if (obj.run_or_none is None) else obj.run.language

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
