"""
REST endpoints for profiles, settings, chat sessions, and the admin tools.
--------------------------------------------------------------------------------
`backend.chat_app.api.views`

Most views act on the logged-in user's own profile (or the first one a caregiver
reaches through `Access`) via `ProfileMixin`, and the chat-session views scope
their lookups with `accessible_chat_sessions`. Participant settings are scoped by
`monitored_profiles`, so a caregiver or a researcher changes only their own
participants. Activity instructions, account creation, and the links between
those accounts and participants require `is_staff`.

A study account never receives its own chats, since participants share its login
(`mixins.py`): the chat views give it none, and its data download is refused.

"""
from rest_framework                       import viewsets, generics, mixins, permissions
from rest_framework.request               import Request
from rest_framework.response              import Response
from rest_framework.views                 import APIView
from rest_framework_simplejwt.views       import TokenObtainPairView, TokenRefreshView
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.state       import token_backend
from rest_framework.exceptions            import PermissionDenied

from django.contrib.auth import get_user_model
from django.db.models    import Count, F, Max, Q, QuerySet
from django.shortcuts    import get_object_or_404

# Can I move the serializers.py file into this folder ?
from ..models      import Account, Profile, Access, Goal, UserSettings, Reminder, ChatSession, RAGInstructions, Activity
from  .serializers import AccountSerializer, ProfileSerializer, AccessSerializer, GoalSerializer, UserSettingsSerializer, ReminderSerializer, ChatSessionSerializer, ChatSessionSummarySerializer, DownloadDataSerializer, RAGInstructionsSerializer
from  .serializers import AdminCaregiverSerializer, AdminCreateAccountSerializer, AdminProfileSerializer
from  .mixins      import ProfileMixin, accessible_chat_sessions, monitored_profiles, monitors_participants, owns_study_account
from ..helpers.downloadHelpers             import get_download_data
from ..services.session_audio_storage      import create_recording_playback_url
from ..services.session_task_history       import session_task_history
from ..websocket.harnesses.map_task.harness import MAP_TASK_VARIANTS
from ..websocket.harnesses.map_task.maps    import map_file_previews
from rag_vectorstore.services.vdb_services import index_single_instruction, delete_instruction_embeddings

# What ran, each an optional exact-match filter on the session list, and where it is stored
# (a task chat's condition and variant are on its `ChatRun`; a chat without one has neither)
SESSION_RUN_FIELDS = {"chat_type": "chat_type", "condition": "run__condition", "variant": "run__variant"}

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

    # The file holds every chat on the profile, so a study account (shared by participants) gets none
    def get_object(self):
        if owns_study_account(self.request.user): raise PermissionDenied("A study account can't download its chats.")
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
                    .select_related  ("profile", "image", "audio", "run")
                    .prefetch_related("messages__words", "biomarker_scores"))
        return get_object_or_404(sessions, id=sessionid)


# Private task materials and results, scoped to staff or whoever monitors the participant
class SessionTaskHistoryView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    # A participant must not receive the follower map or the avatar's private constraints
    def get(self, request: Request, sessionid: int) -> Response:
        if not monitors_participants(request.user): raise PermissionDenied("Task history is available to staff, and to linked caregivers and researchers.")
        session = get_object_or_404(accessible_chat_sessions(request.user), id=sessionid)
        response = Response(session_task_history(session))
        response["Cache-Control"] = "private, no-store"
        return response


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

    def perform_create(self, serializer):
        # For now, always use the 'memory_activity'
        activity = Activity.objects.get(name="memory_activity")
        instance = serializer.save(activity=activity)

        # Vector DB update
        try:
            index_single_instruction(instance)
        except Exception as e:
            print(f"[VectorDB] Failed to index new instruction {instance.id}: {e}")

    def perform_update(self, serializer):
        instance = serializer.save()

        # Update the vector store for this instruction
        try:
            index_single_instruction(instance)
        except Exception as e:
            print(f"[VectorDB] Failed to update embedding for instruction {instance.id}: {e}")

    def perform_destroy(self, instance):
        inst_id = instance.id

        # Delete chunks from vector DB first
        try:
            delete_instruction_embeddings(inst_id)
        except Exception as e:
            print(f"[VectorDB] Failed to delete embeddings for {inst_id}: {e}")

        # Delete from default DB
        instance.delete()

# ================================================================================ 
# [Read-Only] ChatSession & Details (messages, biomarkers)
# ================================================================================ 
class ChatSessionViewSet(ProfileMixin, viewsets.ReadOnlyModelViewSet):
    """
    A list carries each chat's summary: its transcript, scores, and recording stay
    out, so a page listing many chats loads only what its cards and filters show.
    One chat (`.../<id>/`) comes in full, like `ChatSessionView`.

    TODO: Should this be protected based on what kind of user you are?
    """
    permission_classes = [permissions.IsAuthenticated]

    # Each chat's summary in a list, or one chat in full
    def get_serializer_class(self) -> type[ChatSessionSummarySerializer]:
        return ChatSessionSummarySerializer if (self.action == "list") else ChatSessionSerializer

    def get_queryset(self): 
        # Filtering objects  
        active  = self.kwargs["active"]
        demo    = self.kwargs["demo"  ]
        
        # Start with the base query (unfiltered by profile), joining the profile each chat nests
        objs = accessible_chat_sessions(self.request.user).select_related("profile__account__user", "profile__settings_user", "profile__goal", "image", "run")

        # A list counts each chat's messages (distinct: access rows repeat); one chat loads them
        if self.action == "list": objs = objs.annotate(message_count=Count("messages", distinct=True))
        else:                     objs = objs.select_related("audio").prefetch_related("messages__words", "biomarker_scores")

        # Filter for active / inactive chats
        if   int(active) == 0: objs = objs.filter(is_active=False)
        elif int(active) == 1: objs = objs.filter(is_active=True )

        # Filter for demo vs. real data
        if   int(demo) == 0:  objs = objs.exclude(source="demo")
        elif int(demo) == 1:  objs = objs.filter (source="demo")

        # Optional exact matches on what ran (`?chat_type=map_task&variant=demo`; "" matches sessions without one)
        for field, lookup in SESSION_RUN_FIELDS.items():
            if field not in self.request.query_params: continue
            value = self.request.query_params[field]
            match = Q(**{lookup: value})
            if (value == "") and (field != "chat_type"): match |= Q(run__isnull=True)
            objs = objs.filter(match)

        # Return ChatSessions ordered by creation date
        return objs.order_by("-date")

# --------------------------------------------------------------------------------
# Return just the most recent ChatSession
# --------------------------------------------------------------------------------
class LatestChatSessionView(ProfileMixin, generics.RetrieveAPIView):
    serializer_class   = ChatSessionSerializer
    permission_classes = [permissions.IsAuthenticated]

    # The latest of the chats the user may reach on their profile (none for a study account)
    def get_object(self):
        profile = self.get_profile()
        return (accessible_chat_sessions(self.request.user)
                .filter(profile=profile)
                .select_related("profile", "image", "audio", "run")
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

# Let staff list caregivers and researchers, and replace the set of participants each one is linked to
class AdminCaregiverViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """
    GET /api/admin/caregivers/      => every non-staff caregiver and researcher with their role and linked participants
    PUT /api/admin/caregivers/<id>/ => {"participant_ids": [...]} becomes that account's full set of links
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

# Let staff check every Map Task map file: both maps drawn from it, or why it doesn't load
class MapTaskMapsView(APIView):
    """
    GET /api/map-task/maps/ => every file in `websocket/harnesses/map_task/maps/`, read fresh
                               from disk (`maps.map_file_previews`)

    Staff only: it shows the avatar's map, which a participant must never see.
    """
    permission_classes = [permissions.IsAuthenticated, permissions.IsAdminUser]

    # Every map file, the ones clients can pick first
    def get(self, request: Request) -> Response:
        return Response(map_file_previews(MAP_TASK_VARIANTS))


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
