"""
REST endpoints for running studies: the library of questionnaires and screens.
--------------------------------------------------------------------------------
`backend.chat_app.api.study.views`

Every endpoint here is for staff and researchers only (`mixins.is_researcher`).
The library is every questionnaire and screen file a study protocol can use, in
each language it has (`services/study/library.py`).

"""
from rest_framework          import permissions
from rest_framework.request  import Request
from rest_framework.response import Response
from rest_framework.views    import APIView

# From this project
from ...services.study.library import library_view
from  ..mixins                 import is_researcher


# Only staff and researchers reach the study endpoints
# (listed after `IsAuthenticated`, so the user it checks is a real one)
class IsResearcher(permissions.BasePermission):
    def has_permission(self, request: Request, view: APIView) -> bool:
        return is_researcher(request.user)


# --------------------------------------------------------------------------------
# Library
# --------------------------------------------------------------------------------
# Let staff and researchers read every questionnaire and screen a protocol can use
class StudyLibraryView(APIView):
    """
    GET /api/study/library/ => {"languages", "questionnaires", "screens"}: every file,
                               whole, in each language it has
    """
    permission_classes = [permissions.IsAuthenticated, IsResearcher]

    # The files as they were loaded when the backend started
    def get(self, request: Request) -> Response:
        return Response(library_view())
