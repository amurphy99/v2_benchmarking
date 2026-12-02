"""
Study protocols: the ordered steps a researcher lays out for a study session.
--------------------------------------------------------------------------------
`backend.chat_app.models.study`

A protocol is a named list of steps: questionnaires, speech tasks with their
settings, and pages of text (instructions, or a break). Its steps are one JSON
list, because the designer page reads and saves a protocol whole.
`services/study/protocols.py` has each kind of step's shape, and checks every
step before a protocol is saved (`api/study/serializers.py`).

"""
from django.conf import settings
from django.db   import models

# From this project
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
