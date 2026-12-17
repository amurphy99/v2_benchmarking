"""
Main WebSocket controller for a live chat session. 
--------------------------------------------------------------------------------
`backend.chat_app.websocket.consumers.consumers`

TODO: Change the config stuff later as the other platforms (robots) get updated (e.g.
      the stuff like `use_backend_STT`, etc.).

"""
import asyncio, collections, logging, time
logger = logging.getLogger(__name__)

# Django
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from channels.db                import database_sync_to_async as db_s2a

# From this project
from ...models                             import ChatRun, ChatSession
from ...services                           import logging_utils as lu
from ...services.db_services               import ChatService
from ...services.study.sessions            import StudyRefused, StudyService
from  ..harnesses.registry                 import ChatTypeRejected, build_harness
from  ..services.bg_helpers                import fire_and_log
from  ..services.chatHelpers               import ChatHandler
from  ..services.chat_state                import StagedUtteranceBuffer
from  ..services.speech.stt.speechProvider import SpeechToTextProvider

from chat_app.websocket.services.speech.audio_clock    import AudioClock
from chat_app.websocket.services.speech.audio_recorder import SessionAudioRecorder
from chat_app.websocket.services.speech.voice_activity import VoiceDetector
from chat_app.services.session_audio_storage           import delete_recording

# Consumer-specific utilities
from .utils   .logging      import ChatConsumerLogging as log
from .utils   .groups       import claim_primary_connection, join_chat_consumer_groups, leave_all_groups, PRIMARY_REPLACED_CLOSE_CODE
from .handlers.ch_events    import handle_ws_command, forward_payload_to_client
from .handlers.ws_events    import handle_receive_json
from .processing.idle       import IdleTimer

# Close code for a refused chat selection, starting setup, or study step (`CLIENT_PROTOCOL.md` §1)
CHAT_TYPE_REJECTED_CLOSE_CODE = 4005

# The starting setup's query values, as a task chat's run saves them ("": left out)
CHAT_RUN_AVATARS   = frozenset({""} | {value for value, _label in ChatRun.AVATAR_CHOICES})
CHAT_RUN_SUBTITLES = {"": None, "on": True, "off": False}


# ================================================================================
# ChatConsumer
# ================================================================================
class ChatConsumer(AsyncJsonWebsocketConsumer):
    # How many recent messages to keep for the LLM
    MAX_CONTEXT = 30

    # ================================================================================
    # Connect
    # ================================================================================
    async def connect(self):
        # Initialize all per-session state attributes (also called on disconnect to reset them)
        self._init_response_state()
        self._close_scheduled = False
        self.user             = self.scope.get("user")
        self.source           = self.scope.get("source", "unknown")
        self.harness          = None
        self.session          = None
        self.session_id       = None
        self.context_buffer   = []
        self.stt_provider     = None
        self.primary_group    = None
        self.end_reason       = None             # How the backend ended the chat (None until it does; `disconnect` saves it)
        self.study_step_id    = None             # The study session step the chat runs as (None outside a session)
        self.idle             = IdleTimer(self)  # Pauses, then ends, a chat nobody uses (started once the chat is set up)

        # --------------------------------------------------------------------------------
        # 1) Authenticate before accepting connection
        # --------------------------------------------------------------------------------
        # Custom "unauth" code
        if not self.user.is_authenticated:
            await self.close(code=4001); return
        if self.source == "unknown":
            await self.close(code=4002); return

        # The avatar and subtitles the client started with (a task chat's run saves them)
        avatar, subtitles = self.scope["avatar"], self.scope["subtitles"]
        if (avatar not in CHAT_RUN_AVATARS) or (subtitles not in CHAT_RUN_SUBTITLES):
            logger.warning(f"{lu.CC_MAIN} Refused a chat connection: unrecognized setup (avatar {avatar!r}, subtitles {subtitles!r}).{lu.RESET}")
            await self.close(code=CHAT_TYPE_REJECTED_CLOSE_CODE); return

        # The chat the client asked for (the `ws/chat/activity/` route fixes the type)
        chat_type          = self.scope["url_route"]["kwargs"].get("chat_type", self.scope["chat_type"])
        condition, variant = self.scope["condition"], self.scope["variant"]

        # A study account's chat runs as the step its session is on (None for a chat outside a session)
        try: step_chat = await db_s2a(StudyService.chat_for)(self.user, self.scope["study_step"], (chat_type, condition, variant))
        except StudyRefused as exc:
            logger.warning(f"{lu.CC_MAIN} Refused a chat connection: {exc}.{lu.RESET}")
            await self.close(code=CHAT_TYPE_REJECTED_CLOSE_CODE); return

        # Outside a study session: the client's own choices, the profile's language, and the task's reveal
        features, prop   = None, None
        subtitles_on     = CHAT_RUN_SUBTITLES[subtitles]
        self.show_reveal = True
        if step_chat is None: profile_language = await db_s2a(ChatService.get_profile_language)(self.user)

        # A step supplies the whole chat instead: what runs, each feature switch, its prop's level, its
        # session's language, and how it is shown, so the participant's browser never learns the condition
        # (a step's "" is a chat type without that option, which a client leaves out)
        else:
            chat_type, condition, variant = step_chat.chat_type, (step_chat.condition or None), (step_chat.variant or None)
            features, prop                = step_chat.features,  step_chat.prop
            avatar, subtitles_on          = (step_chat.avatar or avatar), step_chat.subtitles
            profile_language              = step_chat.language
            self.show_reveal              = step_chat.show_reveal
            self.study_step_id            = step_chat.step_id

        # Build the chat type's harness for the avatar the client shows (a chat type can fit its prop to it)
        try: self.harness = build_harness(self, chat_type, condition, variant, profile_language, features, prop, avatar)
        except ChatTypeRejected as exc:
            logger.warning(f"{lu.CC_MAIN} Refused a chat connection: {exc}.{lu.RESET}")
            await self.close(code=CHAT_TYPE_REJECTED_CLOSE_CODE); return

        # The language the whole chat runs in: its speech recognition, LLM calls, and voice
        # (the profile's when the chat type has it, and US English otherwise)
        self.language = self.harness.language

        # Get the user information and any additional parameters sent in the URL (e.g. "source" here)
        # Configuration based on the source platform for the chat
        self.use_backend_STT = (self.source == "webapp")  # Send the user text to the frontend so it can see it too
        self.use_backend_TTS = (self.source == "webapp")  # Should the ChatHandler reply with audio bytes as well as text

        # "automatic" replies on every finalized utterance; "manual" waits for an explicit command
        # qtrobot starts manual so the robot itself decides when to reply
        self.response_mode = "manual" if (self.source == "qtrobot") else "automatic"

        # Accept the connection
        await self.accept()
        log.log_connect(self.user, self.source)
        
        # --------------------------------------------------------------------------------
        # 2) Load or create an active session & Prepare the 'context_buffer'
        # --------------------------------------------------------------------------------
        # TODO: Change this back (and fix whatever was wrong) so that we CAN reconnect to old chats
        # Close any currently-active session for this user (to avoid clashes between multiple connections)
        closed_sessions = await db_s2a(ChatService.close_any_active_session)(self.user)
        for closed in closed_sessions:
            fire_and_log(
                ChatService.close_session(self.user.id, closed["id"], username=self.user.username, source=closed["source"]),
                name=f"connect::close-stale-session-{closed['id']}",
            )

        # Load the most recent active session for this user (it records what runs, and how it started)
        self.session = await db_s2a(ChatService.get_or_create_active_session)(
            self.user,
            source        = self.source,
            chat_type     = self.harness.NAME,
            condition     = self.harness.condition,
            variant       = self.harness.variant,
            features      = {name: feature.on for name, feature in self.harness.features.items()},
            prop          = self.harness.prop_level,
            avatar        = avatar,
            subtitles     = subtitles_on,
            language      = self.language.code,
            study_step_id = self.study_step_id,
        )
        self.session_id = self.session.id

        # Debug mode (the profile's switch when the session was created) also sends this client
        # each reply's timing, and the control state a listener's command changes
        self.debug_mode = self.session.debug_mode

        # Load existing messages
        # TODO: This behavior is for resuming existing chats; doesn't do anything here yet
        recent = await db_s2a(lambda: list(self.session.messages.all().order_by("-ts")[: self.MAX_CONTEXT - 1])[::-1])()

        # TODO: I added the timestamps in just now for biomarker scores, but I actually don't really like how this works at the moment...
        # Actually since I want to remove the "resume" chat thing, probably don't need to do this with the context buffer (loading in old data)
        self.context_buffer = [(m.role, m.content, m.ts.timestamp()) for m in recent]
        
        # Adding one default message at the start of the chat every time (so I have a reference timestamp before every user message)
        # (the chat type's harness picks the line, or leaves it out)
        if self.harness.CONTEXT_OPENER is not None:
            self.context_buffer = [("assistant", self.harness.CONTEXT_OPENER, time.time())] + self.context_buffer

        # --------------------------------------------------------------------------------
        # 3) Finish setup (groups & STT)
        # --------------------------------------------------------------------------------
        # Define group ("room") names & join them
        await join_chat_consumer_groups(self)

        # Create speech provider instance (the chat's language picks its recognizer), and the clock
        # that dates the user's audio (the words, the recording, and the biomarkers share it)
        self.audio_clock      = AudioClock()
        self.stt_provider     = SpeechToTextProvider(consumer=self, loop=asyncio.get_running_loop(), language=self.language, clock=self.audio_clock)
        self.streaming_active = True

        # The voice detector hears the same audio, and only watches (a study session's chat runs without it;
        # a debug-mode client sees each voice start and stop)
        self.voice_detector = VoiceDetector(self.audio_clock, study=(self.study_step_id is not None), send=(self.send_json if self.debug_mode else None))

        # Rolling audio chunk buffer for audio biomarkers
        # Contains: (first sample on the audio clock, raw_pcm_bytes). Pruned by processing.audio
        self._audio_chunks = collections.deque()

        # Setup the audio recorded and toggle control for audio saving1
        # NOTE: Audio is always recorded for an entire chat, it is either saved or discarded when the
        #       chat ends based on the default setting the user has + whether or not an admin user
        #       changed that toggle mid-chat.
        self.save_audio     = await db_s2a(ChatService.get_audio_recording_default)(self.session_id)
        self.audio_recorder = SessionAudioRecorder(self.session_id, self.audio_clock)

        # Biomarkers run only when the profile has them turned on, and only in a language
        # their models can score (fixed for the whole chat)
        biomarkers_on       = await db_s2a(ChatService.get_run_biomarkers)(self.session_id)
        self.run_biomarkers = biomarkers_on and self.language.biomarkers
        if biomarkers_on and (not self.run_biomarkers):
            logger.info(f"{lu.CC_MAIN} Biomarkers are skipped for this chat: their models can't score {lu.CC_H}{self.language.code}{lu.CC_R}.{lu.RESET}")

        # A fully initialized connection takes ownership only after it is ready to receive
        # traffic. Any older primary socket for this user is closed with a dedicated code.
        await claim_primary_connection(self)

        # The chat type's harness starts once its session and STT are ready
        snapshot = self.harness.history_view()
        if snapshot is not None: await db_s2a(ChatService.save_task_snapshot)(self.session_id, snapshot)
        await self.harness.start()

        # A quiet web app chat pauses and ends on its own (`processing/idle.py`; a robot's chat never does)
        if self.use_backend_STT: self.idle.start()

        # Log the successful connection
        log.log_connect_done(self.user, self.session.id,
                             config={"chat_type": self.harness.NAME, "condition": self.harness.condition, "variant": self.harness.variant,
                                     "language": self.language.code, "backend_STT": self.use_backend_STT, "backend_TTS": self.use_backend_TTS, "response_mode": self.response_mode,
                                     "biomarkers": self.run_biomarkers, "debug_mode": self.debug_mode, "study_step": self.study_step_id,
                                     "voice_detector": self.voice_detector.on})
    
    # ================================================================================
    # Disconnect
    # ================================================================================
    async def disconnect(self, code):
        """
        TODO: Originally had pausing/resuming in here, but for now disconnects always end the chat.
        """
        # Guard for double calls when we are already closing
        if getattr(self, "_close_scheduled", False): return
        self._close_scheduled = True

        # Shut down the STT provider, and the idle timer so it can't pause or end a chat that is closing
        if getattr(self, "stt_provider", None): self.stt_provider.shutdown()
        if getattr(self, "idle",         None): self.idle.stop()

        # Stop the harness's cues so none of their timers starts a turn during teardown
        harness = getattr(self, "harness", None)
        if harness is not None:
            try: harness.stop()
            except Exception: logger.exception(f"{lu.CC_MAIN} Failed to stop the chat type's harness.{lu.RESET}")

        # Notify listeners that the user has disconnected
        try: await self._broadcast_stream_status("ended")
        except Exception: pass

        # Cancel any pending response task (LLM -> TTS tasks)
        pending = getattr(self, "_pending_response_task", None)
        if pending and not pending.done():
            pending.cancel()
            await asyncio.gather(pending, return_exceptions=True)

        reply_task = getattr(self, "_reply_now_task", None)
        if (reply_task is not None) and (not reply_task.done()):
            reply_task.cancel()
            await asyncio.gather(reply_task, return_exceptions=True)

        manual_task = getattr(self, "_manual_response_task", None)
        if (manual_task is not None) and (not manual_task.done()):
            manual_task.cancel()
            await asyncio.gather(manual_task, return_exceptions=True)

        # Snapshot IDs (don't pass model instances into background tasks)
        user       = getattr(self,    "user",     None)
        session    = getattr(self,    "session",  None)
        user_id    = getattr(user,    "id",       None)
        session_id = getattr(session, "id",       None)
        username   = getattr(user,    "username", None)

        # Flush any staged utterances to DB before post-chat analysis runs
        # (awaited so the message exists before close_session queries for it)
        staged = getattr(self, "_staged_utterances", None)
        if staged:
            try: await ChatHandler.flush_staged_utterances(self)
            except Exception: logger.exception(f"{lu.CC_MAIN} Failed to save staged utterances during disconnect.{lu.RESET}")

        # --------------------------------------------------------------------------------
        # Finalize the user-only recording or discard its temporary WAV
        # --------------------------------------------------------------------------------
        audio_artifact = None
        recorder = getattr(self, "audio_recorder", None)
        if recorder is not None:
            try: audio_artifact = await asyncio.to_thread(recorder.finalize, persist=getattr(self, "save_audio", False))
            except Exception: logger.exception(f"{lu.CC_MAIN} {lu.RED}Warning:{lu.CC_R} Failed to save session recording.{lu.RESET}")

        # Attach stored-object metadata before slower background session analysis
        if audio_artifact and session_id:
            try: await db_s2a(ChatService.attach_session_audio)(session_id, audio_artifact.as_dict())
            except Exception:
                logger.exception(f"{lu.CC_MAIN} {lu.RED}Warning:{lu.CC_R} Failed to attach session recording metadata.{lu.RESET}")
                try: await asyncio.to_thread(delete_recording, audio_artifact.storage_backend, audio_artifact.object_key)
                except Exception: logger.exception(f"{lu.CC_MAIN} Failed to clean up the unattached recording object.{lu.RESET}")

        # --------------------------------------------------------------------------------
        # Close the ChatSession in the DB
        # --------------------------------------------------------------------------------
        # A chat that never reached `end_chat` ended because its connection did
        if user_id and session_id:
            await db_s2a(ChatService.deactivate_session)(session_id, getattr(self, "end_reason", None) or "disconnected")
            fire_and_log(ChatService.close_session(
                user_id, session_id,
                username = username,
                source   = getattr(self, "source", "unknown"),
            ), name=f"disconnect::close-session-{session_id}")

        # Leave groups while connection attributes are still available
        await leave_all_groups(self, log)

        # Reset all per-session attributes for the next connection
        self.session        = None
        self.context_buffer = []
        self._init_response_state()

        log.log_disconnect(user, session_id, code)


    # ================================================================================
    # Handle incoming & outgoing WebSocket communication
    # ================================================================================
    # Overall communication handler; all incoming messages come through here first
    async def receive_json(self, data: object, **kwargs: object) -> None:
        await handle_receive_json(self, data)

    # --------------------------------------------------------------------------------
    # Group Event Handlers
    # --------------------------------------------------------------------------------
    # Receives commands from listener consumers
    # Forwards payloads to websocket client (catches our own broadcasts and forwards them)
    async def ws_command         (self, event): await handle_ws_command        (self, event)
    async def ws_broadcast       (self, event): await forward_payload_to_client(self, event)
    async def ws_monitor         (self, event): await forward_payload_to_client(self, event)
    async def ws_recording_status(self, event): pass  # Primary consumer echoes its own broadcast; no action needed

    # A listener just joined: send it the chat type's task panel view (nothing for a chat type without one)
    async def ws_listener_joined(self, event: dict) -> None:
        view = self.harness.monitor_view()
        if view is not None: await self.channel_layer.send(event["reply_channel"], {"type": "ws.task_monitor", "data": view})

    # A study session control ended this chat: its step was skipped or restarted, or its session ended
    # (`services/study/sessions.py`)
    async def ws_end_chat(self, event: dict) -> None:
        await self.end_chat(announce=True, reason="listener")

    # A newer primary connection for this account has taken ownership of live chat traffic.
    async def ws_session_replaced(self, event):
        if event.get("replacement_channel") == self.channel_name: return
        logger.info(f"{lu.CC_MAIN} Primary chat connection replaced for user {getattr(self.user, 'id', None)}.{lu.RESET}")
        await self.close(code=PRIMARY_REPLACED_CLOSE_CODE)

    # --------------------------------------------------------------------------------
    # Broadcast Helpers
    # --------------------------------------------------------------------------------
    # Relays chat messages
    async def _broadcast_room(self, payload):
        await self.channel_layer.group_send(self.room_group, {"type": "ws.broadcast", "payload": payload})

    # Relays biomarker scores
    async def _broadcast_monitor(self, payload):
        await self.channel_layer.group_send(self.monitor_group, {"type": "ws.monitor", "payload": payload})

    # Broadcasts stream status changes ("active" | "paused" | "ended") to listeners
    async def _broadcast_stream_status(self, status: str):
        await self.channel_layer.group_send(self.monitor_group, {"type": "ws.stream_status", "data": {"status": status}})

    # Broadcasts recording toggle state (True = will save at end) to listeners
    async def _broadcast_recording_state(self, enabled: bool):
        await self.channel_layer.group_send(self.monitor_group, {"type": "ws.recording_status", "data": {"enabled": enabled}})

    # Broadcasts the complete canonical control state to every listener
    async def _broadcast_control_state(self, state: dict[str, object]) -> None:
        await self.channel_layer.group_send(self.monitor_group, {"type": "ws.control_state", "data": state})

    # Broadcasts the chat type's task panel view to every listener (its harness calls this after a change)
    async def broadcast_task_monitor(self, view: dict[str, object]) -> None:
        await self.channel_layer.group_send(self.monitor_group, {"type": "ws.task_monitor", "data": view})


    # ================================================================================
    # Additional Helpers
    # ================================================================================
    # Request a staged response without blocking the WebSocket receive loop
    def reply_now(self) -> asyncio.Task[str | None]:
        barrier = self.stt_provider.create_audio_barrier()
        return ChatHandler.request_reply_now(self, barrier)

    # Start a reply the chat type's harness asked for (None while another reply owns the turn)
    def request_harness_turn(self) -> asyncio.Task[str | None] | None:
        return ChatHandler.request_harness_turn(self)

    # Answer the words staged while nothing could reply (listening was paused, or a reply was playing)
    async def answer_staged(self) -> None:
        await ChatHandler.answer_staged(self)

    # Stop a reply the user is hearing, because they took the turn (it is trimmed to the words heard)
    def cut_off_reply(self, response_id: int) -> None:
        ChatHandler.cut_off_reply(self, response_id)

    # End the chat: save why, send the task's reveal after a normal end (and `chat_ended` to announce it), close
    async def end_chat(self, *, announce: bool, reason: str) -> None:
        """
        Every end the backend decides comes here, with its reason
        (`ChatSession.END_REASON_CHOICES`). The normal ones are the client's own
        `end_chat`, a reply that ends the chat, and whoever monitors the chat ending it
        (a listener's `end_chat` command, or a study session control). A chat nobody used
        ends here too (`processing/idle.py`). The first one wins: a chat already ending
        isn't ended again.

        It starts the teardown, so each step logs its own failure and the socket still
        closes (`disconnect` runs from there, and saves the reason if this couldn't). The
        reason is saved first, since the teardown can take seconds and whoever asks whether
        the chat is over reads it. Only a normal end sends the task's reveal (a chat that
        went idle never finished its task, and its study step offers another try), and a
        study step can keep the reveal from the client as well.
        """
        if self.end_reason is not None: return
        self.end_reason = reason

        try: await db_s2a(ChatService.record_end_reason)(self.session_id, reason)
        except Exception: logger.exception(f"{lu.CC_MAIN} Failed to save how the chat ended; closing anyway.{lu.RESET}")

        try:
            view = self.harness.reveal_view() if (self.show_reveal and (reason in ChatSession.NORMAL_END_REASONS)) else None
            if view is not None: await self.send_json({"type": "task_reveal", "data": view})
            if announce:         await self.send_json({"type": "chat_ended"})
        except Exception: logger.exception(f"{lu.CC_MAIN} Failed to send the chat's last frames; closing anyway.{lu.RESET}")
        await self.close(code=1000)

    # --------------------------------------------------------------------------------
    # Persist the literal command before scheduling the response it requested
    # --------------------------------------------------------------------------------
    async def accept_reply_now(self, metadata: dict[str, object]) -> asyncio.Task[str | None]:
        # Add an audio barrier so STT can finish processing relevant user speech while the DB task runs
        barrier = self.stt_provider.create_audio_barrier()
        requested_by_id = metadata.get("requested_by_id")
        if not isinstance(requested_by_id, int):
            requested_by_id = getattr(getattr(self, "user", None), "id", None)

        # Record a row for this `reply_now` command in the database
        await db_s2a(ChatService.add_reply_now_event)(
            self.session_id,
            origin          = metadata.get("origin", "primary_client"),
            received_at     = metadata.get("received_at"),
            response_mode   = self.response_mode,
            requested_by_id = requested_by_id,
            command_id      = metadata.get("command_id"),
        )
        return ChatHandler.request_reply_now(self, barrier)

    # --------------------------------------------------------------------------------
    # Speak supplied text independently of STT/staged-response coordination
    # --------------------------------------------------------------------------------
    def speak_response(self, response: str) -> asyncio.Task:
        # Cancel a pending (generic) response task if there is one
        pending = getattr(self, "_pending_response_task", None)
        if (pending is not None) and (not pending.done()): pending.cancel()

        # Cancel a pending (manual) response task if there is one
        previous = getattr(self, "_manual_response_task", None)
        if (previous is not None) and (not previous.done()): previous.cancel()

        # Begin the new response task
        task = fire_and_log(ChatHandler.respond_to_user(self, response), name="chat::manual_response")
        self._manual_response_task = task
        return task

    # --------------------------------------------------------------------------------
    # Session State Attributes
    # --------------------------------------------------------------------------------
    def _init_response_state(self):
        """
        Initialize (or reset) all per-session state attributes. 
        Called in connect() and disconnect().
        """
        # Conveniently access the LLMs last response (for 'repeat_last_response()')
        self.last_response            = None

        # Turn-taking / overlapped speech (reset per user utterance by audio biomarkers)
        self.overlapped_speech_count  = 0.0    # TODO: Need to track down everywhere this is tracked, probably can delete...
        self.overlapped_speech_events = []     # List of timestamps (TODO: Add this to the DB somehow?)

        # Response task state
        self._staged_utterances        = StagedUtteranceBuffer()    # Utterances received since the last successful assistant response 
        self._pending_response_task    = None                       # Current 'asyncio.Task' for '_execute_response'
        self._pending_response_trigger = None                       # "automatic", "reply_now", or "harness" for cancellation policy
        self._manual_response_task     = None                       # Current admin-supplied or repeated response task
        self._reply_now_task           = None                       # Coordinator retaining a forced-reply request across retries
        self._reply_now_generation     = 0                          # Newer reply requests supersede older queue boundaries
        self._stt_progress_revision    = 0                          # Meaningful interim/final progress (lets a response drop a stale mood update)
        self._stage_lock               = asyncio.Lock()             # Serializes final-transcript scheduling decisions
        self._response_lock            = asyncio.Lock()             # Gives one response task ownership of staged text
        self._reply_timings            = {}                         # Saved replies' timing, by response ID, until the client reports their audio started

        # Replies cut off partway through their audio (`services/reply_cut_off.py`)
        self._sent_replies    = {}    # Replies whose audio the backend sent, by response ID, until each finishes or is cut off
        self._cut_off_pending = None  # The cut-off report the next reply attempt waits for
        self._cut_off         = None  # What the next reply attempt is told about a reply that was cut off
        self._avatar_quiet_at = None  # When the avatar last stopped talking (a wait counts from then, if the user spoke over it)

        # Chat status tracking (not always used)
        self.streaming_active = False  # True while STT stream is active (paused state)
        self._tts_streaming   = False  # True while audio chunks are actively being sent to the frontend
