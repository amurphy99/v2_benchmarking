"""
Studies: protocols, the sessions that run them, and what participants answer.
--------------------------------------------------------------------------------
`backend.chat_app.models.study`

A protocol is a named list of steps: questionnaires, speech tasks with their
settings, and pages of text (instructions, or a break). Its steps are one JSON
list, because the designer page reads and saves a protocol whole.
`services/study/protocols.py` has each kind of step's shape, and checks every
step before a protocol is saved (`api/study/serializers.py`).

A session is one participant going through a protocol on a study account. It
keeps its own copy of each step (`StudyStep.config`), so a protocol changed
afterwards never changes a session that ran. A questionnaire step's answers are
its `QuestionnaireResponse`, and a chat step's attempts are the chats whose run
names the step (`ChatRun.study_step`, `runs/run.py`).
`services/study/sessions.py` starts a session and makes every move through it.

"""
from django.conf      import settings
from django.db        import models
from django.db.models import Q, UniqueConstraint

# From this project
from .accounts   import Profile
from .field_args import init_args


# --------------------------------------------------------------------------------
# Study Protocols
# --------------------------------------------------------------------------------
# One protocol a researcher designed: its steps, in order, and whether it is final
class StudyProtocol(models.Model):
    name          = models.CharField(max_length=100, unique=True)  # What the study pages list it by
    description   = models.TextField(blank=True, default="")       # The researcher's own notes on it
    steps         = models.JSONField(default=list)                 # Its steps, in order (their shapes are in `services/study/protocols.py`)
    show_progress = models.BooleanField(default=True)              # The participant sees how far along they are ("Part 3 of 10")
    locked        = models.BooleanField(default=False)             # Final: it refuses every change but its lock, and can't be deleted

    # Who made it, and when it was made and last saved
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, related_name="study_protocols", **init_args)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "id"]

    def __str__(self): return f"Study protocol {self.name}"


# --------------------------------------------------------------------------------
# Study Sessions
# --------------------------------------------------------------------------------
# One participant going through one protocol on a study account
class StudySession(models.Model):
    # Running, finished (its last step was done or skipped), or ended by the researcher before that
    STATUS_CHOICES = [("active", "Active"), ("completed", "Completed"), ("ended_early", "Ended early")]

    profile  = models.ForeignKey(Profile,       on_delete=models.CASCADE, related_name="study_sessions")  # The study account it runs on
    protocol = models.ForeignKey(StudyProtocol, on_delete=models.PROTECT, related_name="sessions")        # What it was started from (a protocol with sessions can't be deleted)

    # Who the participant is, as the researcher typed it, and what the researcher marked or wrote
    participant_code = models.CharField(max_length=64)           # The participant's ID (it can repeat: a returning participant, or a second try)
    is_pilot         = models.BooleanField(default=False)        # A trial run, not study data
    notes            = models.TextField(blank=True, default="")  # The researcher's own notes on the session

    # Fixed when it starts: the protocol's switch, and the account's language then
    show_progress = models.BooleanField(default=True)                                 # The participant sees how far along they are
    language      = models.CharField(max_length=16, choices=Profile.LANGUAGE_CHOICES)  # Language its pages and chats run in, start to finish

    # Where it stands, who started it, and when it started and ended
    status     = models.CharField(max_length=16, choices=STATUS_CHOICES, default="active")
    started_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, related_name="study_sessions_started", **init_args)
    started_at = models.DateTimeField(auto_now_add=True)
    ended_at   = models.DateTimeField(**init_args)

    class Meta:
        constraints = [UniqueConstraint(fields=["profile"], condition=Q(status="active"), name="unique_active_study_session_per_profile")]  # One participant at a time on an account
        ordering    = ["-started_at", "-id"]

    def __str__(self): return f"Study session {self.id} ({self.participant_code}, {self.status})"

# One step of one session: this session's copy of the protocol's step, and how far it got
class StudyStep(models.Model):
    # The kinds of step (`STUDY_STEP_KINDS` in `services/study/protocols.py`)
    KIND_CHOICES = [("chat", "Chat"), ("questionnaire", "Questionnaire"), ("text_page", "Text page")]

    # Still to do (or being done), done, or passed over by the researcher
    STATUS_CHOICES = [("pending", "Pending"), ("completed", "Completed"), ("skipped", "Skipped")]

    session  = models.ForeignKey(StudySession, on_delete=models.CASCADE, related_name="steps")
    position = models.PositiveSmallIntegerField()                  # Its place in the session, from 0
    kind     = models.CharField(max_length=16, choices=KIND_CHOICES)
    config   = models.JSONField()                                  # The step whole, as the protocol had it when the session started
    status   = models.CharField(max_length=16, choices=STATUS_CHOICES, default="pending")

    # When each thing last happened to it (None: it hasn't)
    released_at  = models.DateTimeField(**init_args)  # The researcher released its gate
    opened_at    = models.DateTimeField(**init_args)  # The participant's page was first given it
    completed_at = models.DateTimeField(**init_args)  # It was completed, or skipped (`status` says which)
    restarted_at = models.DateTimeField(**init_args)  # The researcher restarted it (a chat step's attempts from before this no longer count)

    class Meta:
        constraints = [UniqueConstraint(fields=["session", "position"], name="unique_study_step_position")]
        ordering    = ["session", "position"]

    def __str__(self): return f"Step {self.position + 1} of study session {self.session_id} ({self.kind}, {self.status})"

# A participant's answers to one questionnaire step
class QuestionnaireResponse(models.Model):
    step          = models.OneToOneField(StudyStep, on_delete=models.CASCADE, related_name="response")
    questionnaire = models.CharField(max_length=100)                                  # The questionnaire's id (its file's name)
    version       = models.PositiveIntegerField()                                     # The file's version when it was answered
    language      = models.CharField(max_length=16, choices=Profile.LANGUAGE_CHOICES)  # The language it was shown in (the session's, or English for a file not translated into it yet)
    answers       = models.JSONField()                                                # Each answer by item id, choices by option id (`services/study/library.py`)
    submitted_at  = models.DateTimeField(auto_now_add=True)

    def __str__(self): return f"Answers to {self.questionnaire} (step {self.step_id})"
