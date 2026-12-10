"""
REST endpoints for studies: the library, protocols, and sessions.
--------------------------------------------------------------------------------
`backend.chat_app.api.study.views`

The library, the speech task materials, the protocols, and the sessions' own
endpoints are for staff and researchers only (`mixins.is_researcher`). The
library is every questionnaire and text page a study protocol can use, in each
language it has (`services/study/library.py`), and the task materials are what
every speech task variant holds: its maps, its card and constraints, or its
topic (`services/study/task_materials.py`). Protocols are one shared set: any researcher
reads, changes, copies, and deletes any of them, and a lock keeps a finished one
as it is. A researcher reaches only the sessions on the study accounts linked to
them (`mixins.monitored_profiles`), and staff reach every one.

The last three endpoints are a study account's own: what its page shows now
(`services/study/participant_view.py`), and the participant's moves through the
session it is in. They never carry a chat step's condition, variant, or feature
switches.

Every move goes through `StudyService` (`services/study/sessions.py`), and a
move it refuses is a 400 whose body says why.

"""
from __future__ import annotations
from typing     import Callable

from django.db.models import Count, Q, QuerySet
from django.shortcuts import get_object_or_404

from rest_framework            import mixins, permissions, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.request    import Request
from rest_framework.response   import Response
from rest_framework.views      import APIView

# From this project
from ...models                          import StudyProtocol, StudySession, StudyStep
from ...services.study.library          import library_view
from ...services.study.participant_view import participant_view
from ...services.study.sessions         import AnswersRefused, StudyRefused, StudyService
from ...services.study.task_materials   import task_materials_view
from  ..mixins                          import is_researcher, monitored_profiles, owns_study_account
from   .serializers                     import AnswersSerializer, StudyProtocolSerializer, StudySessionDetailSerializer, StudySessionSerializer, StudySessionStartSerializer

# What a copy's name adds to the protocol's own ("Order A (copy)", then "Order A (copy 2)")
STUDY_COPY_SUFFIX = "copy"

# Longest name a protocol can have (`StudyProtocol.name`)
STUDY_PROTOCOL_NAME_MAX_CHARS = StudyProtocol._meta.get_field("name").max_length


# Only staff and researchers reach the study endpoints
# (listed after `IsAuthenticated`, so the user it checks is a real one)
class IsResearcher(permissions.BasePermission):
    def has_permission(self, request: Request, view: APIView) -> bool:
        return is_researcher(request.user)

# Only a study account reaches the participant's endpoints (listed after `IsAuthenticated` too)
class IsStudyAccount(permissions.BasePermission):
    def has_permission(self, request: Request, view: APIView) -> bool:
        return owns_study_account(request.user)


# --------------------------------------------------------------------------------
# Library
# --------------------------------------------------------------------------------
# Let staff and researchers read every questionnaire and text page a protocol can use
class StudyLibraryView(APIView):
    """
    GET /api/study/library/ => {"languages", "questionnaires", "text_pages"}: every file,
                               whole, in each language it has
    """
    permission_classes = [permissions.IsAuthenticated, IsResearcher]

    # The files as they were loaded when the backend started
    def get(self, request: Request) -> Response:
        return Response(library_view())

# Let staff and researchers read what every speech task variant holds: its maps, card, or topic
class StudyTaskMaterialsView(APIView):
    """
    GET /api/study/tasks/ => {"tasks"}: each task chat type's variants, whole, in each
                             language its chat type runs in

    Staff and researchers only: it holds the avatar's map and private constraints,
    which a participant must never see.
    """
    permission_classes = [permissions.IsAuthenticated, IsResearcher]

    # The variants as the chats loaded them when the backend started
    def get(self, request: Request) -> Response:
        return Response(task_materials_view())


# --------------------------------------------------------------------------------
# Protocols
# --------------------------------------------------------------------------------
# Let staff and researchers list, build, change, copy, lock, and delete protocols
class StudyProtocolViewSet(viewsets.ModelViewSet):
    """
    GET    /api/study/protocols/                => every protocol, by name
    POST   /api/study/protocols/                => a new protocol
    GET    /api/study/protocols/<id>/           => one protocol
    PUT    /api/study/protocols/<id>/           => save it whole (PATCH changes part of it, such as its lock)
    DELETE /api/study/protocols/<id>/           => delete it
    POST   /api/study/protocols/<id>/duplicate/ => an unlocked copy of it, under a name of its own

    A locked protocol refuses every change but its lock, and can't be deleted. Neither
    can one a session was started from.
    """
    serializer_class   = StudyProtocolSerializer
    permission_classes = [permissions.IsAuthenticated, IsResearcher]
    queryset           = StudyProtocol.objects.select_related("created_by")

    # A new protocol records who made it
    def perform_create(self, serializer: StudyProtocolSerializer) -> None:
        serializer.save(created_by=self.request.user)

    # A locked protocol stays until it is unlocked, and one with sessions stays for good
    def perform_destroy(self, protocol: StudyProtocol) -> None:
        if protocol.locked:            raise ValidationError("This protocol is locked. Unlock it before deleting it.")
        if protocol.sessions.exists(): raise ValidationError("Sessions were started from this protocol, so it can't be deleted.")
        protocol.delete()

    # Copy a protocol's steps and settings into a new, unlocked one (how a locked protocol is changed)
    @action(detail=True, methods=["post"])
    def duplicate(self, request: Request, pk: str | None = None) -> Response:
        protocol = self.get_object()
        copy     = StudyProtocol.objects.create(
            name          = _copy_name(protocol.name),
            description   = protocol.description,
            steps         = protocol.steps,
            show_progress = protocol.show_progress,
            created_by    = request.user,
        )
        return Response(self.get_serializer(copy).data, status=status.HTTP_201_CREATED)


# A name for a copy that no protocol has yet, short enough to be one
def _copy_name(name: str) -> str:
    taken  = set(StudyProtocol.objects.values_list("name", flat=True))
    number = 1
    while True:
        suffix = f" ({STUDY_COPY_SUFFIX})" if (number == 1) else f" ({STUDY_COPY_SUFFIX} {number})"
        copy   = name[: STUDY_PROTOCOL_NAME_MAX_CHARS - len(suffix)] + suffix
        if copy not in taken: return copy
        number += 1


# ================================================================================
# Sessions
# ================================================================================
# Let staff and researchers start sessions on their study accounts, watch them, and steer them
class StudySessionViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """
    GET   /api/study/sessions/                            => the caller's sessions, newest first, each as a summary
    POST  /api/study/sessions/                            => start one: {"profile", "protocol", "participant_code", "is_pilot", "notes"}
    GET   /api/study/sessions/<id>/                       => one session whole: every step, its attempts, and its answers
    PATCH /api/study/sessions/<id>/                       => correct its participant ID, pilot mark, or notes
    POST  /api/study/sessions/<id>/end/                   => end it before its last step
    POST  /api/study/sessions/<id>/steps/<step>/release/  => release a step's gate
    POST  /api/study/sessions/<id>/steps/<step>/skip/     => pass over a step
    POST  /api/study/sessions/<id>/steps/<step>/restart/  => put a step back as it began
    POST  /api/study/sessions/<id>/steps/<step>/end-chat/ => end the chat going on in a step

    Everything but the list answers with the session whole, as it is after the request
    (a chat that was told to end closes a moment later, so that answer still has it running).
    """
    permission_classes = [permissions.IsAuthenticated, IsResearcher]

    # A list carries summaries; anything about one session carries it whole
    def get_serializer_class(self) -> type[serializers.ModelSerializer]:
        return StudySessionSerializer if (self.action == "list") else StudySessionDetailSerializer

    # The sessions on the caller's participants, newest first, each with its step counts
    def get_queryset(self) -> QuerySet[StudySession]:
        """
        The order is given outright: a query that counts across a relation drops the
        model's own ordering. Anything about one session loads that session's steps too.
        """
        sessions = (StudySession.objects
                    .filter(profile__in=monitored_profiles(self.request.user))
                    .select_related("profile__account__user", "protocol", "started_by")
                    .annotate(steps_total=Count("steps"), steps_done=Count("steps", filter=~Q(steps__status="pending")))
                    .order_by("-started_at", "-id"))
        return sessions if (self.action == "list") else sessions.prefetch_related("steps")

    # One session whole, read again as a request left it
    def _whole(self, session_id: int, code: int = status.HTTP_200_OK) -> Response:
        return Response(self.get_serializer(self.get_queryset().get(id=session_id)).data, status=code)

    # Start a session on one of the caller's study accounts
    def create(self, request: Request) -> Response:
        start = StudySessionStartSerializer(data=request.data, context=self.get_serializer_context())
        start.is_valid(raise_exception=True)
        return self._whole(start.save().id, status.HTTP_201_CREATED)

    # Correct what the researcher typed or marked (its account, protocol, and steps never change)
    def partial_update(self, request: Request, pk: str | None = None) -> Response:
        session = self.get_object()
        changes = self.get_serializer(session, data=request.data, partial=True)
        changes.is_valid(raise_exception=True)
        changes.save()
        return self._whole(session.id)

    # End a session early
    @action(detail=True, methods=["post"])
    def end(self, request: Request, pk: str | None = None) -> Response:
        session = self.get_object()
        return self._moved(session, lambda: StudyService.end(session))

    # The researcher's moves on one step
    @action(detail=True, methods=["post"], url_path=r"steps/(?P<step_id>\d+)/release")
    def release(self, request: Request, pk: str | None = None, step_id: str | None = None) -> Response:
        return self._step_moved(step_id, StudyService.release)

    @action(detail=True, methods=["post"], url_path=r"steps/(?P<step_id>\d+)/skip")
    def skip(self, request: Request, pk: str | None = None, step_id: str | None = None) -> Response:
        return self._step_moved(step_id, StudyService.skip)

    @action(detail=True, methods=["post"], url_path=r"steps/(?P<step_id>\d+)/restart")
    def restart(self, request: Request, pk: str | None = None, step_id: str | None = None) -> Response:
        return self._step_moved(step_id, StudyService.restart)

    @action(detail=True, methods=["post"], url_path=r"steps/(?P<step_id>\d+)/end-chat", url_name="end-chat")
    def end_chat(self, request: Request, pk: str | None = None, step_id: str | None = None) -> Response:
        return self._step_moved(step_id, StudyService.end_chat)

    # Make one move on a step of the caller's session (a step of another session is not found)
    def _step_moved(self, step_id: str, move: Callable[[StudyStep], None]) -> Response:
        session = self.get_object()
        step    = get_object_or_404(session.steps, id=step_id)
        return self._moved(session, lambda: move(step))

    # Make one move and answer with the session as it left it, or with why it was refused
    def _moved(self, session: StudySession, move: Callable[[], None]) -> Response:
        try:                            move()
        except StudyRefused as refused: raise ValidationError(refused.problems)
        return self._whole(session.id)


# ================================================================================
# The Participant's Session
# ================================================================================
# Tell a study account's page what to show now
class StudyParticipantView(APIView):
    """
    GET /api/study/session/ => {"session": ...}: nothing yet, a session that is over, or the
                               step a running session is on (`participant_view`)
    """
    permission_classes = [permissions.IsAuthenticated, IsStudyAccount]

    # The page asks every few seconds, so a release, a skip, or the next session shows up on its own
    def get(self, request: Request) -> Response:
        return _shown(request)

# Let a participant continue from the step their session is on
class StudyParticipantCompleteView(APIView):
    """
    POST /api/study/session/steps/<step>/complete/ => continue after a page of text, or after
                                                      a chat that ended normally
    """
    permission_classes = [permissions.IsAuthenticated, IsStudyAccount]

    def post(self, request: Request, step_id: int) -> Response:
        try:                            StudyService.complete(request.user, step_id)
        except StudyRefused as refused: raise ValidationError(refused.problems)
        return _shown(request)

# Let a participant hand in their answers to the questionnaire their session is on
class StudyParticipantResponseView(APIView):
    """
    POST /api/study/session/steps/<step>/response/ => {"answers": {<item id>: <answer>}}

    Answers that are missing or not valid are a 400 with `{"answers": {<item id>: <error>}}`
    (`library.answer_errors`), and nothing is saved.
    """
    permission_classes = [permissions.IsAuthenticated, IsStudyAccount]

    def post(self, request: Request, step_id: int) -> Response:
        body = AnswersSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        try:                              StudyService.answer(request.user, step_id, body.validated_data["answers"])
        except StudyRefused   as refused: raise ValidationError(refused.problems)
        except AnswersRefused as refused: raise ValidationError({"answers": refused.errors})
        return _shown(request)


# What the participant's page shows after a request (never cached: it changes under the page)
def _shown(request: Request) -> Response:
    response = Response(participant_view(request.user))
    response["Cache-Control"] = "private, no-store"
    return response
