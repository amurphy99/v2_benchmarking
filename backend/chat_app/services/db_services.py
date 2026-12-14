"""
Service for working with chat data
--------------------------------------------------------------------------------
`backend.chat_app.services.db_services`

Centralizes transactional writes for sessions, messages, word timing,
biomarkers, recording metadata, and optional assistant playback boundaries.

"""
import logging, time
from datetime import datetime, timezone as datetime_timezone
logger = logging.getLogger(__name__)

# Django imports
from channels.db         import database_sync_to_async
from django.db           import transaction
from django.db.models    import Min, Max
from django.utils        import timezone
from django.contrib.auth import get_user_model

User = get_user_model()

# From this project
from ..models         import ChatSession, SessionAudio, ChatMessage, ReplyNowEvent, ChatBiomarkerScore, ChatWord, UserSettings, LLMTurnLog
from ..api.mixins     import get_profile
from  .               import logging_utils as lu
from  .logging_utils  import RESET, BOLD, UNBOLD, RED

# Helpers
from  .chat_info.topicHelpers   import get_topics
from  .chat_info.emotionHelpers import classify_emotion_with_vader
from  .chat_info.imageHelpers   import get_image_for_topics

# Utilities for conducting the post-chat analysis via LLMs
from .llm.chat_utilities              import normalize_text
from .llm.non_chat.post_chat_analysis import post_chat_analysis
from .activity_services.profiling import enqueue_session_profiling, profile_timezone
from .activity_services.profiling_runner import start_background_profiling


# ================================================================================
# Utility methods for other files to interact with the database
# ================================================================================
class ChatService:
    """
    Most methods here are wrapped as atomic transactions to avoid problems from things like two cuncurrent requests.
    """
    @staticmethod
    @transaction.atomic
    def get_or_create_active_session(
        user,              # Account opening the chat
        *,
        source    : str,   # Client that opened it (`ALLOWED_SOURCES`)
        chat_type : str,   # Chat type its harness runs
        condition : str,   # Cue set ("" when the chat type has none)
        variant   : str,   # Task content ("" when the chat type has none)
    ) -> ChatSession:
        """ Returns the single active ChatSession for the user or creates one if needed. """
        profile = get_profile(user)
        timezone_name, timezone_assumed = profile_timezone(profile)
        session, created = ChatSession.objects.select_for_update().get_or_create(
            profile   = profile,
            source    = source,
            chat_type = chat_type,
            condition = condition,
            variant   = variant,
            is_active = True,
            defaults  = {"timezone_name": timezone_name, "timezone_assumed": timezone_assumed},
        )
        return session

    # Load the patient's initial recording preference for a newly connected session
    @staticmethod
    def get_audio_recording_default(session_id: int) -> bool:
        return bool(ChatSession.objects.values_list("profile__save_audio_by_default", flat=True).get(id=session_id))

    # ===============================================================================
    # Close Session
    # ================================================================================
    @staticmethod
    async def close_session(user_id, session_id, *, username="unknown", source="webapp"):
        """
        NOT an atomic transaction. All of the helpers are atomic, but the slower calls here from
        post-chat analysis and searching for images, so we do those outside of the DB calls.

        TODO: Might still need to do something with the source field...

        """
        logger.info(f"{RED}[DB] Closing ChatSession (ID: {BOLD}{session_id}{UNBOLD}) for {BOLD}{username}{UNBOLD}, source: {BOLD}{source}{UNBOLD}. {RESET}")
        t0 = time.time()

        # Get messages for the session & make sure it is valid
        user, session, valid, messages = await database_sync_to_async(ChatService.prepare_session_for_analysis)(user_id, session_id)
        if not valid: return None
        logger.info(f"{RED}[DB] ChatSession {BOLD}{session.id}{UNBOLD}: valid={BOLD}{valid}{UNBOLD}, num messages={BOLD}{len(messages)}{UNBOLD}. {RESET}")

        # Start profiling independently of summary generation. Its durable job
        # was committed above, and repeated close calls reuse the same background task.
        start_background_profiling()

        # Run a post-chat analysis to fill out the rest of the fields
        analysis = await post_chat_analysis(messages) # summary, topics, sentiment, emotion

        # Save analysis results to the proper database fields
        session = await database_sync_to_async(ChatService.save_session_fields)(
            user, session, messages,
            summary        = analysis.get("summary",     None),
            sentiment      = analysis.get("sentiment",   None),
            emotion        = analysis.get("emotion",     None),
            topics         = analysis.get("topics",      None),
            risk_level     = analysis.get("risk_rating", None),
            risk_reason    = analysis.get("risk_reason", None),
            risk_quotes    = [q.strip() for q in analysis.get("risk_quotes", []) if q and q.strip()],
        )

        # Done
        logger.info(f"{RED}[DB] ChatSession {BOLD}{session_id}{UNBOLD} successfully closed for {BOLD}{user.username}{UNBOLD} in {BOLD}{(time.time()-t0):.2f}s{UNBOLD}. {RESET}")
        return session

    # --------------------------------------------------------------------------------
    # 1) Initial DB actions to do before the async analysis call
    # --------------------------------------------------------------------------------
    @staticmethod
    @transaction.atomic
    def prepare_session_for_analysis(user_id, session_id):
        """Finalize saved messages and queue eligible profiling before slower session analysis."""
        # Get user and session objects with their IDs
        try:
            user    = User       .objects.get(id=   user_id)
            session = ChatSession.objects.get(id=session_id)
        except (User.DoesNotExist, ChatSession.DoesNotExist):
            return None, None, False, []

        # Set session to inactive without replacing an earlier disconnect timestamp
        session.is_active = False
        if session.end_ts is None: session.end_ts = timezone.now()

        # Retrieve messages for the session (includes user & assistant; reuse this so we only need one DB query)
        qs       = ChatMessage.objects.filter(session=session).order_by("ts", "id")
        messages = list(qs)  # converted to a list for object stability

        # If the session has no meaningful content, delete it and return None
        has_user_msgs = any((m.role == "user") and normalize_text(m.content) for m in messages)
        if not has_user_msgs:
            session_id = session.id
            session.delete()  # Cascades to ChatMessage because of foreign key on_delete=CASCADE
            logger.info(f"{lu.RED}[DB] Deleted empty ChatSession id={session_id} for {user.username}{lu.RESET}")
            return None, None, False, []

        # If valid, save the fields we changed & return the messages
        session.save(update_fields=["is_active", "end_ts"])
        # Queue before slower summary/risk analysis, so either workflow can fail independently.
        enqueue_session_profiling(session)
        return user, session, True, messages
    
    # --------------------------------------------------------------------------------
    # 2) Wrapper to do everything from `close_session` AFTER the async await
    # --------------------------------------------------------------------------------
    # One method to wrap with `async_to_sync`
    @staticmethod
    @transaction.atomic
    def save_session_fields(user, session, messages, summary=None, sentiment=None, emotion=None, topics=None, risk_level=None, risk_quotes=None, risk_reason=None):
        # Set the analysis fields 
        topics, sentiment = ChatService.set_analysis_fields(
            session, messages,
            summary=summary, sentiment=sentiment, emotion=emotion, topics=topics,
            risk_level=risk_level, risk_quotes=risk_quotes, risk_reason=risk_reason,
        )

        # Set the other fields to update 
        update_fields = ["image", "taskType", "taskSubtype"]

        # Get an AlbumImage for the session
        album_image = get_image_for_topics(topics)
        session.image = album_image

        # Get the chat type and subtype from the user's profile
        profile = get_profile(user)
        if profile is not None:
            settings = UserSettings.objects.get(profile=profile)
            session.taskType    = settings.taskType
            session.taskSubtype = settings.taskSubtype

        # Save & return the session
        session.save(update_fields=update_fields)
        return session

    # Persist metadata for an object that has already reached durable storage
    @staticmethod
    @transaction.atomic
    def attach_session_audio(session_id: int, artifact: dict[str, object]) -> SessionAudio:
        return SessionAudio.objects.create(session_id=session_id, **artifact)

    # --------------------------------------------------------------------------------
    # Store an idempotent playback boundary for one assistant message in this session
    # --------------------------------------------------------------------------------
    @staticmethod
    @transaction.atomic
    def mark_assistant_playback(session_id: int, message_id: int, state: str) -> bool:
        """
        Record an owned assistant message's client-reported delivery boundary.

        session_id/message_id (int) identify the saved assistant row. state (str)
        is started, finished, or interrupted; both terminal states set end_ts.
        Returns bool ownership acceptance, including duplicate reports. Timestamps
        reflect receipt of the report, not exact device playback or heard words.
        """
        # Grab the associated ChatMessage object (we are supplied with the ID)
        message = (ChatMessage.objects.select_for_update()
                   .filter(id=message_id, session_id=session_id, role="assistant").first())
        if message is None: return False

        # Add a timestamp for the `start_ts` field
        if (state == "started") and (message.start_ts is None):
            message.start_ts = timezone.now()
            message.save(update_fields=["start_ts"])

        # Record the delivery end for completion OR interruption; do not infer full hearing.
        elif (state in {"finished", "interrupted"}) and (message.end_ts is None):
            message.end_ts = timezone.now()
            message.save(update_fields=["end_ts"])

        return True

    # --------------------------------------------------------------------------------
    # Set post-chat analysis fields for the session (summary, topics, sentiment)
    # --------------------------------------------------------------------------------
    @staticmethod
    @transaction.atomic
    def set_analysis_fields(session, messages, summary=None, sentiment=None, emotion=None, topics=None, risk_level=None, risk_quotes=None, risk_reason=None):
        # Get user message text for fallback topic/sentiment calculations
        user_texts   = [normalize_text(m.content) for m in messages if m.role == "user" and normalize_text(m.content)]
        message_text = " ".join(user_texts)

        if not topics  : topics  = get_topics                 (message_text)
        if not emotion : emotion = classify_emotion_with_vader(message_text)

        # Write each field only if a value was provided
        if summary     is not None: session.summary     = summary
        if sentiment   is not None: session.sentiment   = sentiment
        if emotion     is not None: session.emotion     = emotion
        if topics      is not None: session.topics      = topics
        if risk_level  is not None: session.risk_level  = risk_level
        if risk_quotes is not None: session.risk_quotes = risk_quotes
        if risk_reason is not None: session.risk_reason = risk_reason

        session.save(update_fields=["summary", "sentiment", "emotion", "topics", "risk_level", "risk_quotes", "risk_reason"])
        return topics, sentiment


    # --------------------------------------------------------------------------------
    # Manually close an active chat session
    # --------------------------------------------------------------------------------
    @staticmethod
    @transaction.atomic
    def close_any_active_session(user) -> list[dict[str, object]]:
        """Close earlier sessions and queue their activity profiling before a new chat opens."""
        profile = get_profile(user)
        sessions = list(ChatSession.objects.select_for_update().filter(profile=profile, is_active=True))
        closed   = []
        end_ts   = timezone.now()

        # Release the one-active-session constraint before scheduling slow analysis
        for session in sessions:
            session.is_active = False
            session.end_ts    = session.end_ts or end_ts
            session.save(update_fields=["is_active", "end_ts"])
            enqueue_session_profiling(session)
            closed.append({"id": session.id, "source": session.source})

        return closed

    # Mark one session inactive before its slower post-chat analysis starts
    @staticmethod
    @transaction.atomic
    def deactivate_session(session_id: int) -> bool:
        """Persist session closure and its profiling job together after staged turns are saved."""
        session = ChatSession.objects.select_for_update().filter(id=session_id).first()
        if session is None: return False

        session.is_active = False
        session.end_ts    = session.end_ts or timezone.now()
        session.save(update_fields=["is_active", "end_ts"])
        # The primary consumer has flushed staged utterances before calling this helper.
        enqueue_session_profiling(session)
        return True
        
    # ================================================================================
    # Message & Biomarker Score Helpers
    # ================================================================================
    # `reply_now` command audit events
    @staticmethod
    def add_reply_now_event(
        session_id: int,  # ChatSession the command is from
        *,
        origin          : str,                # Who sent it (client or consumer)
        received_at,                          # Timestamp we received the control message at
        response_mode   : str,                # Response mode the chat was in: "automatic" | "manual"
        requested_by_id : int | None = None,  # ID of the user who requested it (could be the client or an admin)
        command_id      : str | None = None,  # ID of the command
    ) -> ReplyNowEvent:
        if       isinstance(received_at, (int, float)): received_at = datetime.fromtimestamp(received_at, tz=datetime_timezone.utc)
        elif not isinstance(received_at, datetime    ): received_at = timezone.now()
        return ReplyNowEvent.objects.create(
            session_id      = session_id,
            origin          = origin,
            received_at     = received_at,
            response_mode   = response_mode,
            requested_by_id = requested_by_id,
            command_id      = command_id,
        )

    # Messages
    @staticmethod
    def add_message(session_id, role, text, *, start_ts=None, end_ts=None):
        session = ChatSession.objects.get(id=session_id)
        return ChatMessage.objects.create(session=session, role=role, content=text, start_ts=start_ts, end_ts=end_ts)

    # Save the matching user/assistant turn together so a failed second write cannot split it
    @staticmethod
    @transaction.atomic
    def add_exchange(session_id: int, user_text: str, assistant_text: str) -> tuple[ChatMessage, ChatMessage]:
        session       = ChatSession.objects.get   (id=session_id)
        user_message  = ChatMessage.objects.create(session=session, role="user",      content=user_text     )
        assistant_msg = ChatMessage.objects.create(session=session, role="assistant", content=assistant_text)
        return user_message, assistant_msg
    
    # Biomarker Scores (might need to make a separate version if we decide to call this from anywhere else)
    # It is fine to pass the session here because we get the session from `add_biomarker_spans_bulk`
    # TODO: IDK what types to set for the timestamps
    @staticmethod
    def add_biomarker(session: ChatSession, score_type: str, score: float, message: ChatMessage | None = None, start_ts = None, end_ts = None):
        return ChatBiomarkerScore.objects.create(
            session    = session,
            score_type = score_type,
            score      = score,
            message    = message,
            start_ts   = start_ts,
            end_ts     = end_ts,
        )
    
    # Biomarker scores (in bulk)
    # Each span is a dict: {"score_type", "score", "start_ts", "end_ts"}
    # `message_id` may be None (e.g. audio-window scores not bound to an utterance)
    @staticmethod
    def add_biomarker_spans_bulk(session_id, message_id, spans: list):
        if not spans: return
        session = ChatSession.objects.get(id=session_id)
        ChatBiomarkerScore.objects.bulk_create([
            ChatBiomarkerScore(
                session    = session,
                message_id = message_id,
                score_type = s["score_type"],
                score      = s["score"],
                start_ts   = s.get("start_ts"),
                end_ts     = s.get("end_ts"),
            ) for s in spans
        ])

    # --------------------------------------------------------------------------------
    # Word-level STT timestamps for a confirmed user message
    # --------------------------------------------------------------------------------
    @staticmethod
    @transaction.atomic
    def add_words_bulk(message_id: int, words: list[dict[str, object]]) -> None:
        """
        Bulk-insert ChatWord records for a committed user message (confidence is optional).
        words: [{"word": str, "start": datetime, "end": datetime, "confidence": float}, ...]
        Also sets the parent `ChatMessage` object's utterance-level start and end timestamps.
        """
        if not words: return

        message = ChatMessage.objects.select_for_update().get(id=message_id)
        ChatWord.objects.bulk_create([
            ChatWord(message_id=message_id, word=w["word"], start_ts=w["start"], end_ts=w["end"], index=i, confidence=w.get("confidence"))
            for i, w in enumerate(words)
        ])

        # Derive the utterance's start and end timestamps from the associated words
        bounds = message.words.aggregate(start_ts=Min("start_ts"), end_ts=Max("end_ts"))
        message.start_ts = bounds["start_ts"]
        message.end_ts   = bounds[  "end_ts"]
        message.save(update_fields=["start_ts", "end_ts"])



    # ================================================================================
    # ChatListener Helpers
    # ================================================================================
    @staticmethod
    def get_session_info(session_id):
        # Pull session + profile + account + user + settings in one DB query
        session = (
            ChatSession.objects
                .select_related("profile", "profile__account", "profile__account__user", "profile__settings_user")
                .get(id=session_id)
        )

        return {
            "session" : session,
            "profile" : session.profile,
            "account" : session.profile.account,
            "user"    : session.profile.account.user,
            "settings": getattr(session.profile, "settings_user", None),
        }
    
    # Get the starting timestamp of a session
    @staticmethod
    @database_sync_to_async
    def get_start_ts(session):
        biomarker_ts = session.biomarker_scores.aggregate(min_ts=Min("ts"))["min_ts"]
        message_ts   = session.messages        .aggregate(min_ts=Min("ts"))["min_ts"]
        timestamps   = [ts for ts in [biomarker_ts, message_ts] if ts is not None]
        return min(timestamps) if timestamps else None

    # LLM Turn Logs
    @staticmethod
    def log_llm_turn(*, session_id, user_id, activity_name, turn_index, user_text_length, state_before, state_after, same_state_turn_count, forced_state_transition, total_latency_ms, agents_data):
        """
        Saves one LLMTurnLog row for a completed multi-agent activity chat turn.
        All fields are keyword-only. Missing FK IDs are handled gracefully.
        """

        session = None
        user    = None
        try:
            if session_id: session = ChatSession.objects.get(id=session_id)
        except ChatSession.DoesNotExist:
            logger.warning(f"[DB] log_llm_turn: ChatSession id={session_id} not found.")
        try:
            if user_id: user = User.objects.get(id=user_id)
        except User.DoesNotExist:
            logger.warning(f"[DB] log_llm_turn: User id={user_id} not found.")

        LLMTurnLog.objects.create(
            session                 = session,
            user                    = user,
            activity_name           = activity_name,
            turn_index              = turn_index,
            user_text_length        = user_text_length,
            state_before            = state_before,
            state_after             = state_after,
            same_state_turn_count   = same_state_turn_count,
            forced_state_transition = forced_state_transition,
            total_latency_ms        = total_latency_ms,
            agents_data             = agents_data,
        )
