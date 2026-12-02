"""
REST endpoints for studies: the library, and the protocols built from it.
--------------------------------------------------------------------------------
`backend.chat_app.api.study.views`

Every endpoint here is for staff and researchers only (`mixins.is_researcher`).
The library is every questionnaire and text page a study protocol can use, in
each language it has (`services/study/library.py`). Protocols are one shared
set: any researcher reads, changes, copies, and deletes any of them, and a lock
keeps a finished one as it is.

"""
from rest_framework            import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.request    import Request
from rest_framework.response   import Response
from rest_framework.views      import APIView

# From this project
from ...models                 import StudyProtocol
from ...services.study.library import library_view
from  ..mixins                 import is_researcher
from   .serializers            import StudyProtocolSerializer

# What a copy's name adds to the protocol's own ("Order A (copy)", then "Order A (copy 2)")
STUDY_COPY_SUFFIX = "copy"

# Longest name a protocol can have (`StudyProtocol.name`)
STUDY_PROTOCOL_NAME_MAX_CHARS = StudyProtocol._meta.get_field("name").max_length


# Only staff and researchers reach the study endpoints
# (listed after `IsAuthenticated`, so the user it checks is a real one)
class IsResearcher(permissions.BasePermission):
    def has_permission(self, request: Request, view: APIView) -> bool:
        return is_researcher(request.user)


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

    A locked protocol refuses every change but its lock, and can't be deleted.
    """
    serializer_class   = StudyProtocolSerializer
    permission_classes = [permissions.IsAuthenticated, IsResearcher]
    queryset           = StudyProtocol.objects.select_related("created_by")

    # A new protocol records who made it
    def perform_create(self, serializer: StudyProtocolSerializer) -> None:
        serializer.save(created_by=self.request.user)

    # A locked protocol stays until it is unlocked
    def perform_destroy(self, protocol: StudyProtocol) -> None:
        if protocol.locked: raise ValidationError("This protocol is locked. Unlock it before deleting it.")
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
