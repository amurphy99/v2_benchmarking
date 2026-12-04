"""
Study sessions: starting one, where each step stands, and every move through it.
--------------------------------------------------------------------------------
`backend.chat_app.services.study.sessions`

A session takes one participant through a protocol's steps on a study account.
Starting one copies the protocol's steps into it, so a protocol changed later
never changes a session that ran. A session is on its first step still pending,
and that step's state says what the participant's page shows:

    gated        Its gate is on, and the researcher hasn't released it
    ready        Open: a page or a questionnaire to show, or a chat to start
    running      A chat step whose chat is going on
    ended        A chat step whose chat ended normally: Continue is offered
    interrupted  A chat step whose chat stopped some other way, or in which the
                 participant never spoke: Try again is offered

Every other step is `waiting` (not reached yet), `completed`, or `skipped`.

The participant completes a page, answers a questionnaire, and continues after
a chat. The researcher releases a gate, skips a step, restarts one, and ends
the session. Every move locks the session's row first, so two moves at once
can't both count. This folder's README has the rules for each.

A chat step's attempts are the chats whose run names the step
(`ChatRun.study_step`). Every attempt is kept and numbered. After a restart, the
earlier ones stay on record but no longer decide the step's state.

A session runs in one language, and starts only when everything in its protocol
has that language. A pilot session is the one exception: a questionnaire or a
text page that isn't translated yet is shown to it in English (`shown_file`).

What the participant's own page is sent about its session is built in
`participant_view.py`.

"""
from __future__  import annotations
from dataclasses import dataclass
from functools   import partial

from asgiref.sync import async_to_sync

from channels.layers import get_channel_layer

from django.contrib.auth import get_user_model
from django.db           import transaction
from django.db.models    import Exists, OuterRef, QuerySet
from django.utils        import timezone

# From this project
from ...api.mixins                       import owns_study_account
from ...models                           import ChatMessage, ChatRun, ChatSession, Profile, QuestionnaireResponse, StudyProtocol, StudySession, StudyStep
from ...websocket.consumers.utils.groups import control_group_name
from ...websocket.harnesses.languages    import CHAT_LANGUAGES, DEFAULT_CHAT_LANGUAGE, SOURCE_CONTENT, ChatLanguage
from ...websocket.harnesses.registry     import CHAT_TYPES
from   .library                          import QUESTIONNAIRES, TEXT_PAGES, AnswerError, Questionnaire, TextPage, answer_errors
from   .protocols                        import StepsRejected, check_steps

User = get_user_model()

# The states in which a chat step takes a new attempt (one already running gives way to it)
STUDY_CHAT_OPEN_STATES = ("ready", "interrupted", "running")


# Why a session move was refused: one sentence for each reason, as the study pages show them
class StudyRefused(ValueError):
    def __init__(self, *problems: str) -> None:
        super().__init__(" ".join(problems))
        self.problems = list(problems)

# Why a participant's answers were refused: what is wrong, by item id (`library.answer_errors`)
class AnswersRefused(ValueError):
    def __init__(self, errors: dict[str, AnswerError]) -> None:
        super().__init__(f"{len(errors)} answers are missing or not valid")
        self.errors = errors


# --------------------------------------------------------------------------------
# Attempts and Chat Selections
# --------------------------------------------------------------------------------
# One attempt at a chat step: one chat its participant opened for it
@dataclass(frozen=True, slots=True)
class Attempt:
    number : int          # Its place among the step's attempts, from 1
    chat   : ChatSession  # The chat itself
    spoke  : bool         # The participant said something in it (words said only to show they were listening don't count)
    counts : bool         # It began after the step's last restart, so the step's state follows it

    # Still going on: open, with no end recorded
    @property
    def running(self) -> bool:
        return self.chat.is_active and (self.chat.end_reason == "")

    # Done as a task should be: it ended normally, and the participant spoke in it
    @property
    def finished(self) -> bool:
        return (self.chat.end_reason in ChatSession.NORMAL_END_REASONS) and self.spoke

# What a chat step's chat runs with, for the connection that opens it
@dataclass(frozen=True, slots=True)
class StepChat:
    step_id     : int              # The step it is an attempt at
    chat_type   : str              # The chat type that runs
    condition   : str              # Its cue set
    variant     : str              # Its task content
    features    : dict[str, bool]  # Each of the chat type's shared features, on or off
    language    : str              # The session's language, which the chat runs in
    avatar      : str              # The avatar the step fixes ("" leaves it to the client)
    subtitles   : bool             # Whether the participant's page shows the caption
    show_reveal : bool             # Whether the participant is sent the task's reveal as the chat ends


# ================================================================================
# Starting a Session
# ================================================================================
# A protocol's steps as a session in one language runs them, each whole
def runnable_steps(steps: object, language_tag: str, pilot: bool) -> list[dict[str, object]]:
    """
    A protocol is checked again as a session starts, because a file or a variant removed
    since it was saved is still in its steps. Raises `StudyRefused`, with one sentence for
    each problem, when it has no steps, a step no longer passes `check_steps`, or anything
    in it lacks the account's language (so nobody is shown another one).

    A pilot session may start with a questionnaire or a text page that isn't translated
    yet, and is shown the English file (`shown_file`). A chat type that doesn't run in
    the language refuses a pilot too.
    """
    try:                             checked = check_steps(steps)
    except StepsRejected as refused: raise StudyRefused(*refused.problems) from refused
    if len(checked) == 0: raise StudyRefused("This protocol has no steps yet.")

    # The account's language must be one chats run in, and every step must have it
    language = CHAT_LANGUAGES.get(language_tag)
    if language is None: raise StudyRefused(f"This account's language ({dict(Profile.LANGUAGE_CHOICES)[language_tag]}) isn't one a study session can run in.")

    problems = [f"Step {position + 1}: {lack}." for position, step in enumerate(checked) if (lack := _lacks_language(step, language, pilot)) is not None]
    if problems: raise StudyRefused(*problems)
    return checked

# What one step lacks in a language (None when it has everything, or a pilot can do without it)
def _lacks_language(step: dict[str, object], language: ChatLanguage, pilot: bool) -> str | None:
    if step["kind"] == "chat":
        harness = CHAT_TYPES[step["chat_type"]]
        return None if (language.code in harness.LANGUAGES) else f"the chat type `{harness.NAME}` doesn't run in {language.name}"

    if pilot or (not lacks_translation(language.code, step)): return None
    return f"`{_step_file(step)[1]}` has no {language.name} translation yet (a pilot session can show it in English)"


# --------------------------------------------------------------------------------
# A Step's File
# --------------------------------------------------------------------------------
# Where a questionnaire or text page step's file is: its part of the library, and its id there
def _step_file(config: dict[str, object]) -> tuple[dict[str, dict[str, Questionnaire | TextPage]], str]:
    return (QUESTIONNAIRES, config["questionnaire"]) if (config["kind"] == "questionnaire") else (TEXT_PAGES, config["text_page"])

# Whether a step's file has no copy in a session's language (a file removed since has none to miss)
def lacks_translation(language_tag: str, config: dict[str, object]) -> bool:
    if config["kind"] == "chat": return False
    files, file_id = _step_file(config)
    return (file_id in files) and (CHAT_LANGUAGES[language_tag].content not in files[file_id])

# The copy of its file a questionnaire or text page step shows, and the language that copy is in
def shown_file(session: StudySession, config: dict[str, object]) -> tuple[Questionnaire | TextPage, str]:
    """
    A session shows a file in its own language. A pilot session whose language the file
    isn't translated into yet shows the English one, and the language returned is then
    `DEFAULT_CHAT_LANGUAGE`, so a questionnaire's answers record what was read. A session
    that isn't a pilot never gets another language: it could not start without its own.
    """
    files, file_id = _step_file(config)
    if session.is_pilot and lacks_translation(session.language, config): return files[file_id][SOURCE_CONTENT], DEFAULT_CHAT_LANGUAGE
    return files[file_id][CHAT_LANGUAGES[session.language].content], session.language

# Whether a session must stay a pilot: one of its pages is, or was, shown in English
def pilot_only(session: StudySession) -> bool:
    shown_another = QuestionnaireResponse.objects.filter(step__session=session).exclude(language=session.language).exists()
    return shown_another or any(lacks_translation(session.language, step.config) for step in session.steps.all())


# ================================================================================
# Where a Step Stands
# ================================================================================
# The step a session is on: its first step still pending (None once every step is done or skipped)
def current_step(session: StudySession) -> StudyStep | None:
    return session.steps.filter(status="pending").order_by("position").first()

# The attempts at some chat steps, by step, oldest first
def attempts_by_step(steps: list[StudyStep]) -> dict[int, list[Attempt]]:
    restarted = {step.id: step.restarted_at for step in steps}
    attempts  : dict[int, list[Attempt]] = {step.id: [] for step in steps}

    # Each run with its chat, and whether the participant took a turn in it
    turns = ChatMessage.objects.filter(session=OuterRef("session"), role="user").exclude(source="backchannel")
    runs  = ChatRun.objects.filter(study_step__in=steps).select_related("session").annotate(spoke=Exists(turns)).order_by("session__date", "id")
    for run in runs:
        earlier = attempts[run.study_step_id]
        since   = restarted[run.study_step_id]
        earlier.append(Attempt(number=len(earlier) + 1, chat=run.session, spoke=run.spoke, counts=(since is None) or (run.session.date > since)))
    return attempts

# Where a step stands (`current`: the step its session is on; `attempts`: its own, for a chat step)
def step_state(step: StudyStep, current: StudyStep | None, attempts: list[Attempt]) -> str:
    if step.status != "pending":                           return step.status
    if (current is None) or (step.id != current.id):       return "waiting"
    if step.config["gate"] and (step.released_at is None): return "gated"
    if step.kind != "chat":                                return "ready"

    # A chat step follows its latest attempt since it was last restarted
    counted = [attempt for attempt in attempts if attempt.counts]
    if len(counted) == 0:   return "ready"
    if counted[-1].running: return "running"
    return "ended" if counted[-1].finished else "interrupted"


# ================================================================================
# Study Service
# ================================================================================
# Start a session, and make every move through one
class StudyService:
    # --------------------------------------------------------------------------------
    # Starting
    # --------------------------------------------------------------------------------
    # Start one participant's session on a study account, with its own copy of the protocol's steps
    @staticmethod
    @transaction.atomic
    def start(
        *,
        profile          : Profile,        # The study account it runs on
        protocol         : StudyProtocol,  # The protocol whose steps it copies
        participant_code : str,            # The participant's ID, as the researcher typed it
        is_pilot         : bool,           # A trial run, not study data
        notes            : str,            # The researcher's notes so far
        started_by       : User,           # The researcher starting it
    ) -> StudySession:
        """
        Raises `StudyRefused` when the account is already in a session, or when the protocol
        can't run as it is in the account's language (`runnable_steps`; a pilot may start
        with files that aren't translated yet).
        """
        # One participant at a time on an account (its row is locked, so two starts can't both pass)
        account = Profile.objects.select_for_update().get(id=profile.id)
        running = StudySession.objects.filter(profile=account, status="active").first()
        if running is not None: raise StudyRefused(f"This account is already in a session (participant {running.participant_code}). End that session first.")

        # The session, in the language the account has now, and its copy of each step
        steps   = runnable_steps(protocol.steps, account.language, is_pilot)
        session = StudySession.objects.create(
            profile          = account,
            protocol         = protocol,
            participant_code = participant_code,
            is_pilot         = is_pilot,
            notes            = notes,
            show_progress    = protocol.show_progress,
            language         = account.language,
            started_by       = started_by,
        )
        StudyStep.objects.bulk_create([StudyStep(session=session, position=position, kind=step["kind"], config=step) for position, step in enumerate(steps)])
        return session

    # --------------------------------------------------------------------------------
    # The Researcher's Moves
    # --------------------------------------------------------------------------------
    # Release a step's gate, so the participant goes on to it (ahead of time too)
    @staticmethod
    @transaction.atomic
    def release(step: StudyStep) -> None:
        _lock_session_of(step)
        if (step.status != "pending") or (not step.config["gate"]) or (step.released_at is not None): raise StudyRefused("This step isn't waiting to be released.")
        step.released_at = timezone.now()
        step.save(update_fields=["released_at"])

    # Pass over a step that is still to do (a chat going on in it ends)
    @staticmethod
    @transaction.atomic
    def skip(step: StudyStep) -> None:
        session = _lock_session_of(step)
        if step.status != "pending": raise StudyRefused("Only a step that is still to do can be skipped.")
        _close_step(step, "skipped")
        _end_chats(ChatSession.objects.filter(run__study_step=step))
        _finish_if_done(session)

    # Put a step the participant has reached back as it was when the session began
    @staticmethod
    @transaction.atomic
    def restart(step: StudyStep) -> None:
        """
        The step is to do again, so the participant goes back to it, and afterwards on to
        the next step they haven't done. A step with a gate waits for its release again. A
        chat step's earlier attempts are kept but no longer count, and a chat going on in
        it ends. A questionnaire whose answers were submitted can't be restarted.

        A chat going on in another step (the one the participant is on) refuses the
        restart: ending that chat here would leave it counted as done, or as interrupted.
        """
        session = _lock_session_of(step)
        if (step.status == "pending") and (step.id != current_step(session).id): raise StudyRefused("The participant hasn't reached this step yet.")
        if QuestionnaireResponse.objects.filter(step=step).exists():             raise StudyRefused("Its answers were submitted, and a submitted questionnaire can't be reopened.")

        elsewhere = ChatSession.objects.filter(run__study_step__session=session, is_active=True, end_reason="").exclude(run__study_step=step)
        if elsewhere.exists(): raise StudyRefused("A chat is going on in the step the participant is on. End that chat first.")

        step.status       = "pending"
        step.released_at  = None
        step.opened_at    = None
        step.completed_at = None
        step.restarted_at = timezone.now()
        step.save(update_fields=["status", "released_at", "opened_at", "completed_at", "restarted_at"])
        _end_chats(ChatSession.objects.filter(run__study_step=step))

    # End the chat going on in a step, and leave the step as it is
    @staticmethod
    def end_chat(step: StudyStep) -> None:
        """
        The chat ends normally, as a listener's `end_chat` command ends it, so a task the
        participant spoke in can be continued from. Raises `StudyRefused` when no chat is
        going on in the step.
        """
        running = list(ChatSession.objects.filter(run__study_step=step, is_active=True, end_reason="").values_list("id", flat=True))
        if len(running) == 0: raise StudyRefused("No chat is going on in this step.")
        for chat_id in running: _send_end_chat(chat_id)

    # End a session before its last step (a chat going on in it ends)
    @staticmethod
    @transaction.atomic
    def end(session: StudySession) -> None:
        running = StudySession.objects.select_for_update().get(id=session.id)
        if running.status != "active": raise StudyRefused("This session is over.")

        running.status   = "ended_early"
        running.ended_at = timezone.now()
        running.save(update_fields=["status", "ended_at"])
        _end_chats(ChatSession.objects.filter(run__study_step__session=running))

    # --------------------------------------------------------------------------------
    # The Participant's Moves
    # --------------------------------------------------------------------------------
    # Continue from the step a session is on: a page that was read, or a chat that ended normally
    @staticmethod
    @transaction.atomic
    def complete(user: User, step_id: int) -> None:
        session, step, state = _participants_step(user, step_id)
        done = (state == "ended") if (step.kind == "chat") else ((step.kind == "text_page") and (state == "ready"))
        if not done: raise StudyRefused("This step can't be continued from yet.")
        _close_step(step, "completed")
        _finish_if_done(session)

    # Save a participant's answers to the questionnaire a session is on, and go on from it
    @staticmethod
    @transaction.atomic
    def answer(user: User, step_id: int, answers: dict[str, object]) -> None:
        """
        Raises `AnswersRefused` with what is wrong, by item id, and saves nothing then.
        """
        session, step, state = _participants_step(user, step_id)
        if (step.kind != "questionnaire") or (state != "ready"): raise StudyRefused("This step isn't a questionnaire waiting for answers.")

        # Checked against the file as the participant was shown it (a pilot's may be the English one)
        questionnaire, shown_in = shown_file(session, step.config)
        errors                  = answer_errors(questionnaire, answers)
        if errors: raise AnswersRefused(errors)

        QuestionnaireResponse.objects.create(step=step, questionnaire=step.config["questionnaire"], version=questionnaire.version, language=shown_in, answers=answers)
        _close_step(step, "completed")
        _finish_if_done(session)

    # --------------------------------------------------------------------------------
    # A Step's Chat
    # --------------------------------------------------------------------------------
    # What a connecting chat runs as: a study step's chat, or a chat outside any session (None)
    @staticmethod
    def chat_for(
        user       : User,                    # The account opening the chat
        study_step : str | None,              # Its `study_step` query value, as sent (None when left out)
        selection  : tuple[str | None, ...],  # The `chat_type`, `condition`, and `variant` it sent (each None when left out)
    ) -> StepChat | None:
        """
        A study account's chats all belong to its session's steps, and the step supplies the
        whole selection, so the participant's browser never learns the condition. Raises
        `StudyRefused` when:

        * a study account names no step, or any other account names one;
        * a step is named together with a chat type, a condition, or a variant;
        * the step isn't the chat step the caller's running session is on, or it isn't
          open to a new attempt (it waits for a release, or its chat ended normally and
          Continue is next).
        """
        study_account = owns_study_account(user)
        if study_step is None:
            if study_account: raise StudyRefused("a study account opens a chat only as its session's step")
            return None
        if not study_account:                             raise StudyRefused("`study_step` is for a study account")
        if any(value is not None for value in selection): raise StudyRefused("`study_step` can't be sent with a chat_type, condition, or variant")
        if not study_step.isdecimal():                    raise StudyRefused("`study_step` must be a step's id")

        # The step must be the one the caller's own running session is on
        session = StudySession.objects.filter(profile__account__user=user, status="active").first()
        step    = None if (session is None) else current_step(session)
        if (step is None) or (step.id != int(study_step)) or (step.kind != "chat"): raise StudyRefused("that isn't the chat step this account's session is on")

        state = step_state(step, step, attempts_by_step([step])[step.id])
        if state not in STUDY_CHAT_OPEN_STATES: raise StudyRefused(f"the step can't start a chat while it is {state}")

        config = step.config
        return StepChat(
            step_id     = step.id,
            chat_type   = config["chat_type"],
            condition   = config["condition"],
            variant     = config["variant"],
            features    = config["features"],
            language    = session.language,
            avatar      = config["avatar"],
            subtitles   = config["subtitles"],
            show_reveal = config["show_reveal"],
        )


# --------------------------------------------------------------------------------
# Moves, Step by Step
# --------------------------------------------------------------------------------
# Lock a step's session for one of the researcher's moves, and read the step again under the lock
def _lock_session_of(step: StudyStep) -> StudySession:
    session = StudySession.objects.select_for_update().get(id=step.session_id)
    if session.status != "active": raise StudyRefused("This session is over.")
    step.refresh_from_db()
    return session

# The step a participant acts on, with its session locked: the one their running session is on
def _participants_step(user: User, step_id: int) -> tuple[StudySession, StudyStep, str]:
    session = StudySession.objects.select_for_update(of=("self",)).filter(profile__account__user=user, status="active").first()
    step    = None if (session is None) else current_step(session)
    if (step is None) or (step.id != step_id): raise StudyRefused("The session has moved on from this step.")
    return session, step, step_state(step, step, attempts_by_step([step])[step.id])

# Mark a step done or passed over
def _close_step(step: StudyStep, status: str) -> None:
    step.status       = status
    step.completed_at = timezone.now()
    step.save(update_fields=["status", "completed_at"])

# A session with no step left to do is finished
def _finish_if_done(session: StudySession) -> None:
    if session.steps.filter(status="pending").exists(): return
    session.status   = "completed"
    session.ended_at = timezone.now()
    session.save(update_fields=["status", "ended_at"])

# End the chats still going on among some, once the move that ended them is saved
def _end_chats(chats: QuerySet[ChatSession]) -> None:
    for chat_id in chats.filter(is_active=True).values_list("id", flat=True):
        transaction.on_commit(partial(_send_end_chat, chat_id))

# Tell a chat's connection to end it normally (nothing hears this when the connection is gone)
def _send_end_chat(chat_session_id: int) -> None:
    async_to_sync(get_channel_layer().group_send)(control_group_name(chat_session_id), {"type": "ws.end_chat"})
