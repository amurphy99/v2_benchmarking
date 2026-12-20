"""
REST endpoints for profiles, settings, chat sessions, and the admin tools.
--------------------------------------------------------------------------------
`backend.chat_app.api.views`

Most views act on the logged-in user's own profile (or the first one a caregiver
reaches through `Access`) via `ProfileMixin`, and the chat-session views scope
their lookups with `accessible_chat_sessions`. Participant settings are scoped by
`monitored_profiles`, so a caregiver changes only their own participants. Activity
instructions, account creation, and caregiver links require `is_staff`.

"""
from rest_framework                       import viewsets, generics, mixins, permissions
from rest_framework.response              import Response
from rest_framework.views                 import APIView
from rest_framework_simplejwt.views       import TokenObtainPairView, TokenRefreshView
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.state       import token_backend
from rest_framework.exceptions            import PermissionDenied
from rest_framework.decorators            import action
from rest_framework.exceptions            import ValidationError

from django.contrib.auth import get_user_model
from django.db.models    import Count, F, Max, Q, QuerySet, Prefetch
from django.shortcuts    import get_object_or_404
from django.db.models.deletion import ProtectedError

# Can I move the serializers.py file into this folder ?
from ..models      import Account, Profile, Access, Goal, UserSettings, Reminder, ChatSession, RAGInstructions, Activity, ActivityStateBinding, ProfileEntry, ProfileEvidence, ProfilingJob
from  .serializers import AccountSerializer, ProfileSerializer, AccessSerializer, GoalSerializer, UserSettingsSerializer, ReminderSerializer, ChatSessionSerializer, DownloadDataSerializer, RAGInstructionsSerializer
from  .serializers import AdminCaregiverSerializer, AdminCreateAccountSerializer, AdminProfileSerializer
from  .serializers import ProfileEntrySerializer, ProfileEntryDetailSerializer, ProfilingJobSerializer, ProfileEntryFilterSerializer, ProfilingJobFilterSerializer
from  .serializers import InstructionRevisionSerializer, InstructionRevisionConflict
from  .mixins      import ProfileMixin, accessible_chat_sessions, accessible_profiles, monitored_profiles
from ..helpers.downloadHelpers             import get_download_data
from ..services.session_audio_storage      import create_recording_playback_url
from ..services.activity_services.activity_definitions import DefinitionConflict, request_compilation, preview_instruction, publish_instruction
from ..services.activity_services.schema import (StateDefinition, GoalDefinition, VARIABLE_NAME_PATTERN,
                                               MAX_VARIABLES, MAX_VARIABLE_VALUE_LENGTH)
from ..services.activity_services.composition import MAX_ACTIVITY_STATES
from .serializers import ActivitySerializer, ActivityPublicationSerializer
from ..services.activity_services.activity_composer import preview_activity, publish_activity, delete_activity
from ..services.activity_services.activity_state_specs import request_binding_compilation

# ======================================================================= ===================================
# Single-object endpoints (no list, one-to-one)
# ======================================================================= ===================================
# ToDo: add one-to-one contraints to these
class GoalView(ProfileMixin, generics.RetrieveUpdateAPIView):
    """
    (Might need to do the reset stuff or last start data that is implemented in the model definition...)
    GET  /api/goal/  => fetch the single Goal row for this user
    PUT  /api/goal/  => update target / auto_renew / period / start_date / start_dow
    """
    serializer_class   = GoalSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        profile = self.get_profile()
        goal, _ = Goal.objects.get_or_create(profile=profile)
        return goal

class UserSettingsView(ProfileMixin, generics.RetrieveUpdateAPIView):
    """
    GET  /api/settings/  => fetch the single UserSettings row for this user
    PUT  /api/settings/  => update various fields
    """
    serializer_class   = UserSettingsSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        profile = self.get_profile()
        settings, _ = UserSettings.objects.get_or_create(profile=profile)
        return settings
    
class DownloadDataView(ProfileMixin, generics.RetrieveAPIView):
    """View to request the user's data to download. Returns a formatted string of the user's data."""
    serializer_class   = DownloadDataSerializer
    permission_classes = [permissions.IsAuthenticated]
    
    def get_object(self):
        return self.get_profile()
    
class RAGInstructionsView(generics.RetrieveUpdateAPIView):
    """
    GET  /api/rag/<int:ragid>/  => fetch a single set of RAG instructions
    PUT  /api/rag/<int:ragid>/  => update various fields (admin only)
    """
    serializer_class   = RAGInstructionsSerializer
    permission_classes = [permissions.IsAuthenticated, permissions.IsAdminUser]

    def get_object(self):
        ragid = self.kwargs["ragid"]
        # make instructions global for all users, so no user_id filtering
        instructions = RAGInstructions.objects.get(id=ragid)
        return instructions
    
class ChatSessionView(generics.RetrieveAPIView):
    """
    GET  /api/chatsession/<int:sessionid>/  => fetch a single ChatSession
    """
    serializer_class   = ChatSessionSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        sessionid = self.kwargs["sessionid"]
        sessions = (accessible_chat_sessions(self.request.user)
                    .select_related  ("profile", "image", "audio")
                    .prefetch_related("messages__words", "biomarker_scores"))
        return get_object_or_404(sessions, id=sessionid)

class SessionAudioPlaybackView(APIView):
    """Issue a short-lived playback URL for an authorized session recording."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, sessionid: int) -> Response:
        sessions = accessible_chat_sessions(request.user).select_related("audio")
        session  = get_object_or_404(sessions, id=sessionid)
        audio    = getattr(session, "audio", None)
        if audio is None: return Response({"detail": "This session has no saved recording."}, status=404)

        response = Response({"url": create_recording_playback_url(audio, request)})
        response["Cache-Control"] = "private, no-store"
        return response

# ======================================================================= ===================================
# List + Create
# ======================================================================= ===================================
class ReminderViewSet(ProfileMixin, viewsets.ModelViewSet):
    """
    ToDo: ....
    GET  /api/reminders/  => 
    PUT  /api/reminders/  => 
    """
    serializer_class   = ReminderSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        profile = self.get_profile()
        return Reminder.objects.filter(profile=profile)
    
    def perform_create(self, serializer):
        serializer.save(profile=self.get_profile())
        
class RAGInstructionsViewSet(viewsets.ModelViewSet):
    """
    GET    /api/rags/        => fetch all global RAG instructions (admin only)
    POST   /api/rags/        => create a new global RAG instruction (admin only)
    PUT    /api/rags/<id>/   => update (admin only)
    DELETE /api/rags/<id>/   => delete (admin only)
    """
    serializer_class   = RAGInstructionsSerializer
    permission_classes = [permissions.IsAuthenticated, permissions.IsAdminUser]

    def get_queryset(self):
        # Instructions are now global; return all ordered for display
        return RAGInstructions.objects.order_by("instruction_order", "name")

    def perform_destroy(self, instance):
        """Explain shared-state references instead of failing a protected deletion with HTTP 500."""
        try:
            instance.delete()
        except ProtectedError as error:
            raise ValidationError("This state is used by an activity. Remove its activity bindings before deleting it.") from error

    @action(detail=False, methods=["get"], url_path="authoring-schema")
    def authoring_schema(self, request):
        """Expose goal/timing defaults and shared limits for plain-text variables."""
        schema = StateDefinition.model_json_schema()
        return Response({"schema": schema,
                         "variable_name_pattern": VARIABLE_NAME_PATTERN,
                         "max_variables": MAX_VARIABLES,
                         "max_variable_value_length": MAX_VARIABLE_VALUE_LENGTH,
                         "max_activity_states": MAX_ACTIVITY_STATES,
                         "default_spec": StateDefinition(goals=[GoalDefinition(id="engaged", description="The participant shares something about this topic.", actor="user")]).model_dump()})

    def _definition_action(self, request, operation):
        """Apply staff-only review actions to the exact draft revision shown in the editor."""
        instruction = self.get_object()
        data = InstructionRevisionSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        expected = data.validated_data["expected_revision"]
        try:
            if operation == "preview":
                return Response(preview_instruction(instruction, expected))
            if operation == "compile":
                instruction = request_compilation(instruction.pk, expected)
            else:
                instruction = publish_instruction(instruction.pk, expected, request.user)
        except DefinitionConflict as error:
            raise InstructionRevisionConflict(str(error)) from error
        except ValueError as error:
            raise ValidationError(str(error)) from error
        return Response(self.get_serializer(instruction).data)

    @action(detail=True, methods=["post"], url_path="compile")
    def compile_specification(self, request, pk=None):
        """Request a fresh compiler draft; preserve the current publication."""
        return self._definition_action(request, "compile")

    @action(detail=True, methods=["post"])
    def preview(self, request, pk=None):
        """Preview saved instructions/goals with validated variable values."""
        return self._definition_action(request, "preview")

    @action(detail=True, methods=["post"])
    def publish(self, request, pk=None):
        """Publish the reviewed draft for future activity connections."""
        return self._definition_action(request, "publish")


class ActivityViewSet(viewsets.ModelViewSet):
    """Staff-only activity composition; participant scheduling is a separate stage."""

    serializer_class = ActivitySerializer
    permission_classes = [permissions.IsAuthenticated, permissions.IsAdminUser]

    def get_queryset(self):
        """Load ordered draft bindings without one query per activity card."""
        return Activity.objects.prefetch_related(Prefetch("state_bindings", queryset=ActivityStateBinding.objects.select_related("instruction"))).order_by("name")

    @action(detail=False, methods=["get"], permission_classes=[permissions.IsAuthenticated])
    def published(self, request):
        """List published choices for authenticated chat clients without exposing drafts."""
        publications = Activity.objects.filter(published_revision__gt=0).order_by("name").values(
            "name", "published_definition",
        )
        return Response([
            {"name": row["name"], "title": row["published_definition"].get("title") or row["name"]}
            for row in publications if row["published_definition"].get("states")
        ])

    def perform_destroy(self, instance):
        """Delete a confirmed current activity and protect instructions used elsewhere."""
        data = InstructionRevisionSerializer(data=self.request.data)
        data.is_valid(raise_exception=True)
        try:
            delete_activity(instance.pk, data.validated_data["expected_revision"])
        except DefinitionConflict as error:
            raise InstructionRevisionConflict(str(error)) from error
        except ProtectedError as error:
            raise ValidationError("Some instructions from this activity are still used in another activity. Remove those states from the other activity before deleting this one.") from error

    def _review_action(self, request, publish=False):
        """Validate the reviewed draft/source versions for preview or publication."""
        activity = self.get_object()
        data = (ActivityPublicationSerializer if publish else InstructionRevisionSerializer)(data=request.data)
        data.is_valid(raise_exception=True)
        expected = data.validated_data["expected_revision"]
        try:
            if not publish:
                return Response(preview_activity(activity, expected))
            activity = publish_activity(activity.pk, expected, data.validated_data["source_revisions"], request.user)
        except DefinitionConflict as error:
            raise InstructionRevisionConflict(str(error)) from error
        except ValueError as error:
            raise ValidationError(str(error)) from error
        return Response(self.get_serializer(activity).data)

    @action(detail=True, methods=["post"])
    def preview(self, request, pk=None):
        """Render all included states using published templates and draft activity values."""
        return self._review_action(request)

    @action(detail=True, methods=["post"])
    def publish(self, request, pk=None):
        """Pin the reviewed activity content for future runtime loading."""
        return self._review_action(request, publish=True)

    @action(detail=True, methods=["post"], url_path=r"states/(?P<binding_id>\d+)/compile")
    def compile_state(self, request, pk=None, binding_id=None):
        """Queue goals adapted to the saved values of one state in this activity."""
        activity = self.get_object()
        data = InstructionRevisionSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            updated = request_binding_compilation(activity.pk, int(binding_id), data.validated_data["expected_revision"])
        except DefinitionConflict as error:
            raise InstructionRevisionConflict(str(error)) from error
        except ValueError as error:
            raise ValidationError(str(error)) from error
        return Response(self.get_serializer(updated).data)


# ================================================================================
# Profile memories and profiling status (read-only)
# ================================================================================
class ProfileEntryViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes = [permissions.IsAuthenticated]
    serializer_class   = ProfileEntrySerializer

    def get_serializer_class(self):
        return ProfileEntryDetailSerializer if self.action == "retrieve" else ProfileEntrySerializer

    def get_queryset(self):
        filters = ProfileEntryFilterSerializer(data=self.request.query_params)
        filters.is_valid(raise_exception=True)
        queryset = ProfileEntry.objects.filter(profile__in=accessible_profiles(self.request.user)).with_mention_stats()
        values = filters.validated_data
        if "profile_id" in values: queryset = queryset.filter(profile_id=values["profile_id"])
        if "tag"        in values: queryset = queryset.filter(tags__contains=[values["tag"]])
        if "status"     in values: queryset = queryset.filter(status=values["status"])
        if self.action == "retrieve":
            # Evidence stays nested under an authorized entry; no unrestricted message lookup.
            queryset = queryset.prefetch_related(Prefetch("evidence", queryset=ProfileEvidence.objects.select_related("message")))
        return queryset


class ProfilingJobViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes = [permissions.IsAuthenticated, permissions.IsAdminUser]
    serializer_class   = ProfilingJobSerializer

    def get_queryset(self):
        filters = ProfilingJobFilterSerializer(data=self.request.query_params)
        filters.is_valid(raise_exception=True)
        return ProfilingJob.objects.select_related("session").filter(**filters.validated_data)

# ================================================================================ 
# [Read-Only] ChatSession & Details (messages, biomarkers)
# ================================================================================ 
class ChatSessionViewSet(ProfileMixin, viewsets.ReadOnlyModelViewSet):
    """
    TODO: Should this be protected based on what kind of user you are?
    """
    serializer_class   = ChatSessionSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self): 
        # Filtering objects  
        active  = self.kwargs["active"]
        demo    = self.kwargs["demo"  ]
        
        # Start with the base query (unfiltered by profile)
        objs = (accessible_chat_sessions(self.request.user)
                .select_related("profile", "image", "audio")
                .prefetch_related("messages__words", "biomarker_scores"))

        # Filter for active / inactive chats
        if   int(active) == 0: objs = objs.filter(is_active=False)
        elif int(active) == 1: objs = objs.filter(is_active=True )

        # Filter for demo vs. real data
        if   int(demo) == 0:  objs = objs.exclude(source="demo")
        elif int(demo) == 1:  objs = objs.filter (source="demo")

        # Return ChatSessions ordered by creation date
        return objs.order_by("-date")

# --------------------------------------------------------------------------------
# Return just the most recent ChatSession
# --------------------------------------------------------------------------------
class LatestChatSessionView(ProfileMixin, generics.RetrieveAPIView):
    serializer_class   = ChatSessionSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        profile = self.get_profile()
        return (ChatSession.objects
                .filter(profile=profile)
                .select_related("profile", "image", "audio")
                .prefetch_related("messages__words", "biomarker_scores")
                .order_by("-end_ts")
                .first())

# ======================================================================= ===================================
# Profile Related Views
# ======================================================================= ===================================
class ProfileView(ProfileMixin, generics.RetrieveUpdateAPIView):
    serializer_class   = ProfileSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        return self.get_profile() 
     
class AccountView(generics.RetrieveAPIView):
    serializer_class   = AccountSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        user = self.request.user
        return Account.objects.get(user=user)

# Who the user's profile is shared with (read-only; staff change links on the admin accounts page)
class AccessViewSet(ProfileMixin, viewsets.ReadOnlyModelViewSet):
    serializer_class    = AccessSerializer
    permission_classes  = [permissions.IsAuthenticated]

    def get_queryset(self):
        profile = self.get_profile()
        return Access.objects.filter(profile=profile)


# --------------------------------------------------------------------------------
# Admin Participant Settings
# --------------------------------------------------------------------------------
# Let staff and caregivers list their participants and change their chat settings
class AdminProfileViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """
    GET   /api/admin/profiles/      => participants the user monitors (every one for staff), most recent chat first
    PATCH /api/admin/profiles/<id>/ => change one participant's recording default, language, and avatar
    """
    serializer_class   = AdminProfileSerializer
    permission_classes = [permissions.IsAuthenticated]

    # Monitored profiles with their chat count and latest chat (demo sessions are hidden from admin views)
    def get_queryset(self) -> QuerySet[Profile]:
        real_chats = ~Q(chat_sessions__source="demo")
        return (monitored_profiles(self.request.user)
                .select_related("account__user", "settings_user")
                .annotate(
                    chat_count   = Count("chat_sessions",       filter=real_chats),
                    last_chat_at = Max  ("chat_sessions__date", filter=real_chats),
                )
                .order_by(F("last_chat_at").desc(nulls_last=True), "account__user__username"))


# --------------------------------------------------------------------------------
# Admin Accounts
# --------------------------------------------------------------------------------
# Let staff create a participant or caregiver login (there is no public signup)
class AdminCreateAccountView(generics.CreateAPIView):
    serializer_class   = AdminCreateAccountSerializer
    permission_classes = [permissions.IsAuthenticated, permissions.IsAdminUser]

# Let staff list caregivers and replace the set of participants each one is linked to
class AdminCaregiverViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """
    GET /api/admin/caregivers/      => every non-staff caregiver with their linked participants
    PUT /api/admin/caregivers/<id>/ => {"participant_ids": [...]} becomes that caregiver's full set of links
    """
    serializer_class   = AdminCaregiverSerializer
    permission_classes = [permissions.IsAuthenticated, permissions.IsAdminUser]
    http_method_names  = ["get", "put", "head", "options"]  # PUT only: a request always sends the whole set

    # Non-patient accounts without staff status (staff see everything without links)
    def get_queryset(self) -> QuerySet[Account]:
        return (Account.objects
                .exclude(role="patient")
                .filter(user__is_staff=False)
                .select_related("user")
                .prefetch_related("account_access__profile__account__user")
                .order_by("user__username"))


# ======================================================================= ===================================
# Tokens
# ======================================================================= ===================================
class MyTokenObtainPairSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token["id"        ] = user.id
        token["username"  ] = user.username
        return token
    
    # Extra keys that appear in the JSON response
    def validate(self, attrs):
        data = super().validate(attrs)  # gives you {"refresh": ..., "access": ...}
        data["user"] = {
            "id"        : self.user.id,
            "username"  : self.user.username,
            "first_name": self.user.first_name,
            "last_name" : self.user.last_name,
            "is_staff"  : self.user.is_staff,
        }
        return data

class MyTokenObtainPairView(TokenObtainPairView):
    serializer_class = MyTokenObtainPairSerializer
    
class MyTokenRefreshSerializer(TokenRefreshSerializer):
    def validate(self, attrs):
        data = super().validate(attrs)      # gives {"refresh": ..., "access": ...}
        decoded_payload = token_backend.decode(data['access'], verify=True)
        user_id=decoded_payload['user_id']
        user = get_user_model().objects.get(id=user_id)
        data["user"] = {
            "id"        : user.id,
            "username"  : user.username,
            "first_name": user.first_name,
            "last_name" : user.last_name,
            "is_staff"  : user.is_staff,
        }
        return data
class MyTokenRefreshView(TokenRefreshView):
    permission_classes = (permissions.AllowAny,)
    serializer_class = MyTokenRefreshSerializer
