""" 
Utilities for processing chat messages & getting LLM responses. 
--------------------------------------------------------------------------------
`backend.chat_app.websocket.services.chatHelpers`

Process the users message & reply with the LLM ASAP. This file handles various
methods for doing so -- I should probably update the documentation here a little
bit...

NOTE: Message ID is included so frontends can respond letting us know when
      playback starts and ends (and we can save timestamps for the message).

NOTE: A reply is saved before its audio goes out, so its audio can be cut off
      partway: newer speech cancels it, the chat type's harness stops it because
      the user took the turn (`cut_off_reply`), or the client drops it on a pause.
      The reply is then trimmed to the words the user heard, in the DB and in the
      context (`reply_cut_off.py`), and each reply attempt starts from that.

TODO: When a `reply_now` event is received and we don't see any new user text,
      since the assistants last successful response, we should add some context
      to the response request -- something as simple as "the user hasn't
      responded since your last message..."

"""
from __future__  import annotations
from channels.db import database_sync_to_async as db_s2a
from time        import time                   as now_ts

import json, logging, asyncio
logger = logging.getLogger(__name__)

# From this project
from ...services                      import logging_utils as lu
from ...services.db_services          import ChatService
from ...services.logging_utils        import RESET, BOLD, UNBOLD, ORANGE
from ...services.step_timing          import collect_steps
from  ..biomarkers.callbacks          import process_audio_biomarkers, process_text_biomarkers
from  ..consumers.processing.messages import commit_backchannel, commit_chat_exchange, commit_chat_message
from  ..consumers.processing.stream   import set_streaming_active
from  ..harnesses.avatar              import send_avatar_plan, send_mood
from  ..harnesses.base                import TurnAttempt
from   .bg_helpers                    import fire_and_log, trace_await
from   .reply_cut_off                 import clear_cut_off_note, context_for_attempt, expect_cut_off, settle_cut_off, track_sent_reply
from   .reply_timing                  import start_reply_timing, track_reply_timing
from   .speech.stt.audio_queue        import AudioBarrier
from   .speech.tts.tts_streaming      import synthesize_and_stream_tts

# Import the class for type checking
from typing import Callable, TYPE_CHECKING
if TYPE_CHECKING:
    from ...models              import ChatMessage
    from  ..consumers.consumers import ChatConsumer
    from  ..harnesses.avatar    import AvatarPlan, ResponseMood
    from  ..harnesses.base      import ResponseOutcome, ResponseTrigger, SpeechRoute
    from   .chat_state          import HeldFor
    from   .reply_cut_off       import SentReply
    from   .reply_timing        import ReplyTiming

# Configuration constants
REPLY_BARRIER_TIMEOUT_SEC = 2.0  # Maximum wait for Google to return (and stage) final results for the audio before `reply_now`


# ================================================================================
# ChatHandler
# ================================================================================
class ChatHandler:
    """
    Static class with methods for handling chat interactions between the user and system.

    Direct frontend transcriptions and backend STT final results both enter through
    `stage_and_schedule`. It stages the utterance and creates a cancellable response
    task. Meaningful interim STT progress cancels that task so continued speech can be
    accumulated before responding.
    """
    # ================================================================================
    # Stage utterance + schedule a cancellable response task
    # ================================================================================
    @staticmethod
    async def stage_and_schedule(
        consumer  : ChatConsumer,                    # Active chat that owns staging and response state
        text      : str,                             # Finalized utterance text to stage
        timestamp : float,                           # When its final arrived (a text client's own time), echoed to the primary frontend
        words     : list[dict[str, object]] | None,  # Google word timing data, absent for direct text
    ) -> None:
        """
        Stage one finalized utterance atomically and choose the response-task owner.
        We use a "forced-reply coordinator" to handle retries while the response-task
        is active. Otherwise (or if we are in automatic mode), we start the normal
        cancellable response task.

        The chat type's harness is asked first what the words are (`route_speech`).
        Words said over its reply may be only a sign of listening, which is saved on
        its own and gets no reply, or may wait staged until that reply has played.
        """
        async with consumer._stage_lock:
            if getattr(consumer, "_close_scheduled", False): return

            # 1) A sign of listening said over the avatar's voice is saved on its own, and nothing else happens
            route = consumer.harness.route_speech(text)
            if route == "backchannel":
                message = await commit_backchannel(consumer, text, now_ts())
                if words: fire_and_log(db_s2a(ChatService.add_words_bulk)(message.id, words), name="stage_and_schedule::backchannel_words")
                return

            # 2) Stage text and word metadata atomically, before the first await
            #    (with what its reply has to wait for, which the reply's timing reports)
            consumer._staged_utterances.append(text=text, words=words, timestamp=timestamp, held_for=ChatHandler._held_for(consumer, route))

            # A final result is always meaningful STT progress. It must invalidate any
            # response attempt whose snapshot did not contain this utterance
            # (words that wait for the reply being heard leave that reply alone)
            if route == "reply": ChatHandler.note_stt_progress(consumer)

            # 3) If this is using STT from the backend, also send the utterance back to the frontend
            if consumer.use_backend_STT:
                await consumer.send(json.dumps({"type": "user_utt", "data": text, "time": timestamp}))

            # Log an update
            # TODO: Might want to do this somewhere else with the text content included ?
            logger.info((f"{ORANGE}[ChatHandler] "
                         f"response_mode={BOLD}{consumer.response_mode}{UNBOLD}, "
                         f"backend_TTS={BOLD}{consumer.use_backend_TTS}{UNBOLD}. {RESET}"))

            # Words that wait stay staged: the harness asks for their reply once its own has played
            if route == "hold": return

            # Finish cancelling any response invalidated above before deciding who owns the next attempt
            task = consumer._pending_response_task
            if (task is not None) and (not task.done()):
                await asyncio.gather(task, return_exceptions=True)

            # Disconnect flush owns anything staged while the frontend send was pending
            if getattr(consumer, "_close_scheduled", False): return

            # Forced-reply coordinator handles retries while it is active (including when in pause-and-listen mode)
            coordinator = getattr(consumer, "_reply_now_task", None)
            if (coordinator is not None) and (not coordinator.done()): return

            # When in "Pause & Listen" mode, we still stage and echo user text, but we don't auto-respond
            if consumer.response_mode == "manual": return

            # While listening is paused, the words wait staged (`answer_staged` answers them on resume)
            if not consumer.streaming_active: return

            # Create a new cancellable automatic response task
            consumer._pending_response_trigger = "automatic"
            consumer._pending_response_task = asyncio.create_task(ChatHandler._execute_response(consumer), name="chat::pending_response")

    # What a finished utterance's reply has to wait for ("" when it can start at once)
    @staticmethod
    def _held_for(consumer: ChatConsumer, route: SpeechRoute) -> HeldFor:
        if route == "hold":                    return "avatar"
        if consumer.response_mode == "manual": return "manual"
        if not consumer.streaming_active:      return "paused"
        return ""

    # Answer the words staged while listening was paused, now that it resumed (newer speech cancels it)
    @staticmethod
    async def answer_staged(consumer: ChatConsumer) -> None:
        """
        A reply to them while paused would never be heard. Nothing starts while automatic
        replies are off, nothing is staged, or another reply owns the turn.
        """
        async with consumer._stage_lock:
            replies = (consumer._pending_response_task, consumer._reply_now_task, consumer._manual_response_task)
            if consumer._close_scheduled or (consumer.response_mode == "manual") or (not consumer._staged_utterances): return
            if any((task is not None) and (not task.done()) for task in replies):                                    return

            consumer._pending_response_trigger = "automatic"
            consumer._pending_response_task    = fire_and_log(ChatHandler._execute_response(consumer), name="chat::resumed_response")

    # --------------------------------------------------------------------------------
    # STT progress (invalidate outdated response snapshots when we get new speech)
    # --------------------------------------------------------------------------------
    @staticmethod
    def note_stt_progress(consumer: ChatConsumer, *, cancel: bool = True) -> bool:
        # Advance the STT revision and report whether a live response task was cancelled
        # NOTE: We don't cancel response tasks stemming from a `reply_now` command
        consumer._stt_progress_revision += 1

        # While the chat type weighs speech against the reply being heard, it decides what stops that reply
        if not cancel: return False
        task      =  getattr(consumer, "_pending_response_task",    None)
        is_forced = (getattr(consumer, "_pending_response_trigger", None) == "reply_now")
        if (task is not None) and (not task.done()) and (not task.cancelling()) and (not is_forced):
            task.cancel(); return True
        else:              return False

    # --------------------------------------------------------------------------------
    # Forced reply coordination
    # --------------------------------------------------------------------------------
    @staticmethod
    def request_reply_now(consumer: ChatConsumer, barrier: AudioBarrier) -> asyncio.Task[str | None]:
        # Register a forced reply without blocking the consumer's receive loop
        consumer._reply_now_generation += 1
        generation = consumer._reply_now_generation

        # Repeated commands replace the older request with a newer queue boundary
        previous = getattr(consumer, "_reply_now_task", None)
        if (previous is not None) and (not previous.done()): previous.cancel()

        pending = getattr(consumer, "_pending_response_task", None)
        if (pending is not None) and (not pending.done()): pending.cancel()

        manual = getattr(consumer, "_manual_response_task", None)
        if (manual is not None) and (not manual.done()): manual.cancel()

        task = fire_and_log(
            ChatHandler._coordinate_reply_now(consumer, barrier, generation),
            name=f"chat::reply_now::{generation}",
        )
        consumer._reply_now_task = task
        return task

    # ================================================================================
    # Retain forced-reply intent until a stable staged snapshot completes
    # ================================================================================
    @staticmethod
    async def _coordinate_reply_now(consumer: ChatConsumer, barrier: AudioBarrier, generation: int) -> str | None:
        """
        Helps manage responses that were requested via the `reply_now` control message.

        The `generation` integer value serves as an ID for the current `reply_now` task.
        It has it's own attribute on the main `ChatConsumer`, separate from the one used
        for responses from `response_mode == "automatic"`. Unlike the automatic
        responses, these cannot be cancelled by receving new STT results; only when
        explicit cancellations happen (e.g., a `pause_and_listen` control message or if
        the chat has been ended).

        The `barrier` was queued right after the last audio received before the request.
        It ends the Google stream there, so Google finalizes the user's last words right
        away instead of waiting for trailing silence, and it resolves once those final
        results are staged. A client that replies the moment the user stops talking (QT's
        Enter key) would otherwise get a reply without its last utterance, and that text
        would show up a turn late.

        """
        # Wait until everything said before the request has been finalized and staged
        try: await barrier.wait(timeout=REPLY_BARRIER_TIMEOUT_SEC)
        except asyncio.TimeoutError: logger.warning("%s reply_now STT flush timed out; using finalized text available.", ORANGE)
        except RuntimeError as exc:  logger.warning("%s reply_now STT flush unavailable: %s", ORANGE, exc)

        # --------------------------------------------------------------------------------
        # Respond from the staged utterances (retrying if the response task is cancelled)
        # --------------------------------------------------------------------------------
        # Request versioning is used to supersede any rapid duplicate commands we get
        while generation == consumer._reply_now_generation:
            # 1) Nothing staged by now means nothing was said since the last reply
            if not consumer._staged_utterances:
                logger.info("%s reply_now completed with no finalized user text.%s", ORANGE, RESET)
                return None

            # 2) Create a response task labeled with the trigger type (`reply_now`)
            consumer._pending_response_trigger = "reply_now"
            response_task = asyncio.create_task(ChatHandler._execute_response(consumer, trigger="reply_now"), name="chat::forced_response")
            consumer._pending_response_task = response_task

            # 3) Wait for the response task to finish (LLM generation + TTS if required)
            #    (adhere to explicit cancellations via the `generation` even after we get the result)
            result = (await asyncio.gather(response_task, return_exceptions=True))[0]
            if generation != consumer._reply_now_generation: return None

            # If the response task was cancelled normally, we retry here; otherwise we forward a BaseException
            if isinstance(result, asyncio.CancelledError): continue
            if isinstance(result, BaseException         ): raise result

            # 4) Respond to new speech that arrived while the forced `reply_now` response was running
            #    (the completed snapshot was already consumed, the one we grab here is new)
            if result:
                if consumer.response_mode == "automatic" and consumer._staged_utterances.snapshot():
                    consumer._pending_response_trigger = "automatic"
                    consumer._pending_response_task = asyncio.create_task(ChatHandler._execute_response(consumer), name="chat::pending_response")
            return result

        return None

    # --------------------------------------------------------------------------------
    # Flush staged utterances before disconnect finishes
    # --------------------------------------------------------------------------------
    @staticmethod
    async def flush_staged_utterances(consumer: ChatConsumer) -> object | None:
        """
        Combine any accumulated staged utterances into a single user message and commit
        it to DB + context buffer before disconnect analysis begins.

        TODO: I feel like there are a lot of places where we need to look at if the words
              are getting saved before they are cleared...
        """
        async with consumer._stage_lock:
            async with consumer._response_lock:
                snapshot = consumer._staged_utterances.snapshot()
                if not snapshot: return None

                # Concatenate text from all of the users turns
                combined_text  = " ".join(item.text for item in snapshot)
                combined_words = [word for item in snapshot for word in item.words]
                combined_ts    = now_ts()

                # Update the DB and context buffer
                msg = await commit_chat_message(consumer, role="user", text=combined_text, timestamp=combined_ts)
                consumer._staged_utterances.consume(snapshot)

                if (combined_words) and (msg):
                    fire_and_log(
                        db_s2a(ChatService.add_words_bulk)(msg.id, combined_words),
                        name="flush_staged_utterances::add_words_bulk",
                    )
                return msg

    # --------------------------------------------------------------------------------
    # Harness-started turns (a re-prompt, an opening line)
    # --------------------------------------------------------------------------------
    @staticmethod
    def request_harness_turn(consumer: ChatConsumer) -> asyncio.Task[str | None] | None:
        """
        Start a reply the chat type's harness asked for, through the same lock,
        cancellation, and commit as every other reply. It answers any staged speech, or
        speaks on its own when nothing is staged, and newer speech cancels it like an
        automatic reply. Returns None, starting nothing, while another reply owns the
        turn or the chat is closing; the harness can ask again later.
        """
        replies = (consumer._pending_response_task, consumer._reply_now_task, consumer._manual_response_task)
        if consumer._close_scheduled or any((task is not None) and (not task.done()) for task in replies): return None

        consumer._pending_response_trigger = "harness"
        consumer._pending_response_task    = fire_and_log(ChatHandler._execute_response(consumer, trigger="harness"), name="chat::harness_turn")
        return consumer._pending_response_task

    # ================================================================================
    # Cancellable Response Task (body)
    # ================================================================================
    @staticmethod
    async def _execute_response(consumer: ChatConsumer, trigger: ResponseTrigger = "automatic") -> str | None:
        """
        Serialize all response attempts so only one task can own a staged snapshot.
        """
        async with consumer._response_lock:
            return await ChatHandler._execute_response_locked(consumer, trigger)

    # Run one response attempt while the caller holds the response lock
    @staticmethod
    async def _execute_response_locked(consumer: ChatConsumer, trigger: ResponseTrigger) -> str | None:
        """
        Generate and commit a response from one immutable staged-utterance snapshot.

        Cancellation leaves the snapshot staged so automatic or forced-reply retry logic
        can include it with any speech that arrived later. A harness turn may run with
        nothing staged; its reply is then saved on its own.
        """
        # A reply cut off just before this attempt is trimmed to the words heard first
        # (the client's report may still be on its way, `reply_cut_off.py`)
        cut_off_wait = await settle_cut_off(consumer)

        # --------------------------------------------------------------------------------
        # 1) Build LLM Context (using staged text)
        # --------------------------------------------------------------------------------
        # Get a snapshot of the staged text (keep for accumulation if canceled)
        # We do NOT clear it from the consumer until we know the full response was successful
        staged_snapshot = consumer._staged_utterances.snapshot()

        # Combine the staged text
        combined_text  = " ".join(item.text for item in staged_snapshot)
        combined_ts    = now_ts()
        combined_words = [word for item in staged_snapshot for word in item.words]

        # Only a harness turn replies with nothing staged (a re-prompt, or an opening line)
        if (not combined_text.strip()) and (trigger != "harness"): return

        # Time the attempt from here (its reply is saved with the record, `reply_timing.py`)
        timing = start_reply_timing(consumer, staged_snapshot, trigger, cut_off_wait=cut_off_wait)

        # Build LLM context with staged message -- without modifying 'context_buffer' yet
        # (a reply that was just cut off carries a note saying what the user never heard)
        temp_context = context_for_attempt(consumer)
        if staged_snapshot: temp_context.append(("user", combined_text, combined_ts))

        # A mood or plan is checked against the STT revision this attempt started from
        response_revision = consumer._stt_progress_revision
        attempt = TurnAttempt(
            context      = temp_context,
            user_text    = combined_text,
            trigger      = trigger,
            publish_mood = lambda mood: ChatHandler._publish_response_mood(consumer, mood, trigger, response_revision),
            publish_plan = lambda plan: ChatHandler._publish_response_plan(consumer, plan, trigger, response_revision),
        )
        consumer.harness.on_reply_started(attempt)

        # On cancellation the staged utterances stay staged; they accumulate for the next attempt
        commit_task = None
        try:
            # --------------------------------------------------------------------------------
            # 2) Get the reply from the chat type's harness (this is the primary cancellation window)
            # --------------------------------------------------------------------------------
            # The harness proposes text and effects without changing the consumer (its timed steps are collected)
            with collect_steps() as steps: response_outcome = await consumer.harness.generate(attempt)

            # The reply's timing keeps them, and what the voice detector heard of the turn (it is saved from here)
            timing.generated(steps, consumer.voice_detector.heard_turn(combined_words, timing.final_at))
            system_resp = response_outcome.message
            close_after = response_outcome.close_after
            system_ts   = now_ts()

            # Once commit starts, finish it even if later speech cancels this response task
            commit_task = asyncio.create_task(
                ChatHandler._commit_response(
                    consumer,
                    staged_snapshot,
                    combined_text,
                    combined_words,
                    combined_ts,
                    system_resp,
                    system_ts,
                    response_outcome,
                    timing,
                ),
                name="chat::commit_response",
            )
            try: assistant_message = await asyncio.shield(commit_task)
            except asyncio.CancelledError:
                assistant_message = await commit_task

                # Saved, but none of its audio will go out: where the backend speaks, nobody heard any of it
                if consumer.use_backend_TTS: expect_cut_off(consumer, track_sent_reply(consumer, assistant_message.id, system_resp, system_ts, attempt, response_outcome))
                raise
            timing.saved()

            # --------------------------------------------------------------------------------
            # 3) Text-to-speech call that guards for cancelations
            # --------------------------------------------------------------------------------
            # The reply is tracked while its audio goes out (its first sentence's time joins the reply's timing)
            if consumer.use_backend_TTS:
                sent = track_sent_reply(consumer, assistant_message.id, system_resp, system_ts, attempt, response_outcome)
                await ChatHandler._speak_reply(consumer, sent, on_first_audio=timing.note_tts)

            # A reply that ends the chat: the task's reveal and `chat_ended`, then the close (disconnect() runs from there)
            if close_after: await consumer.end_chat(announce=True, reason="task")

            return system_resp

        # Tell the harness the reply was cancelled (once its commit started, the exchange is saved)
        # (one dropped because the user went on counts in the timing of the reply that does answer them)
        except asyncio.CancelledError:
            went_on = (response_revision != consumer._stt_progress_revision)
            if went_on and staged_snapshot and (commit_task is None): consumer._staged_utterances.dropped_replies += 1
            consumer.harness.on_reply_cancelled(attempt, saved=(commit_task is not None))
            raise

    # --------------------------------------------------------------------------------
    # Send a mood or an avatar plan to the frontend (if we have it before the spoken text result)
    # --------------------------------------------------------------------------------
    # Send the reply's mood, unless newer speech has cancelled the reply
    @staticmethod
    async def _publish_response_mood(
        consumer          : ChatConsumer,     # Active chat whose primary client shows the mood
        mood              : ResponseMood,     # Mood chosen for the reply
        trigger           : ResponseTrigger,  # What asked for the reply
        response_revision : int,              # STT revision when the reply attempt started
    ) -> None:
        if ChatHandler._attempt_is_current(consumer, trigger, response_revision): await send_mood(consumer, mood)

    # Send a plan made while the reply was prepared, unless newer speech has cancelled the reply
    @staticmethod
    async def _publish_response_plan(
        consumer          : ChatConsumer,     # Active chat whose primary client runs the plan
        plan              : AvatarPlan,       # Plan the harness made for this attempt
        trigger           : ResponseTrigger,  # What asked for the reply
        response_revision : int,              # STT revision when the reply attempt started
    ) -> None:
        if ChatHandler._attempt_is_current(consumer, trigger, response_revision): await send_avatar_plan(consumer, plan)

    # Whether a reply attempt can still be heard
    @staticmethod
    def _attempt_is_current(consumer: ChatConsumer, trigger: ResponseTrigger, response_revision: int) -> bool:
        """
        Newer speech cancels every reply except a `reply_now` one, so anything made for
        another reply is dropped once the STT revision has moved. A `reply_now` reply
        plays anyway, so what it makes always goes out with it.
        """
        return (trigger == "reply_now") or (response_revision == consumer._stt_progress_revision)

    # --------------------------------------------------------------------------------
    # Commit one completed response without leaving a partially persisted exchange
    # --------------------------------------------------------------------------------
    @staticmethod
    async def _commit_response(
        consumer         : ChatConsumer,             # Active chat that owns response and dialogue state
        staged_snapshot  : tuple,                    # Immutable staged prefix used to generate this response
        combined_text    : str,                      # User text represented by the staged snapshot
        combined_words   : list[dict[str, object]],  # Word timing records paired with the user text
        combined_ts      : float,                    # Timestamp assigned to the combined user turn
        system_resp      : str,                      # Final assistant text selected for this response
        system_ts        : float,                    # Timestamp assigned to the assistant response
        response_outcome : ResponseOutcome,          # Harness reply, with the effects to apply once it is saved
        timing           : ReplyTiming,              # How long the reply has taken so far (saved with it, then sent)
    ) -> ChatMessage:
        # Save the matching turn atomically, then publish it before consuming its staged prefix
        # (a harness turn with nothing staged saves only its reply)
        task_snapshot = response_outcome.task_snapshot
        if staged_snapshot: user_msg, assistant_msg = await commit_chat_exchange(consumer, combined_text, combined_ts, system_resp, system_ts, task_snapshot=task_snapshot, timing=timing.record())
        else:               user_msg, assistant_msg = None, await commit_chat_message(consumer, role="assistant", text=system_resp, timestamp=system_ts, task_snapshot=task_snapshot, timing=timing.record())
        consumer._staged_utterances.consume(staged_snapshot)
        consumer.last_response = system_resp

        # A note about a reply that was cut off has been read by now, so later attempts don't get it
        clear_cut_off_note(consumer)

        # Let the harness enter the state this reply proposed, now that its exchange is durable
        consumer.harness.on_reply_saved(response_outcome)

        # Send the already-persisted assistant response to the primary frontend
        # (a plan made for this reply goes first, so its reply moments mean this reply)
        if response_outcome.avatar_plan is not None: await send_avatar_plan(consumer, response_outcome.avatar_plan)
        await consumer.send(json.dumps({"type": "llm_response", "data": system_resp, "time": system_ts, "responseId": assistant_msg.id}))

        # Send the reply's timing, and keep it for the client's report that its audio started (none has gone yet)
        track_reply_timing(consumer, assistant_msg.id, timing)

        # Apply the reversible stream effect after publishing its acknowledgement message
        if response_outcome.pause_listening:
            await set_streaming_active(consumer, active=False)

        # A reply with no user turn has no words or biomarkers to process
        if user_msg is None: return assistant_msg

        # Save word timestamps and derive biomarkers in supervised session tasks
        if (combined_words) and (user_msg):
            fire_and_log(db_s2a(ChatService.add_words_bulk)(user_msg.id, combined_words), name="_execute_response::add_words_bulk")

        # Text & audio biomarkers (only for a profile with biomarker analysis turned on)
        if consumer.run_biomarkers:
            fire_and_log(process_text_biomarkers (consumer, user_msg, combined_text, combined_words), name="_execute_response::bio_callback")
            fire_and_log(process_audio_biomarkers(consumer, user_msg,                combined_words), name="_execute_response::audio_bio_callback")
        return assistant_msg


    # ================================================================================
    # Manually Respond (bypasses response staging; used by `repeat_last` and `send_custom`)
    # ================================================================================
    @staticmethod
    async def respond_to_user(consumer: ChatConsumer, system_resp: str) -> str:
        """
        Serialize a manually supplied assistant response with the normal staged-response
        pipeline so their writes and TTS streams cannot overlap.
        """
        async with consumer._response_lock:
            # Save and send the assistant response before starting its TTS stream
            system_ts              = now_ts()
            consumer.last_response = system_resp
            assistant_message = await commit_chat_message(consumer, role="assistant", text=system_resp, timestamp=system_ts)
            await consumer.send(json.dumps({"type": "llm_response", "data": system_resp, "time": system_ts, "responseId": assistant_message.id}))

            # Let cancellation stop both backend synthesis and already-buffered frontend audio
            if consumer.use_backend_TTS:
                sent = track_sent_reply(consumer, assistant_message.id, system_resp, system_ts, None, None)
                await ChatHandler._speak_reply(consumer, sent)

            return system_resp

    # --------------------------------------------------------------------------------
    # Reply Audio
    # --------------------------------------------------------------------------------
    # Synthesize and send one saved reply's audio, tracked so a cut-off can be recorded
    @staticmethod
    async def _speak_reply(
        consumer       : ChatConsumer,                           # Active chat whose client plays the audio
        sent           : SentReply,                              # The saved reply, tracked while its audio goes out
        on_first_audio : Callable[[float], None] | None = None,  # Told the first sentence's synthesis time (a timed reply)
    ) -> None:
        """
        A cancel tells the client to drop its buffered audio. Its report of how much had
        played then trims the reply to the words heard (`reply_cut_off.py`).
        """
        consumer._tts_streaming, sent.sending = True, True
        try: await synthesize_and_stream_tts(sent.text, sent.send, sent.response_id, consumer.language, on_first_audio=on_first_audio, on_piece=sent.add_piece)

        # Cancelled mid-stream: the reply's cut-off is due, and the client drops what it has buffered
        except asyncio.CancelledError:
            logger.info(f"{ORANGE}[ChatHandler] Pending response task {lu.RED}{BOLD}canceled{UNBOLD}{ORANGE}.{RESET}")
            expect_cut_off(consumer, sent)
            try: await consumer.send(json.dumps({"type": "cancel_audio"}))
            except Exception: logger.exception(f"{ORANGE}[ChatHandler] Failed to tell the client to drop a cancelled reply's audio.{RESET}")
            raise

        finally: consumer._tts_streaming, sent.sending = False, False

    # Stop a reply the user is hearing, because they took the turn (the chat type's harness asks)
    @staticmethod
    def cut_off_reply(consumer: ChatConsumer, response_id: int) -> None:
        """
        The client drops the reply's audio and reports how much played, which trims the reply
        to the words heard. The harness hears `on_reply_cancelled`, as for any cancelled reply.
        """
        # A reply the client just dropped by itself is untracked: its cut-off is already being recorded
        sent = consumer._sent_replies.get(response_id)
        if sent is None: return

        # Still sending audio: cancelling its task does the rest (unless newer speech already has)
        if sent.sending:
            if not sent.task.cancelling(): sent.task.cancel()
            return

        # Every chunk has gone out, so only the client has audio left to drop
        expect_cut_off(consumer, sent)
        fire_and_log(consumer.send(json.dumps({"type": "cancel_audio"})), name="chat::cut_off_reply")
        consumer.harness.on_reply_cancelled(sent.attempt, saved=True)
