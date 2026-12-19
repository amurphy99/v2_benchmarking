"""
Postgres Database Schema
--------------------------------------------------------------------------------
`backend.chat_app.models`

TODO: Add a field to the ChatMessage model for the "source." This field should 
      represent how the message was created (LLM, repeated message, admin user,
      opening greeting, etc.).

"""
from django.db        import models
from django.db.models import UniqueConstraint, Q, Avg, Min, Max, Count, F
from django.conf      import settings
from django.utils     import timezone
from django.core.exceptions import ValidationError
from django.contrib.postgres.indexes import GinIndex
from django.contrib.postgres.fields import ArrayField
from rest_framework.exceptions import NotFound

from .services.activity_services.profile_schema import PROFILE_TAG_CHOICES, PROFILE_TAGS, SHA256_VALIDATOR, validate_profile_tags, validate_timezone_name
from .services.activity_services.schema import COMPILATION_CHOICES, COMPILER_VERSION

from datetime import date, timedelta

# Arguments that get reused
init_args    = dict(null=True, blank=True)
DAYS_OF_WEEK = ((0, 'Monday'), (1, 'Tuesday'), (2, 'Wednesday'), (3, 'Thursday'), (4, 'Friday'), (5, 'Saturday'), (6, 'Sunday'),)

# ================================================================================
# Non-Chat Models
# ================================================================================
class Account(models.Model):
    ROLE_CHOICES = [("patient", "Patient"), ("caregiver", "Caregiver"), ("family", "Family"), ("physician", "Physician"), ("other", "Other")]
    user        = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="account_user")
    role        = models.CharField(max_length=32, choices=ROLE_CHOICES, **init_args)

    def __str__(self): return f"Account for {self.user.username}"

class Profile(models.Model):
    # Chat languages as BCP-47 tags (`LANGUAGE_CHOICES` in `frontend/src/api/models.ts` copies these)
    LANGUAGE_CHOICES = [
        ("en-US", "English (US)"         ), ("en-GB", "English (UK)"         ),
        ("de-DE", "German"               ), ("el-GR", "Greek"                ),
        ("es-ES", "Spanish (Spain)"      ), ("es-MX", "Spanish (Mexico)"     ),
        ("fr-FR", "French"               ), ("it-IT", "Italian"              ),
        ("nl-NL", "Dutch"                ), ("pl-PL", "Polish"               ),
        ("pt-PT", "Portuguese (Portugal)"), ("pt-BR", "Portuguese (Brazil)"  ),
        ("tr-TR", "Turkish"              ), ("ru-RU", "Russian"              ),
        ("ar-SA", "Arabic"               ), ("hi-IN", "Hindi"                ),
        ("ja-JP", "Japanese"             ), ("ko-KR", "Korean"               ),
        ("zh-CN", "Chinese (Simplified)" ), ("zh-TW", "Chinese (Traditional)"),
    ]

    account               = models.OneToOneField(Account, on_delete=models.CASCADE, related_name="profile_account")
    zipcode               = models.CharField(max_length=10, **init_args)
    birthDate             = models.DateField(**init_args)
    locationStatus        = models.CharField(max_length=100, **init_args)
    save_audio_by_default = models.BooleanField(default=False)

    # TODO: Will select the chat's STT, LLM, and TTS language; nothing reads it yet
    language = models.CharField(max_length=16, choices=LANGUAGE_CHOICES, default="en-US")

    # Unknown until configured; language and ZIP code do not establish a timezone.
    timezone_name   = models.CharField(max_length=64, blank=True, default="", validators=[validate_timezone_name])
    memory_revision = models.PositiveBigIntegerField(default=0) # Future profile commits increment this for concurrency checks

    def __str__(self): return f"Profile for {self.account.user.username}"

# One caregiver's link to one participant (a caregiver may hold several)
class Access(models.Model):
    PERMISSIONS_CHOICES = [("Full", "full"), ("View", "view")]
    account     = models.ForeignKey(Account, on_delete=models.CASCADE, related_name="account_access")
    profile     = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="profile_access")
    permissions = models.CharField(max_length=100, choices=PERMISSIONS_CHOICES, default="full", **init_args)

    class Meta:
        constraints = [UniqueConstraint(fields=["account", "profile"], name="unique_access_per_account_profile")]

    def __str__(self): return f"{self.account.user.username} has {self.permissions} permissions for {self.profile.account.user.username}'s profile"


class Reminder(models.Model):
    profile    = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="reminder_user")
    title      = models.CharField(max_length=100)
    notes      = models.TextField    (**init_args)
    start      = models.DateField(**init_args)
    end        = models.DateField(**init_args)
    startTime  = models.TimeField    (**init_args)
    endTime    = models.TimeField    (**init_args)
    daysOfWeek = ArrayField(models.IntegerField(**init_args), size=7, **init_args)
    
    def __str__(self): return f"Reminder {self.title}"


# ================================================================================
# AlbumImage 
# ================================================================================
# Every topic (from conversations) has one associated image, and every ChatSession has a main topic
class AlbumImage(models.Model):
    topic = models.CharField(max_length=100, unique=True)
    url = models.CharField(max_length=255)
    photographer = models.CharField(max_length=100)
    photographer_url = models.CharField(max_length=255)
    
# ================================================================================
# ChatSession 
# ================================================================================
# Only one ChatSession per user should be "active" at once
class ChatSession(models.Model):
    """
    TODO: overlapped speech needs to be handled (?)
    """
    # Sources are given on connection to the chat
    SOURCE_CHOICES = [
        # Real chat data
        ("webapp",  "WebApp" ), ("mobile",     "Mobile"    ),  # Web app frontend UI
        ("qtrobot", "QTRobot"), ("buddyrobot", "BuddyRobot"), ("reachyrobot", "Reachy Mini"),  # Access via physical robots

        # Seeded chat data
        ("demo",       "Demo"         ),  # Random demo data (hidden from admin views)
        ("analyzed",   "Analyzed Demo"),  # Fixed text-only fixtures with post-chat analysis
        ("transcript", "Transcript"   ),  # Real CSV/imported transcript with word-level timestamps
    ]

    # Levels of risk evaluated in the post-chat analysis
    RISK_LEVEL_CHOICES = [(0, "None"), (1, 'Low'), (2, 'Medium'), (3, 'High'), (4, 'Critical')]

    # --------------------------------------------------------------------------------
    # Initialized on chat creation
    # --------------------------------------------------------------------------------
    profile = models.ForeignKey   (Profile, on_delete=models.CASCADE, related_name="chat_sessions")
    source  = models.CharField    (max_length=32, choices=SOURCE_CHOICES, default="webapp")
    date    = models.DateTimeField(auto_now_add=True)

    # Chat type that ran, its cue set, and its task content (names in `websocket/harnesses/`)
    # ("" when the chat type has none, and on sessions from before chat types were recorded)
    chat_type = models.CharField(max_length=32, blank=True, default="")
    condition = models.CharField(max_length=32, blank=True, default="")
    variant   = models.CharField(max_length=32, blank=True, default="")

    # Frozen by session/profiling code once temporal context is available.
    timezone_name    = models.CharField(max_length=64, blank=True, default="", validators=[validate_timezone_name])
    timezone_assumed = models.BooleanField(default=False)

    # TODO: Future field for what LLM version was used
    llmVersion = models.CharField(max_length=255, default="phi3_finetuned")

    # Flexible field -- would be used for clinicians or users to save notes about chats
    notes = models.TextField(**init_args)

    # --------------------------------------------------------------------------------
    # Updated on chat end
    # --------------------------------------------------------------------------------
    # TODO: `start_ts`, `end_ts`, and `duration` should all be defined once upon chat 
    #       end, or as properties...
    is_active  = models.BooleanField (default=True)
    end_ts          = models.DateTimeField(**init_args)                  # `start_ts` is a property defined elsewhere
    # These are filled out based on the user's current settings at the time the chat ends
    taskType    = models.CharField(**init_args, max_length=255, default="chat")
    taskSubtype = models.CharField(**init_args, max_length=255, default="N/A")

    # Based on the first listed topic
    image = models.ForeignKey(AlbumImage, on_delete=models.SET_NULL, null=True)

    # --------------------------------------------------------------------------------
    # Post-chat analysis filled out when chats are completed
    # --------------------------------------------------------------------------------
    # Summary & Topics (stage 1 of post-chat analysis)
    summary   = models.TextField(**init_args)
    topics    = ArrayField(models.CharField(max_length=100), **init_args)

    # Sentiment & Emotion (stage 2 of post-chat analysis)
    sentiment = models.CharField(**init_args, max_length=255, default="N/A")
    emotion   = models.CharField(**init_args, max_length=255, default="N/A")

    # Risk Alerts (stage 3 of post-chat analysis)
    risk_level  = models.SmallIntegerField(**init_args, choices=RISK_LEVEL_CHOICES)
    risk_quotes = ArrayField(models.CharField(max_length=255), **init_args)
    risk_reason = models.TextField(**init_args)

    # --------------------------------------------------------------------------------
    # Properties
    # --------------------------------------------------------------------------------
    # TODO: We only really need to define this once?
    @property
    def start_ts(self):
        """Returns the earliest timestamp from related biomarker scores or messages"""
        biomarker_ts = self.biomarker_scores.aggregate(min_ts=Min("ts"))["min_ts"]
        message_ts   = self.messages        .aggregate(min_ts=Min("ts"))["min_ts"]
        timestamps   = [ts for ts in [biomarker_ts, message_ts] if ts is not None]
        return min(timestamps) if timestamps else None
    
    @property
    def duration(self):
        start = self.start_ts
        if not start: return 0

        end = self.end_ts or timezone.now()
        return (end - start).total_seconds()
    
    @property
    def average_scores(self) -> dict[str, float]:
        """ Returns {'prosody': 0.71, 'pragmatic': 0.42, ...} (missing biomarkers are omitted) """
        qs = (self.biomarker_scores.values("score_type").annotate(avg=Avg("score")))
        return {row["score_type"]: row["avg"] for row in qs}
    
    class Meta:
        constraints = [UniqueConstraint(fields=["profile"], condition=Q(is_active=True), name="unique_active_session_per_profile",),] # One active session per profile
        ordering    = ["-date", "id"]

    def __str__(self): return f"Session {self.id} ({self.profile} | {self.date.strftime('%Y-%m-%d')})"

# ================================================================================
# SessionAudio -- storage metadata for one ChatSession recording
# ================================================================================
class SessionAudio(models.Model):
    STORAGE_CHOICES = [("local", "Local"), ("gcs", "Google Cloud Storage")]  # Supported recording object stores

    session          = models.OneToOneField(ChatSession, on_delete=models.CASCADE, related_name="audio")
    storage_backend  = models.CharField(max_length=16, choices=STORAGE_CHOICES)
    object_key       = models.CharField(max_length=500)
    started_at       = models.DateTimeField            (**init_args)
    sample_rate      = models.PositiveIntegerField     (**init_args)
    channels         = models.PositiveSmallIntegerField(**init_args)
    bits_per_sample  = models.PositiveSmallIntegerField(**init_args)
    duration_seconds = models.FloatField               (**init_args)
    size_bytes       = models.BigIntegerField          (**init_args)
    sha256           = models.CharField(max_length=64,  **init_args)
    created_at       = models.DateTimeField(auto_now_add=True)

    def __str__(self): return f"Audio for ChatSession {self.session_id}"

# ================================================================================
# ChatMessage -- an array of these is assigned to each ChatSession
# ================================================================================
class ChatMessage(models.Model):
    """
    `ts` records when the database message was created. `start_ts` and `end_ts`
    describe when the message was "audibly spoken" whenever that information is
    available. 
    * For user messages, those come from the min/max values of associated word timestamps
    * For assistant messages, we depend on the frontends to report when TTS started/finished
    """
    # Speaker
    ROLE_CHOICES   = [("user", "User"), ("assistant", "Assistant")]

    # If from the assistant, how was the message sent? (e.g. were admin controls used to sent it?)
    #SOURCE_CHOICES = [("llm", "LLM"), ("admin", "Admin"), ("other", "Other")]
    
    session   = models.ForeignKey(ChatSession, on_delete=models.CASCADE, related_name="messages")
    role      = models.CharField(max_length=32, choices=ROLE_CHOICES)
    content   = models.TextField()
    ts        = models.DateTimeField(auto_now_add=True)
    source    = models.CharField(max_length=128, default="") # TODO: For now, not going to constrain this by a choice

    # Utterance start and end timestamps (see docstring for more)
    start_ts = models.DateTimeField(**init_args)
    end_ts   = models.DateTimeField(**init_args)

    class Meta:
        ordering = ["ts", "id"]
        indexes  = [models.Index(fields=['session', 'ts'])]
    
    def __str__(self): return f"{self.role}: {self.content}"

# ================================================================================
# ReplyNowEvent -- one received `reply_now` WebSocket command
# ================================================================================
class ReplyNowEvent(models.Model):
    """
    Audit record created when the backend receives a `reply_now` command.

    Timestamp handling:
    * `received_at` is captured at the WebSocket boundary; 
    * `created_at` records when the audit row reached the database.
    """
    ORIGIN_CHOICES = [
        ("primary_client", "Primary Client"),
        ("admin_listener", "Admin Listener"),
    ]

    # Fields
    session       = models.ForeignKey(ChatSession, on_delete=models.CASCADE, related_name="reply_now_events")
    origin        = models.CharField(max_length=32, choices=ORIGIN_CHOICES)
    received_at   = models.DateTimeField(db_index=True)
    created_at    = models.DateTimeField(auto_now_add=True)
    response_mode = models.CharField(max_length=16)

    command_id   = models.CharField(max_length=128, **init_args)
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, related_name="reply_now_events", **init_args)

    class Meta:
        ordering = ["received_at", "id"]
        indexes  = [models.Index(fields=["session", "received_at"])]

    def __str__(self):
        return f"reply_now for ChatSession {self.session_id} at {self.received_at}"

# ================================================================================
# ChatWord -- word-level STT timestamps associated with a ChatMessage
# ================================================================================
class ChatWord(models.Model):
    """
    TODO: Should the timestamps be float durations from start instead? That would probably help a lot with storage...
    """
    message  = models.ForeignKey(ChatMessage, on_delete=models.CASCADE, related_name="words")
    word       = models.CharField(max_length=64)          # Spoken word
    start_ts   = models.DateTimeField()                   # Start timestamp of the word
    end_ts     = models.DateTimeField()                   # End timestamp of the word
    index      = models.PositiveSmallIntegerField()       # 0-based position within the utterance
    confidence = models.FloatField(null=True, blank=True) # ASR confidence in the word (optional)

    class Meta:
        ordering = ["message", "index"]
        indexes  = [models.Index(fields=["message", "index"])]

    def __str__(self): return f"{self.index}: {self.word} ({self.start_ts} - {self.end_ts})"


# ================================================================================
# Participant memories -- canonical records in the main database
# ================================================================================
class ProfilingJob(models.Model):
    """One versioned transcript-processing run; the worker is implemented separately."""
    STATUS_CHOICES = [(value, value.title()) for value in ("queued", "running", "retry", "succeeded", "failed", "superseded")]
    STAGE_CHOICES  = [(value, value.title()) for value in ("extraction", "review", "reconciliation", "embedding", "complete")]

    session         = models.ForeignKey(ChatSession, on_delete=models.CASCADE, related_name="profiling_jobs")
    transcript_hash = models.CharField(max_length=64, validators=[SHA256_VALIDATOR])
    pipeline_version = models.CharField(max_length=64) # Changes when the extraction/review configuration changes
    schema_version   = models.CharField(max_length=32)
    prompt_version   = models.CharField(max_length=64)
    model_name       = models.CharField(max_length=128)

    # Preserve the time context used for this run, including any study-default assumption.
    timezone_name         = models.CharField(max_length=64, validators=[validate_timezone_name])
    timezone_assumed      = models.BooleanField(default=False)
    base_profile_revision = models.PositiveBigIntegerField(default=0)

    status           = models.CharField(max_length=16, choices=STATUS_CHOICES, default="queued")
    stage            = models.CharField(max_length=16, choices=STAGE_CHOICES, default="extraction")
    attempt_count    = models.PositiveIntegerField(default=0)
    available_at     = models.DateTimeField(default=timezone.now)
    lease_token      = models.UUIDField(**init_args)
    lease_expires_at = models.DateTimeField(**init_args)
    started_at       = models.DateTimeField(**init_args)
    finished_at      = models.DateTimeField(**init_args)
    last_error       = models.TextField(blank=True, default="")
    reviewed_result  = models.JSONField(default=dict, blank=True) # Checkpoint so embedding retries do not repeat LLM extraction
    created_at       = models.DateTimeField(auto_now_add=True)
    updated_at       = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at", "id"]
        indexes  = [models.Index(fields=["status", "available_at"], name="profiling_ready_idx")]
        constraints = [
            UniqueConstraint(fields=["session", "transcript_hash", "pipeline_version"], name="unique_profiling_run"),
            models.CheckConstraint(check=Q(status__in=["queued", "running", "retry", "succeeded", "failed", "superseded"]), name="profiling_status_valid"),
            models.CheckConstraint(check=Q(stage__in=["extraction", "review", "reconciliation", "embedding", "complete"]), name="profiling_stage_valid"),
        ]

    def __str__(self): return f"ProfilingJob(session={self.session_id}, {self.status}/{self.stage})"


class ProfileEntryQuerySet(models.QuerySet):
    # Count participant messages, not quote spans or model-generated facts.
    def with_mention_stats(self):
        """Attach counts and observation dates derived from active participant evidence."""
        mentions = Q(evidence__is_active=True, evidence__speaker="participant")
        return self.annotate(
            mention_count      = Count("evidence__message", filter=mentions, distinct=True),
            session_count      = Count("evidence__message__session", filter=mentions, distinct=True),
            first_mentioned_at = Min("evidence__observed_at", filter=mentions),
            last_mentioned_at  = Max("evidence__observed_at", filter=mentions),
        )


class ProfileEntry(models.Model):
    """One useful participant memory, supported by separately retained transcript evidence."""
    KIND_CHOICES = [(value, value.title()) for value in ("fact", "preference", "story", "routine", "event", "rapport", "avoidance")]
    STATUS_CHOICES = [(value, value.title()) for value in ("active", "disputed", "superseded")]
    CERTAINTY_CHOICES = [("reported", "Reported"), ("uncertain", "Uncertain")]
    USE_POLICY_CHOICES = [("normal", "Normal"), ("participant_initiated_only", "Only when participant raises it"), ("excluded", "Do not use")]
    DATE_PRECISION_CHOICES = [(value, value.title()) for value in ("unknown", "day", "range", "month", "year", "time", "recurring")]
    EVENT_STATUS_CHOICES = [(value, value.title()) for value in ("unknown", "planned", "completed", "cancelled")]

    profile    = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="profile_entries")
    summary    = models.TextField() # Self-contained normalized text; source wording lives in ProfileEvidence
    tags       = ArrayField(models.CharField(max_length=32, choices=PROFILE_TAG_CHOICES), validators=[validate_profile_tags])
    kind       = models.CharField(max_length=16, choices=KIND_CHOICES)
    subject    = models.CharField(max_length=255, blank=True, default="") # E.g. participant, granddaughter, or robot
    certainty  = models.CharField(max_length=16, choices=CERTAINTY_CHOICES, default="reported")
    status     = models.CharField(max_length=16, choices=STATUS_CHOICES, default="active")
    use_policy = models.CharField(max_length=32, choices=USE_POLICY_CHOICES, default="normal")
    revision   = models.PositiveIntegerField(default=1)
    superseded_by = models.ForeignKey("self", on_delete=models.SET_NULL, related_name="superseded_entries", **init_args)

    # Calendar dates stay separate from timed events; neither implies confirmed attendance.
    event_date_start = models.DateField(**init_args)
    event_date_end   = models.DateField(**init_args)
    event_start_at   = models.DateTimeField(**init_args)
    event_end_at     = models.DateTimeField(**init_args)
    event_timezone  = models.CharField(max_length=64, blank=True, default="", validators=[validate_timezone_name])
    date_precision  = models.CharField(max_length=16, choices=DATE_PRECISION_CHOICES, default="unknown")
    event_status    = models.CharField(max_length=16, choices=EVENT_STATUS_CHOICES, default="unknown")
    recurrence_text = models.TextField(blank=True, default="")

    is_favorite = models.BooleanField(default=False) # Explicit participant selection, never inferred from mention count
    favorite_at = models.DateTimeField(**init_args)
    last_used_at = models.DateTimeField(**init_args) # Conversational callback time; distinct from participant mentions
    created_at   = models.DateTimeField(auto_now_add=True)
    updated_at   = models.DateTimeField(auto_now=True)

    objects = ProfileEntryQuerySet.as_manager()

    class Meta:
        ordering = ["-updated_at", "id"]
        indexes = [
            models.Index(fields=["profile", "status"], name="profile_entry_owner_idx"),
            GinIndex(fields=["tags"], name="profile_entry_tags_idx"),
        ]
        constraints = [
            models.CheckConstraint(check=Q(tags__len__gte=1) & Q(tags__contained_by=list(PROFILE_TAGS)), name="profile_entry_tags_valid"),
            models.CheckConstraint(check=Q(revision__gte=1), name="profile_entry_revision_valid"),
            models.CheckConstraint(check=Q(event_date_end__isnull=True) | Q(event_date_start__isnull=False, event_date_end__gte=F("event_date_start")), name="profile_entry_date_order"),
            models.CheckConstraint(check=Q(event_end_at__isnull=True) | Q(event_start_at__isnull=False, event_end_at__gte=F("event_start_at")), name="profile_entry_time_order"),
            models.CheckConstraint(check=~Q(superseded_by=F("id")), name="profile_entry_no_self_replace"),
        ]

    def clean(self):
        """Check replacement ownership and the event's timezone-aware date/time bounds."""
        super().clean()
        if self.superseded_by_id and self.superseded_by.profile_id != self.profile_id:
            raise ValidationError({"superseded_by": "A replacement must belong to the same participant."})
        if (self.event_start_at or self.event_date_start) and not self.event_timezone:
            raise ValidationError({"event_timezone": "An event date or time needs its source timezone."})
        if self.event_date_end and (not self.event_date_start or self.event_date_end < self.event_date_start):
            raise ValidationError({"event_date_end": "The end date must be on or after the start date."})
        for name in ("event_start_at", "event_end_at"):
            value = getattr(self, name)
            if value is not None and timezone.is_naive(value):
                raise ValidationError({name: "Use a timezone-aware timestamp."})
        if self.event_end_at and (not self.event_start_at or self.event_end_at < self.event_start_at):
            raise ValidationError({"event_end_at": "The end time must be on or after the start time."})

    def __str__(self): return f"ProfileEntry(profile={self.profile_id}, {self.summary[:80]})"


class ProfileEvidence(models.Model):
    """An exact user-message passage; assistant messages may provide context, not facts."""
    SPEAKER_CHOICES = [("participant", "Participant"), ("care_partner", "Care partner"), ("unknown", "Unknown")]
    TONE_CHOICES = [(value, value.title()) for value in ("positive", "neutral", "negative", "mixed", "unknown")]
    LIFE_PERIOD_CHOICES = [(value, value.replace("_", " ").title()) for value in ("childhood", "teens", "young_adult", "midlife", "recent", "mixed", "unknown")]
    TIMESTAMP_SOURCE_CHOICES = [("spoken", "Spoken time"), ("message_created", "Message creation time"), ("imported", "Original imported time")]

    entry      = models.ForeignKey(ProfileEntry, on_delete=models.CASCADE, related_name="evidence")
    message    = models.ForeignKey(ChatMessage, on_delete=models.CASCADE, related_name="profile_evidence")
    source_job = models.ForeignKey(ProfilingJob, on_delete=models.CASCADE, related_name="evidence")
    quote      = models.TextField()
    quote_start = models.PositiveIntegerField() # Python character offsets into the original message, end exclusive
    quote_end   = models.PositiveIntegerField()
    context_message_ids = ArrayField(models.PositiveBigIntegerField(), default=list, blank=True)

    # Per-observation labels preserve changing tone, life period, and tag classifications.
    tags        = ArrayField(models.CharField(max_length=32, choices=PROFILE_TAG_CHOICES), validators=[validate_profile_tags])
    speaker     = models.CharField(max_length=16, choices=SPEAKER_CHOICES, default="unknown")
    tone        = models.CharField(max_length=16, choices=TONE_CHOICES, default="unknown")
    life_period = models.CharField(max_length=16, choices=LIFE_PERIOD_CHOICES, default="unknown")
    is_active   = models.BooleanField(default=True) # Reprocessing retires obsolete observations without deleting their history
    observed_at = models.DateTimeField()
    timezone_name    = models.CharField(max_length=64, validators=[validate_timezone_name])
    timestamp_source = models.CharField(max_length=24, choices=TIMESTAMP_SOURCE_CHOICES, default="message_created")
    temporal_expression   = models.TextField(blank=True, default="")
    temporal_reference_at = models.DateTimeField(**init_args)
    temporal_resolution   = models.TextField(blank=True, default="") # Resolution basis or remaining ambiguity
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["observed_at", "id"]
        indexes = [GinIndex(fields=["tags"], name="profile_evidence_tags_idx")]
        constraints = [
            UniqueConstraint(fields=["entry", "message", "quote_start", "quote_end"], name="unique_profile_evidence_span"),
            models.CheckConstraint(check=Q(quote_end__gt=F("quote_start")), name="profile_evidence_span_valid"),
            models.CheckConstraint(check=Q(tags__len__gte=1) & Q(tags__contained_by=list(PROFILE_TAGS)), name="profile_evidence_tags_valid"),
        ]

    def clean(self):
        """Check that source messages, quotes, context, and timestamps belong together."""
        super().clean()
        if not (self.entry_id and self.message_id and self.source_job_id): return
        message, entry, job = self.message, self.entry, self.source_job
        errors = {}
        if entry.profile_id != message.session.profile_id:
            errors["message"] = "Evidence must belong to the entry's participant."
        if job.session_id != message.session_id:
            errors["source_job"] = "The profiling job must process this message's session."
        if message.role != "user":
            errors["message"] = "Participant evidence must reference a user message."
        if self.quote_start is not None and self.quote_end is not None:
            if not (0 <= self.quote_start < self.quote_end <= len(message.content)) or message.content[self.quote_start:self.quote_end] != self.quote:
                errors["quote"] = "The quote must match the exact character span in the message."
        context_ids = set(self.context_message_ids or [])
        if context_ids and ChatMessage.objects.filter(session_id=message.session_id, id__in=context_ids).count() != len(context_ids):
            errors["context_message_ids"] = "Context messages must belong to the same session."
        for name in ("observed_at", "temporal_reference_at"):
            value = getattr(self, name)
            if value is not None and timezone.is_naive(value): errors[name] = "Use a timezone-aware timestamp."
        if errors: raise ValidationError(errors)

    def __str__(self): return f"ProfileEvidence(entry={self.entry_id}, message={self.message_id})"

# ================================================================================
# ChatBiomarkerScore -- an array of these is assigned to each ChatSession
# ================================================================================
class ChatBiomarkerScore(models.Model):
    """
    Some biomarkers may be linked to messages/utterances directly while others are
    linked to timestamps (e.g., 5 seconds of audio).
    """
    BIOMARKER_CHOICES = [
        ("alteredgrammar", "AlteredGrammar"), ("anomia", "Anomia"), ("pragmatic", "PragmaticImpairment"),
        ("pronunciation", "Pronunciation"), ("prosody", "Prosody"), ("turntaking", "Turntaking"),
        ("perplexity", "PerplexityDifference")
    ]

    session    = models.ForeignKey(ChatSession,  on_delete=models.CASCADE,  related_name="biomarker_scores")

    # Nullable foreign to the specific utterance this score was calculated from
    message    = models.ForeignKey(ChatMessage,  on_delete=models.SET_NULL, related_name="biomarker_scores", **init_args)

    # Score information
    score_type = models.CharField (max_length=32, choices=BIOMARKER_CHOICES)
    score      = models.FloatField()
    ts         = models.DateTimeField(auto_now_add=True)
    
    # Time range of the audio/text window this score was derived from
    start_ts   = models.DateTimeField(**init_args)
    end_ts     = models.DateTimeField(**init_args)

    class Meta:
        ordering = ["ts", "score_type", "id"]

    def __str__(self): return f"{self.score_type:16}: {self.score:.4f}"














# ================================================================================
# One-to-one Models
# ================================================================================
class Goal(models.Model):
    PERIOD_NONE    = "N"   # no rollover
    PERIOD_WEEKLY  = "W"
    PERIOD_MONTHLY = "M"
    PERIOD_CHOICES = [(PERIOD_NONE, "None"), (PERIOD_WEEKLY, "Weekly"), (PERIOD_MONTHLY, "Monthly")]

    # Core fields
    profile     = models.OneToOneField(Profile, on_delete=models.CASCADE, related_name="goal")
    target      = models.PositiveIntegerField(default=5)
    auto_renew  = models.BooleanField(default=True)
    period      = models.CharField(max_length=1, choices=PERIOD_CHOICES, default=PERIOD_WEEKLY)
    start_date  = models.DateField(default=timezone.localdate)                      # anchor
    start_dow   = models.PositiveSmallIntegerField(default=0, choices=DAYS_OF_WEEK) # only used when period = WEEKLY

    # --------------------------------------------------------------------------------
    # Properties
    # --------------------------------------------------------------------------------
    # To calculate 'current', use the 'date' property of ChatSessions
    @property
    def current(self) -> int:
        start = self.current_period_start()
        return ChatSession.objects.filter(profile=self.profile, is_active=False, date__gte=start).count()
    
    @property
    def remaining(self) -> int: return max(0, self.target - self.current)

    # --------------------------------------------------------------------------------
    # Helper –- figure out current period window
    # --------------------------------------------------------------------------------
    def current_period_start(self) -> date:
        today = timezone.localdate()

        # Never roll over
        if not self.auto_renew or self.period == self.PERIOD_NONE: 
            return self.start_date

        # Find most recent "start_dow" not after today
        if self.period == self.PERIOD_WEEKLY:
            offset = (today.weekday() - self.start_dow) % 7
            return today - timedelta(days=offset)

        # Anchor on day-of-month from start_date (e.g. 15th)
        if self.period == self.PERIOD_MONTHLY: 
            anchor_dom = self.start_date.day
            # Roll back one month
            if today.day < anchor_dom: return (today.replace(day=1) - timedelta(days=1)).replace(day=anchor_dom)
            else:                      return  today.replace(day=anchor_dom)

    
    def __str__(self): return f"{self.profile.account.user.username}'s goal ({self.period})"
    
    class Meta:
        constraints = [models.UniqueConstraint(fields=["profile"], name="one_goal_per_profile")]


class UserSettings(models.Model):
    TASK_CHOICES = [("chat", "Chat"), ("chattopic", "ChatTopic"), ("chatimage", "ChatImage")]
    # Web avatars (`AVATAR_MODEL_CHOICES` in `frontend/src/api/models.ts` copies these)
    MODEL_CHOICES = [
        ("buddy", "Buddy"), ("qt", "QT"), ("smiley", "Smiley"), ("talkinghead", "TalkingHead"),
        ("temp1", "Temp 1"), ("temp2", "Temp 2"), ("temp3", "Temp 3"),  # Reserved for avatars still being built
    ]

    profile            = models.OneToOneField(Profile, on_delete=models.CASCADE, related_name="settings_user")
    patientViewOverall = models.BooleanField(default=True)
    patientCanSchedule = models.BooleanField(default=True)
    taskType           = models.CharField(max_length=32, choices=TASK_CHOICES, default="chat")
    taskSubtype        = models.CharField(max_length=32, default="N/A")
    modelChoice        = models.CharField(max_length=32, choices=MODEL_CHOICES, default="smiley")

    def __str__(self): return f"{self.profile.account.user.username}'s settings"

    class Meta:
        constraints = [models.UniqueConstraint(fields=["profile"], name="one_settings_per_profile")]
        
##### Helper functions

def get_account(user):
    '''
    Gets an Account based on the given user. 
    user: The user to get the Account for.
    '''
    try:
        account = Account.objects.get(user=user)
        return account
    except Account.DoesNotExist:
        raise NotFound("No matching Account for this user.")
    
def get_profile(user):
    '''
    Gets a profile based on the given user. Will first check if the given user is the owner of a Profile, then checks which Profile
    the user has access to. Each user only has access to one Profile.
    user: The user to get the profile for.
    '''
    account = get_account(user)
    try:
        return Profile.objects.get(account=account)
    except Profile.DoesNotExist:
        try:
            access = Access.objects.get(account=account)
            return access.profile
        except Access.DoesNotExist:
            raise NotFound("This Account does not have access to any Profiles.")

# ================================================================================
# Activities and RAG Instructions Models
# ================================================================================

class Activity(models.Model):
    name = models.CharField(max_length=100, unique=True)
    title = models.CharField(max_length=200, blank=True, default="")
    description = models.TextField(blank=True, default="")
    variable_values = models.JSONField(default=dict, blank=True)
    revision = models.PositiveIntegerField(default=1)
    published_definition = models.JSONField(default=dict, blank=True)
    published_revision = models.PositiveIntegerField(default=0)
    published_at = models.DateTimeField(null=True, blank=True)
    published_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="published_activities")

    def __str__(self):
        return self.name

class RAGInstructions(models.Model):
    activity = models.ForeignKey(
        "Activity",
        on_delete=models.CASCADE,
        related_name="rag_instructions",
        null=True, blank=True, 
    )
    name = models.CharField(max_length=100)
    instructions = models.TextField()
    description = models.TextField()
    instruction_order = models.PositiveIntegerField(default=1, db_index=True)

    # Researchers edit a draft; live chats read only its last published snapshot.
    revision = models.PositiveIntegerField(default=1)
    draft_spec = models.JSONField(default=dict, blank=True)
    spec_revision = models.PositiveIntegerField(default=0)
    variable_values = models.JSONField(default=dict, blank=True)
    compilation_status = models.CharField(max_length=24, choices=COMPILATION_CHOICES, default="not_requested")
    compilation_error = models.TextField(blank=True, default="")
    published_definition = models.JSONField(default=dict, blank=True)
    published_revision = models.PositiveIntegerField(default=0)
    published_at = models.DateTimeField(null=True, blank=True)
    published_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="published_activity_states")

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["name", "activity"],
                name="unique_rag_instruction_per_activity_name",
            ),
            models.UniqueConstraint(fields=["name"], condition=Q(activity__isnull=True), name="unique_library_state_name"),
        ]

    def __str__(self):
        activity_part = getattr(self.activity, "name", "NO_ACTIVITY")
        return f"GLOBAL / {activity_part} / {self.name}: {self.description}"


class ActivityStateBinding(models.Model):
    """Place a shared state in an activity without sharing its values or progress."""

    activity = models.ForeignKey(Activity, on_delete=models.CASCADE, related_name="state_bindings")
    instruction = models.ForeignKey(RAGInstructions, on_delete=models.PROTECT, related_name="activity_bindings")
    key = models.CharField(max_length=100)
    instruction_order = models.PositiveIntegerField(default=1)
    enabled = models.BooleanField(default=True)
    variable_values = models.JSONField(default=dict, blank=True)
    # Custom goals belong to this placement, not to the reusable instructions.
    revision = models.PositiveIntegerField(default=1)
    draft_spec = models.JSONField(default=dict, blank=True)
    spec_fingerprint = models.CharField(max_length=64, blank=True, default="")
    compilation_status = models.CharField(max_length=24, choices=COMPILATION_CHOICES, default="not_requested")
    compilation_error = models.TextField(blank=True, default="")

    class Meta:
        ordering = ("instruction_order", "id")
        constraints = [
            models.UniqueConstraint(fields=["activity", "key"], name="unique_activity_binding_key"),
            models.UniqueConstraint(fields=["activity", "instruction_order"], name="unique_activity_binding_order"),
        ]


class InstructionCompilationJob(models.Model):
    """Durable, revision-bound compiler work; leases reject abandoned or stale results."""

    instruction = models.ForeignKey(RAGInstructions, on_delete=models.CASCADE, related_name="compilation_jobs")
    binding = models.ForeignKey(ActivityStateBinding, null=True, blank=True, on_delete=models.CASCADE, related_name="compilation_jobs")
    source_revision = models.PositiveIntegerField()
    source = models.JSONField()
    compiler_version = models.CharField(max_length=64, default=COMPILER_VERSION)
    model_name = models.CharField(max_length=255, blank=True, default="")
    status = models.CharField(max_length=24, choices=COMPILATION_CHOICES, default="queued", db_index=True)
    attempt_count = models.PositiveIntegerField(default=0)
    available_at = models.DateTimeField(default=timezone.now, db_index=True)
    lease_token = models.CharField(max_length=36, blank=True, default="")
    lease_expires_at = models.DateTimeField(null=True, blank=True)
    error = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["instruction", "source_revision"], condition=Q(binding__isnull=True), name="unique_instruction_compilation_revision"),
            models.UniqueConstraint(fields=["binding", "source_revision"], name="unique_binding_compilation_revision"),
        ]

# ================================================================================
# LLMTurnLog -- logs raw LLM metadata per turn for the multi-agent activity chat
# ================================================================================
class LLMTurnLog(models.Model):
    """
    Stores per-turn LLM metadata for the multi-agent activity chat pipeline.
    """
    # Identifiers
    session     = models.ForeignKey(ChatSession, on_delete=models.CASCADE, related_name="llm_turn_logs", **init_args)
    user        = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, related_name="llm_turn_logs", **init_args)
    created_at  = models.DateTimeField(auto_now_add=True)

    # Turn-level metadata 
    activity_name               = models.CharField(max_length=100, **init_args)
    turn_index                  = models.PositiveIntegerField(**init_args)        # index of the turn within the session (starts at 0)
    user_text_length            = models.PositiveIntegerField(**init_args)        # character count of user input
    state_before                = models.CharField(max_length=100, **init_args)   # state at start of turn
    state_after                 = models.CharField(max_length=100, **init_args)   # state predicted at end of turn
    same_state_turn_count       = models.PositiveSmallIntegerField(**init_args)   # consecutive turns in same state
    forced_state_transition     = models.BooleanField(default=False)              # log if the state transition was forced (e.g., exceeded the max number of allowed turns in the same state)
    total_latency_ms            = models.PositiveIntegerField(**init_args)        # total latency of the turn

    # Per-agent data
    # Stores per-agent data as a JSON object, where each key corresponds to an agent and its value is a dictionary of agent-specific metadata.
    # This should allow for flexible logging, as we may need to change the data we log for each agent over time (e.g., adding new agents or changing the data we log for existing agents).
    agents_data = models.JSONField(default=dict)

    class Meta:
        ordering = ["created_at", "id"]
        indexes  = [models.Index(fields=["session", "created_at"])]

    def __str__(self):
        return f"LLMTurnLog session={self.session_id} turn={self.turn_index} state={self.state_before}->{self.state_after}"
