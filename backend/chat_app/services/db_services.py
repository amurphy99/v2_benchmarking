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
from ..models         import ChatSession, SessionAudio, ChatMessage, ReplyNowEvent, ChatBiomarkerScore, ChatWord, UserSettings, LLMTurnLog, ChatRun, TaskSnapshot
from ..api.mixins     import get_profile
from  .               import logging_utils as lu
from  .logging_utils  import RESET, BOLD, UNBOLD, RED
from ..websocket.harnesses.languages import CHAT_LANGUAGES, DEFAULT_CHAT_LANGUAGE, ChatLanguage

# Helpers
from  .chat_info.topicHelpers   import get_topics
from  .chat_info.emotionHelpers import classify_emotion_with_vader
from  .chat_info.imageHelpers   import get_image_for_topics

# Utilities for conducting the post-chat analysis via LLMs
from .llm.chat_utilities              import normalize_text
from .llm.non_chat.post_chat_analysis import post_chat_analysis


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
        user,  # Account opening the chat
        *,

        # What runs
        source    : str,              # Client that opened it (`ALLOWED_SOURCES`)
        chat_type : str,              # Chat type its harness runs
        condition : str,              # Cue set ("" when the chat type has none)
        variant   : str,              # Task content ("" when the chat type has none)
        features  : dict[str, bool],  # The chat type's shared features as it starts, each on or off ({} when it has none)
        prop      : str,              # The level its avatar's prop starts at ("" when the chat type has no prop setting)

        # How the client started it
        avatar    : str,          # Avatar it showed ("" when the client left it out)
        subtitles : bool | None,  # Subtitles on at the start (None when the client left it out)
        language  : str,          # Language the chat runs in (the profile's, or US English when its chat type lacks that one)

        # Where it belongs
        study_step_id : int | None = None,  # The study session step it runs as (None for a chat outside a session)
    ) -> ChatSession:
        """
        Returns the single active ChatSession for the user or creates one if needed. A new
        session starts in debug mode when the profile's switch is on. A chat that runs a
        condition or a variant (a task chat) records them on its `ChatRun`, with the shared
        features and the prop level it starts with, its starting setup, and the language it
        runs in; other chats have none. A reused session keeps the setup it started with.

        A study session step's chat always records a run, which names the step, and never
        starts in debug mode.
        """
        # The active session that ran exactly this, if there is one (only the session row is
        # locked: Postgres can't lock the missing run of a chat without one)
        profile  = get_profile(user)
        has_run  = bool(condition or variant) or (study_step_id is not None)
        ran      = {"run__condition": condition, "run__variant": variant, "run__study_step_id": study_step_id} if has_run else {"run__isnull": True}
        session  = (ChatSession.objects.select_for_update(of=("self",))
                    .filter(profile=profile, source=source, chat_type=chat_type, is_active=True, **ran).first())
        if session is not None: return session

        # A new session, and its run with it
        debug_mode = profile.debug_mode and (study_step_id is None)
        session    = ChatSession.objects.create(profile=profile, source=source, chat_type=chat_type, debug_mode=debug_mode)
        if has_run:
            ChatRun.objects.create(
                session       = session,
                condition     = condition,
                variant       = variant,
                features      = features,
                prop          = prop,
                avatar        = avatar,
                subtitles     = subtitles,
                language      = language,
                study_step_id = study_step_id,
            )
        return session

    # Load the language the participant's profile is set to, before their chat's harness is built
    @staticmethod
    def get_profile_language(user: User) -> str:
        return get_profile(user).language

    # Load the language a session's chat ran in, for the analysis that follows it
    @staticmethod
    def get_session_language(session_id: int) -> ChatLanguage:
        """
        Only a task chat's run records one. A chat without a run ran in US English, and so
        did an older run holding a tag no chat runs in (it saved the profile's setting).
        """
        recorded = ChatRun.objects.filter(session_id=session_id).values_list("language", flat=True).first()
        return CHAT_LANGUAGES.get(recorded, CHAT_LANGUAGES[DEFAULT_CHAT_LANGUAGE])

    # Load the patient's initial recording preference for a newly connected session
    @staticmethod
    def get_audio_recording_default(session_id: int) -> bool:
        return bool(ChatSession.objects.values_list("profile__save_audio_by_default", flat=True).get(id=session_id))

    # Load whether the patient's profile has biomarker analysis turned on, for a newly connected session
    @staticmethod
    def get_run_biomarkers(session_id: int) -> bool:
        return ChatSession.objects.values_list("profile__run_biomarkers", flat=True).get(id=session_id)

    # Load whether the patient's profile has post-chat analysis turned on, for a closing session
    @staticmethod
    def get_run_post_chat_analysis(session_id: int) -> bool:
        return ChatSession.objects.values_list("profile__run_post_chat_analysis", flat=True).get(id=session_id)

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

        # With the participant's analysis switched off, no summary, topics, sentiment, or risk are kept
        if not await database_sync_to_async(ChatService.get_run_post_chat_analysis)(session_id):
            session = await database_sync_to_async(ChatService.save_session_task_type)(user, session)
            logger.info(f"{RED}[DB] ChatSession {BOLD}{session_id}{UNBOLD} closed without post-chat analysis for {BOLD}{user.username}{UNBOLD} in {BOLD}{(time.time()-t0):.2f}s{UNBOLD}. {RESET}")
            return session

        # Run a post-chat analysis in the chat's language to fill out the rest of the fields
        language = await database_sync_to_async(ChatService.get_session_language)(session_id)
        analysis = await post_chat_analysis(messages, language) # summary, topics, sentiment, emotion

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

        # A study step's attempt is kept even when the participant never spoke (its step counts
        # every attempt), closed here without any analysis
        has_user_msgs = any((m.role == "user") and normalize_text(m.content) for m in messages)
        if (not has_user_msgs) and ChatRun.objects.filter(session=session, study_step__isnull=False).exists():
            session.save(update_fields=["is_active", "end_ts"])
            logger.info(f"{lu.RED}[DB] Kept ChatSession id={session.id} without participant speech: it is an attempt at a study step.{lu.RESET}")
            return None, None, False, []

        # If the session has no meaningful content, delete it and return None
        if not has_user_msgs:
            session_id = session.id
            session.delete()  # Cascades to ChatMessage because of foreign key on_delete=CASCADE
            logger.info(f"{lu.RED}[DB] Deleted empty ChatSession id={session_id} for {user.username}{lu.RESET}")
            return None, None, False, []

        # If valid, save the fields we changed & return the messages
        session.save(update_fields=["is_active", "end_ts"])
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

        # Get an AlbumImage for the session
        session.image = get_image_for_topics(topics)
        session.save(update_fields=["image"])

        # Then the chat type and subtype
        return ChatService.save_session_task_type(user, session)

    # Copy the user's chat type and subtype onto a closing session (analyzed or not)
    @staticmethod
    @transaction.atomic
    def save_session_task_type(user: User, session: ChatSession) -> ChatSession:
        profile = get_profile(user)
        if profile is not None:
            settings = UserSettings.objects.get(profile=profile)
            session.taskType    = settings.taskType
            session.taskSubtype = settings.taskSubtype
        session.save(update_fields=["taskType", "taskSubtype"])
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
    def mark_assistant_playback(
        session_id : int,       # Session the reply belongs to
        message_id : int,       # The assistant message the client reported on
        state      : str,       # "started" or "finished"
        at         : datetime,  # When the client's report reached the backend (the moment it records)
    ) -> bool:
        """
        We can't actually track when TTS playback starts or ends on any of the frontend
        clients from the backend, but they have the option of sending us messages to
        inform us when playback has started and/or ended. When we get those messages,
        we add the time each one arrived to the associated assistant ChatMessage entry
        in the DB (not the time of this save, which can wait for the database).
        """
        # Grab the associated ChatMessage object (we are supplied with the ID)
        message = (ChatMessage.objects.select_for_update()
                   .filter(id=message_id, session_id=session_id, role="assistant").first())
        if message is None: return False

        # Add a timestamp for the `start_ts` field
        if (state == "started") and (message.start_ts is None):
            message.start_ts = at
            message.save(update_fields=["start_ts"])

        # Add a timestamp for the `end_ts` field
        elif (state == "finished") and (message.end_ts is None):
            message.end_ts = at
            message.save(update_fields=["end_ts"])

        return True

    # Replace an assistant reply's timing record (once the client reports its audio started)
    @staticmethod
    def save_reply_timing(session_id: int, message_id: int, timing: dict[str, object]) -> None:
        ChatMessage.objects.filter(id=message_id, session_id=session_id, role="assistant").update(timing=timing)

    # Keep only the words the user heard of a reply whose audio was cut off
    @staticmethod
    @transaction.atomic
    def cut_off_reply(
        session_id : int,       # Session the reply belongs to
        message_id : int,       # The assistant message whose audio was cut off
        content    : str,       # The words the user heard, marked as cut off
        unsaid     : str,       # The rest of the reply, which was never said
        at         : datetime,  # When the voice stopped
    ) -> None:
        """
        The reply was saved whole before its audio went out. One that had started playing
        ends when its voice stopped; one nobody heard keeps no playback times.
        """
        message = ChatMessage.objects.select_for_update().get(id=message_id, session_id=session_id, role="assistant")
        message.content = content
        message.unsaid  = unsaid
        if (message.start_ts is not None) and (message.end_ts is None): message.end_ts = at
        message.save(update_fields=["content", "unsaid", "end_ts"])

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
        profile = get_profile(user)
        sessions = list(ChatSession.objects.select_for_update().filter(profile=profile, is_active=True))
        closed   = []

        # Release the one-active-session constraint before scheduling slow analysis
        # (a chat still open when its account starts another never ended normally, and its
        # connection may be long gone, so it ends when it was last used rather than now)
        for session in sessions:
            session.is_active  = False
            session.end_ts     = session.end_ts or session.last_used_at
            session.end_reason = session.end_reason or "disconnected"
            session.save(update_fields=["is_active", "end_ts", "end_reason"])
            closed.append({"id": session.id, "source": session.source})

        return closed

    # Mark one session inactive before its slower post-chat analysis starts
    @staticmethod
    @transaction.atomic
    def deactivate_session(session_id: int, end_reason: str) -> bool:
        session = ChatSession.objects.select_for_update().filter(id=session_id).first()
        if session is None: return False

        # The first reason recorded stays (a normal end records its own as it happens)
        session.is_active  = False
        session.end_ts     = session.end_ts or timezone.now()
        session.end_reason = session.end_reason or end_reason
        session.save(update_fields=["is_active", "end_ts", "end_reason"])
        return True

    # Record how a chat ended as it ends, ahead of the teardown that closes its session
    @staticmethod
    def record_end_reason(session_id: int, end_reason: str) -> None:
        """
        Saving a recording can keep a closing session open for seconds. Whatever asks
        whether a chat is over (a study step's Continue) reads the reason, not `is_active`.
        """
        ChatSession.objects.filter(id=session_id, end_reason="").update(end_reason=end_reason)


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

    # Save one message and its optional task snapshot together
    @staticmethod
    @transaction.atomic
    def add_message(
        session_id    : int,                    # Session owning the message and snapshot
        role          : str,                    # Message author
        text          : str,                    # Final message text
        *,
        start_ts      : datetime | None = None,  # Optional speech boundary
        end_ts        : datetime | None = None,  # Optional speech boundary
        task_snapshot : dict | None     = None,  # Private task state for this reply
        timing        : dict | None     = None,  # How long this reply took (`reply_timing.py`)
        source        : str             = "",    # How the message came about ("backchannel"; "" for an ordinary one)
    ) -> ChatMessage:
        session = ChatSession.objects.get(id=session_id)
        message = ChatMessage.objects.create(session=session, role=role, content=text, start_ts=start_ts, end_ts=end_ts, timing=timing, source=source)
        if task_snapshot is not None: ChatService.save_task_snapshot(session_id, task_snapshot)
        return message

    # Save the matching user/assistant turn together so a failed second write cannot split it
    @staticmethod
    @transaction.atomic
    def add_exchange(
        session_id     : int,                # Session owning both messages
        user_text      : str,                # Finalized participant speech
        assistant_text : str,                # Generated reply
        *,
        task_snapshot  : dict | None = None,  # Private task state saved with this exchange
        timing         : dict | None = None,  # How long the reply took (`reply_timing.py`)
    ) -> tuple[ChatMessage, ChatMessage]:
        session       = ChatSession.objects.get   (id=session_id)
        user_message  = ChatMessage.objects.create(session=session, role="user",      content=user_text                    )
        assistant_msg = ChatMessage.objects.create(session=session, role="assistant", content=assistant_text, timing=timing)
        if task_snapshot is not None: ChatService.save_task_snapshot(session_id, task_snapshot)
        return user_message, assistant_msg
    
    # Store private task history on the task chat's run (only task harnesses send one)
    @staticmethod
    def save_task_snapshot(session_id: int, snapshot: dict) -> None:
        TaskSnapshot.objects.update_or_create(run=ChatRun.objects.get(session_id=session_id), defaults={"data": snapshot})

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
        # Pull session + profile + account + user + settings + run in one DB query
        # (`session_info` reads the run in async code, where an unloaded relation can't be fetched)
        session = (
            ChatSession.objects
                .select_related("profile", "profile__account", "profile__account__user", "profile__settings_user", "run")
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
