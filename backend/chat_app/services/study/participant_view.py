"""
What a study account's page is sent: its session, and the step it is on.
--------------------------------------------------------------------------------
`backend.chat_app.services.study.participant_view`

A study account's page asks what to show every few seconds. The answer is its
latest session: nothing until one has run, a session that is over (which stays
the answer until the next one starts), or a running session with the step it is
on. An open step carries what the page needs to draw it, in the session's
language: a text page as its file is written, a questionnaire as a client draws
it, or how a chat is shown.

Every answer also names the content language the page's own words are in
(`content_language`), so the page speaks one language from the moment the
participant sits down: the account's while no session has run on it, and then
its latest session's, which stays that after the session is over.

Two things are never sent. A chat step's condition, variant, and feature
switches stay on the backend (the chat's own connection gets them from the
step, `sessions.StudyService.chat_for`), and so does each file's `description`,
which is written for researchers.

"""
from __future__ import annotations

from django.contrib.auth import get_user_model
from django.utils        import timezone

# From this project
from ...models                        import Profile, StudySession, StudyStep
from ...websocket.harnesses.languages import CHAT_LANGUAGES, chat_language
from   .library                       import questionnaire_view
from   .sessions                      import attempts_by_step, current_step, shown_file, step_state

User = get_user_model()

# A file's key that only researchers read, left out of what a participant is sent
STUDY_RESEARCHER_KEY = "description"

# What a chat step's page is told about its chat: how to show it, and nothing of what it runs
STUDY_CHAT_SHOWN_KEYS = ("chat_type", "avatar", "subtitles", "show_reveal")


# ================================================================================
# The Participant's View
# ================================================================================
# What a study account's page shows now: its latest session, and the step that session is on
def participant_view(user: User) -> dict[str, object]:
    """
    `session` is None until a session has run on the account. A session that is over is
    only its id, how it ended, and when, and it stays the answer until the next one starts.
    A running one carries its current step: only its id and state while it waits for a
    release, and otherwise what the page needs to show it, in the session's language. A
    chat step never carries its condition, variant, or feature switches. A questionnaire
    or a text page says whether it is `untranslated`: a pilot session's file that has no
    copy in the session's language yet, sent in English (`sessions.shown_file`).

    `content_language` is the content language of the page's own words: the latest
    session's, or the account's before any session (English for an account set to a
    language no chat runs in, which no session can start on).

    The first time a step is sent open, that moment is saved as when the participant got it.
    """
    session = StudySession.objects.filter(profile__account__user=user).order_by("-started_at", "-id").first()
    if session is None: return {"session": None, "content_language": _account_content(user)}

    content = CHAT_LANGUAGES[session.language].content
    if session.status != "active": return {"session": {"id": session.id, "status": session.status, "ended_at": session.ended_at}, "content_language": content}

    step  = current_step(session)
    state = step_state(step, step, attempts_by_step([step])[step.id])
    shown : dict[str, object] = {"id": step.id, "state": state}
    if state != "gated":
        StudyStep.objects.filter(id=step.id, opened_at__isnull=True).update(opened_at=timezone.now())
        shown.update(_step_content(step, session))

    progress = {"part": step.position + 1, "of": session.steps.count()} if session.show_progress else None
    return {"session": {"id": session.id, "status": session.status, "language": session.language, "progress": progress, "step": shown}, "content_language": content}

# The words' language before any session (the account's, or English when no chat runs in it)
def _account_content(user: User) -> str:
    account_language = Profile.objects.values_list("language", flat=True).get(account__user=user)
    return chat_language(account_language, tuple(CHAT_LANGUAGES)).content

# What the participant's page needs to show one open step, in the session's language
def _step_content(step: StudyStep, session: StudySession) -> dict[str, object]:
    config = step.config
    if step.kind == "chat":
        return {"kind": "chat", "chat": {key: config[key] for key in STUDY_CHAT_SHOWN_KEYS}}

    # A questionnaire as a client draws it, or a text page as its file is written
    file, shown_in = shown_file(session, config)
    content        = questionnaire_view(file) if (step.kind == "questionnaire") else file.model_dump(mode="json")
    del content[STUDY_RESEARCHER_KEY]
    return {"kind": step.kind, step.kind: content, "untranslated": shown_in != session.language}
