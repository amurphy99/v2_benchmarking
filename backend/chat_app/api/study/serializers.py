"""
DRF serializers for the study endpoints: protocols, and study sessions.
--------------------------------------------------------------------------------
`backend.chat_app.api.study.serializers`

A protocol is read and saved whole, steps included. The steps' own shapes and
checks are in `services/study/protocols.py`; this serializer hands them over and
reports what was refused.

A session is listed as a summary, and read whole with each step: where the step
stands, a chat step's attempts, and a questionnaire step's answers. Starting one
goes through `StudyService.start`, and its refusals are reported from here. What
a participant's own page gets is not a serializer: `participant_view`
(`services/study/participant_view.py`) builds it, so that it never carries a
condition.

`frontend/src/api/models.ts` mirrors every shape here: a protocol's fields, and
a session's summary, steps, attempts, and answers.

"""
from rest_framework import serializers

# From this project
from ...models                   import QuestionnaireResponse, StudyProtocol, StudySession, StudyStep
from ...services.study.protocols import StepsRejected, check_steps
from ...services.study.sessions  import Attempt, StudyRefused, StudyService, attempts_by_step, current_step, lacks_translation, pilot_only, step_state
from  ..mixins                   import monitored_profiles

# What a session's page may correct after it has started (everything else is fixed then)
STUDY_SESSION_EDITABLE = ("participant_code", "is_pilot", "notes")


# --------------------------------------------------------------------------------
# Protocols
# --------------------------------------------------------------------------------
# One protocol, whole: its name and notes, its steps, and whether it is locked
class StudyProtocolSerializer(serializers.ModelSerializer):
    created_by = serializers.SerializerMethodField()  # Username of whoever made it (null once that login is gone)

    class Meta:
        model            = StudyProtocol
        fields           = ("id", "name", "description", "steps", "show_progress", "locked", "created_by", "created_at", "updated_at")
        read_only_fields = ("id", "created_by", "created_at", "updated_at")

    # Who made the protocol
    def get_created_by(self, protocol: StudyProtocol) -> str | None:
        return None if (protocol.created_by is None) else protocol.created_by.username

    # Check every step, and save each one whole (a refusal lists each problem with its step)
    def validate_steps(self, steps: object) -> list[dict[str, object]]:
        try:                             return check_steps(steps)
        except StepsRejected as refused: raise serializers.ValidationError(refused.problems)

    # A locked protocol takes no change but its lock (a save may repeat what is already saved)
    def validate(self, attrs: dict[str, object]) -> dict[str, object]:
        protocol = self.instance
        if (protocol is not None) and protocol.locked:
            changed = [name for name, value in attrs.items() if (name != "locked") and (getattr(protocol, name) != value)]
            if changed: raise serializers.ValidationError("This protocol is locked. Unlock it, or duplicate it, to change it.")
        return attrs


# --------------------------------------------------------------------------------
# Session Steps
# --------------------------------------------------------------------------------
# One step of a session for the researcher: its settings, where it stands, and what came of it
class StudyStepSerializer(serializers.ModelSerializer):
    """
    Its context carries what the session's serializer worked out once for every step:
    `current` (the step the session is on), `attempts` (each chat step's, by step id),
    `responses` (each answered questionnaire step's, by step id), and `language` (the
    session's).
    """
    state        = serializers.SerializerMethodField()  # Where it stands (`services/study/sessions.py` lists the states)
    attempts     = serializers.SerializerMethodField()  # A chat step's chats, oldest first ([] for another kind)
    response     = serializers.SerializerMethodField()  # A questionnaire step's answers (null until submitted, and for another kind)
    untranslated = serializers.SerializerMethodField()  # Its file has no copy in the session's language (a pilot is shown the English one)

    class Meta:
        model            = StudyStep
        fields           = ("id", "position", "kind", "config", "status", "state", "released_at", "opened_at", "completed_at", "restarted_at", "attempts", "response", "untranslated")
        read_only_fields = fields

    # This step's attempts, as the session's serializer loaded them
    def _attempts(self, step: StudyStep) -> list[Attempt]:
        return self.context["attempts"].get(step.id, [])

    def get_state(self, step: StudyStep) -> str:
        return step_state(step, self.context["current"], self._attempts(step))

    # Each attempt: its number, its chat, how that chat ended, and whether it still counts
    def get_attempts(self, step: StudyStep) -> list[dict[str, object]]:
        return [{
            "number"       : attempt.number,
            "chat_session" : attempt.chat.id,
            "started_at"   : attempt.chat.date,
            "ended_at"     : attempt.chat.end_ts,
            "end_reason"   : attempt.chat.end_reason,
            "running"      : attempt.running,
            "spoke"        : attempt.spoke,
            "counts"       : attempt.counts,
        } for attempt in self._attempts(step)]

    # The answers, with the questionnaire's version and the language they were given in
    def get_response(self, step: StudyStep) -> dict[str, object] | None:
        response = self.context["responses"].get(step.id)
        if response is None: return None
        return {"questionnaire": response.questionnaire, "version": response.version, "language": response.language, "answers": response.answers, "submitted_at": response.submitted_at}

    # Whether its questionnaire or text page is still to be translated into the session's language
    def get_untranslated(self, step: StudyStep) -> bool:
        return lacks_translation(self.context["language"], step.config)


# --------------------------------------------------------------------------------
# Sessions
# --------------------------------------------------------------------------------
# The body that starts a session: the study account, the protocol, and who the participant is
class StudySessionStartSerializer(serializers.ModelSerializer):
    class Meta:
        model        = StudySession
        fields       = ("profile", "protocol", "participant_code", "is_pilot", "notes")
        extra_kwargs = {
            "profile"  : {"error_messages": {"does_not_exist": "Pick one of your study accounts."}},
            "is_pilot" : {"default": False},
            "notes"    : {"default": ""},
        }

    # A session runs only on a study account the caller monitors (staff: any study account)
    def get_fields(self) -> dict[str, serializers.Field]:
        fields = super().get_fields()
        fields["profile"].queryset = monitored_profiles(self.context["request"].user).filter(study_account=True)
        return fields

    # Start it (a refusal lists each reason: the account is busy, or the protocol can't run as it is)
    def create(self, validated: dict[str, object]) -> StudySession:
        try:                            return StudyService.start(started_by=self.context["request"].user, **validated)
        except StudyRefused as refused: raise serializers.ValidationError(refused.problems)

# One session as the researcher's list carries it (a PATCH corrects `STUDY_SESSION_EDITABLE` only)
class StudySessionSerializer(serializers.ModelSerializer):
    username      = serializers.CharField(source="profile.account.user.username", read_only=True)  # The study account it runs on
    protocol_name = serializers.CharField(source="protocol.name",                 read_only=True)  # The protocol's name as it is now
    started_by    = serializers.SerializerMethodField()                                            # Username of whoever started it (null once that login is gone)
    steps_total   = serializers.IntegerField(read_only=True)                                       # How many steps it has (counted by the view's query)
    steps_done    = serializers.IntegerField(read_only=True)                                       # How many of them are completed or skipped
    current_step  = serializers.SerializerMethodField()                                            # The step a running session is on (null once it is over)

    class Meta:
        model            = StudySession
        fields           = ("id", "profile", "username", "protocol", "protocol_name", "participant_code", "is_pilot", "notes", "status",
                            "language", "show_progress", "started_by", "started_at", "ended_at", "steps_total", "steps_done", "current_step")
        read_only_fields = tuple(name for name in fields if name not in STUDY_SESSION_EDITABLE)

    # Who started the session
    def get_started_by(self, session: StudySession) -> str | None:
        return None if (session.started_by is None) else session.started_by.username

    # A session that shows, or showed, a page in English for want of a translation stays a pilot
    def validate_is_pilot(self, is_pilot: bool) -> bool:
        if self.instance.is_pilot and (not is_pilot) and pilot_only(self.instance):
            raise serializers.ValidationError("This session shows pages in English that aren't translated into its language yet, so it stays a pilot.")
        return is_pilot

    # The step a running session is on: its id, its place, the step itself, and where it stands
    # (enough for a list to say what the participant is doing, and whether they wait for the researcher)
    def get_current_step(self, session: StudySession) -> dict[str, object] | None:
        if session.status != "active": return None
        step = current_step(session)
        return {"id": step.id, "position": step.position, "config": step.config, "state": step_state(step, step, attempts_by_step([step])[step.id])}

# One session whole: its summary, and every step with where it stands
class StudySessionDetailSerializer(StudySessionSerializer):
    steps = serializers.SerializerMethodField()

    class Meta(StudySessionSerializer.Meta):
        fields = (*StudySessionSerializer.Meta.fields, "steps")

    # Every step in order (attempts and answers are loaded once for the whole session)
    def get_steps(self, session: StudySession) -> list[dict[str, object]]:
        """
        A session that is over is on no step, so a step it left pending is `waiting`: it
        was never done.
        """
        steps   = list(session.steps.all())
        pending = [step for step in steps if step.status == "pending"]
        context = {
            "current"   : pending[0] if ((session.status == "active") and pending) else None,
            "attempts"  : attempts_by_step([step for step in steps if step.kind == "chat"]),
            "responses" : {response.step_id: response for response in QuestionnaireResponse.objects.filter(step__session=session)},
            "language"  : session.language,
        }
        return StudyStepSerializer(steps, many=True, context=context).data


# --------------------------------------------------------------------------------
# The Participant's Answers
# --------------------------------------------------------------------------------
# The body a participant's answers arrive in: one object, by item id (`answer_errors` checks each)
class AnswersSerializer(serializers.Serializer):
    answers = serializers.DictField()
