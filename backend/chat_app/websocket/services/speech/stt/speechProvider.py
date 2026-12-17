"""
Google Cloud Speech-to-Text (STT) utility class
--------------------------------------------------------------------------------
`backend.chat_app.websocket.services.speech.stt.speechProvider`

New chat-response flow:
- Responses are async tasks that get queued up whenever we determine the user MIGHT be finished speaking
- Because preparing a response can take ~1.5 seconds, we do so a bit greedily... (just using google's cues)
- If they start speaking again before our response is ready however, then we cancel the response task
- Then we go back to our "listening" state again

Every interim and final result goes to `consumers/processing/speech.py` on the
chat's event loop, in the order Google returned them, so the chat type's harness
hears the same speech the reply pipeline does.

Google ends a stream after 305 seconds and drops the words still in flight. A
stream that has run for `STT_ROTATE_AFTER_SEC` ends itself at the next quiet
moment instead (a final, then no new speech for `STT_ROTATE_QUIET_SEC`), and a
successor stream takes the audio queued behind it.

The chat's language picks which of Google's two APIs recognizes it, and with
which model (`recognition_api.py`). This class owns the audio queue and every
stream's lifecycle either way, so both APIs give the chat the same interims,
finals, and word times.

Google times a word by its position in the stream's audio. The chat's audio clock
(`audio_clock.py`) counts every chunk accepted here, and turns that position into
when the word was said, however long its audio waited to be handled.

"""
from __future__ import annotations

import logging, asyncio, threading, weakref
logger = logging.getLogger(__name__)

from concurrent.futures import Future
from datetime           import datetime, timedelta, timezone
from queue              import Empty
from time               import monotonic as now_ts
from time               import time      as wall_ts
from typing             import Any, Iterable, TYPE_CHECKING

# From this project
from .....services import logging_utils as lu
from .....services.logging_utils import RESET, BOLD, UNBOLD, STT_MAIN

from ....consumers.processing.speech import handle_final, handle_interim
from ....harnesses.base              import FinalUtterance, InterimSpeech
from  ...bg_helpers                  import threadsafe_fire_and_log as thread_FL
from  ...chatHelpers                 import ChatHandler
from   ..audio_recorder              import AUDIO_SAMPLE_RATE
from    .audio_queue                 import AudioBarrier, AudioChunk, AudioInputQueue
from    .recognition_api             import recognition_api
from    .stream_state                import InterimProgressTracker

if TYPE_CHECKING:
    from ....consumers.consumers import ChatConsumer
    from ....harnesses.languages import ChatLanguage
    from   ..audio_clock         import AudioClock

# Config
KEEP_ALIVE_SEC = 0.100                 # Seconds between silence frames while waiting for audio
CHUNK_SIZE     =  2_048                # Bytes in 64 ms of 16-bit mono PCM audio
SILENCE        = b"\x00" * CHUNK_SIZE  # Silent PCM frame used to keep Google streaming

# Fresh streams before Google's limit (it ends one after 305 s, losing the words in flight)
STT_ROTATE_AFTER_SEC = 240.0  # A stream this old ends at the next quiet moment, and a successor takes the queued audio
STT_ROTATE_QUIET_SEC =   1.5  # Time since a final, with no interim after it, that counts as a quiet moment


# ================================================================================
# Streaming STT via audio bytes received from the ChatConsumer client
# ================================================================================
class SpeechToTextProvider:
    # Build the language's recognition API, and start with nothing queued and no stream open
    def __init__(
        self,
        *,

        consumer : ChatConsumer,               # Chat connection whose speech this recognizes (kept as a weak reference)
        loop     : asyncio.AbstractEventLoop,  # The consumer's event loop, which every result is handed to
        language : ChatLanguage,               # The chat's language, which picks the Google API and its model
        clock    : AudioClock,                 # The chat's audio clock, which counts each chunk accepted here
    ) -> None:
        # The Google API that recognizes this chat's language (its client and settings are built once)
        self._api = recognition_api(language)

        # When each moment of the chat's audio was captured, and where the stream's audio starts in it
        self._clock               = clock
        self._stream_first_sample = None                # Google's times count from here (set from each stream's first chunk)

        # Stream lifecycle
        self._audio_buffer        = AudioInputQueue()   # Custom class that takes "action" objects in addition to audio chunks
        self._accepting_audio     = True                # Desired listening state independent of thread shutdown timing
        self._closed              = False               # Terminal provider state after its consumer disconnects
        self._state_lock          = threading.Lock()    # Protects lifecycle state shared with the Google worker thread
        self._thread              = None                # The thread we use for streaming
        self._pause_barrier       = None                # Boundary after audio accepted before the latest listening pause
        self._last_result_at      = now_ts()            # When Google last returned a result (a quiet moment has none for a while)
        self._last_result_final   = True                # Whether that result was a final (after an interim, the user is mid-utterance)

        # Used to avoid processing duplicate STT results
        self._recent_transcript    = ""
        self._recent_transcript_ts = now_ts()
        self._interim_progress     = InterimProgressTracker()

        # From ChatConsumer
        self._consumer_ref = weakref.ref(consumer)   # Keep a weakref to avoid keeping a disconnected consumer alive
        self._loop         = loop                    # Loop from the consumer

    # Grab a reference to the consumer that owns this
    def _consumer(self):
        return self._consumer_ref()

    # --------------------------------------------------------------------------------
    # Utilities
    # --------------------------------------------------------------------------------
    # Generates one stream's audio from the audio Queue (the recognition API wraps it in requests)
    def _audio_generator(self, ended_on: list[AudioBarrier]) -> Iterable[bytes]:
        """
        Previously, we used a simple `Queue` object to store the incoming audio
        audio chunks. Now, our audio buffer is a custom object that can take
        different types of input.

        An `AudioBarrier` (queued by `reply_now` or a listening pause) ends the request
        stream. Google then returns final results for everything it has heard right away,
        instead of waiting for its endpointer to hear enough silence. The barrier is handed
        back through `ended_on`, and the worker resolves it once those results are staged.

        NOTE: Previously, we added artificial "silence" periods just to keep the stram alive,
              but that ended up misaligning the word-timestamps because Google's timeline was
              continuously adding 64ms chunks for the silence periods. **We could still make
              this work if we also kept track of how many of these chunks we have added and
              then subtract that from the timestamps we got from STT.**
        """
        started = now_ts()
        while True:
            # A long stream ends at a quiet moment, before Google's limit cuts off the words in flight
            # (a barrier nobody waits on, like `abort`'s, hands the queued audio to a successor stream)
            if self._rotation_due(started):
                logger.info(f"{STT_MAIN} Starting a fresh stream at a quiet moment, {BOLD}{now_ts() - started:.0f}s{UNBOLD} into this one (Google ends one at 305 s).{RESET}")
                ended_on.append(AudioBarrier())
                return

            # Keep streaming alive during short pauses
            #try: item = self._audio_buffer.get(timeout=KEEP_ALIVE_SEC)
            #except Empty:
            #    if self._closed: break
            #    yield speech.StreamingRecognizeRequest(audio_content=SILENCE)
            #    continue

            # Wait for actual frontend audio or an ordered lifecycle marker
            item = self._audio_buffer.get()

            # A barrier ends this request stream
            if isinstance(item, AudioBarrier):
                ended_on.append(item)
                return

            # Only the two defined objects should be in the Queue
            if not isinstance(item, AudioChunk):
                logger.warning(f"{STT_MAIN} Ignoring unknown audio queue item: {type(item).__name__}.{RESET}")
                continue

            # Warn if the queue backs up mid-stream (audio queued before this stream began is a handoff, not a backlog)
            lag = now_ts() - max(item.received_at, started)
            if lag > 0.25: logger.warning(f"{STT_MAIN} audio queue delay={lag:.3f}s qsize≈{self._audio_buffer.qsize()}{RESET}")

            # Google's times count from this stream's first chunk
            if self._stream_first_sample is None: self._stream_first_sample = item.first_sample
            yield item.data

    # A stream this old can end now: its last result was a final, and nothing has come since
    def _rotation_due(self, started: float) -> bool:
        now = now_ts()
        return ((now - started) >= STT_ROTATE_AFTER_SEC) and self._last_result_final and ((now - self._last_result_at) >= STT_ROTATE_QUIET_SEC)

    # Validate transcripts from the STT results
    def _check_transcript(self, transcript: str) -> tuple[bool, str]:
        # Check length
        if len(transcript) < 1: return False, ""

        # Check for duplicate results
        if (transcript == self._recent_transcript) and ((now_ts()-self._recent_transcript_ts) < 0.5):
            return False, ""

        # Valid
        self._recent_transcript    = transcript
        self._recent_transcript_ts = now_ts()
        return True, transcript

    # --------------------------------------------------------------------------------
    # Start the stream
    # --------------------------------------------------------------------------------
    # Prepare one Google stream while the caller owns the lifecycle lock
    def _prepare_stream(self) -> threading.Thread:
        self._stream_first_sample = None  # The request generator sets it from the stream's first chunk
        self._interim_progress.reset()

        # A fresh stream has heard nothing yet
        self._last_result_at    = now_ts()
        self._last_result_final = True

        # Reserve the worker before releasing the lock so state changes cannot start a duplicate
        thread       = threading.Thread(target=self._start_streaming_thread, daemon=True)
        self._thread = thread
        return thread

    # Initialize a stream, or resume accepting audio while a paused stream is still finishing
    def start(self) -> None:
        thread = None
        with self._state_lock:
            if self._closed: return

            # Resume acceptance immediately (a pause barrier still in the queue keeps ending its stream)
            self._accepting_audio = True
            self._pause_barrier   = None

            # A reserved/running worker will either continue or hand off in its finally block
            if self._thread is None: thread = self._prepare_stream()

        if thread is not None: thread.start()

    # Main streaming thread
    # The generator yields the stream's audio, and the recognition API sends it to Google Cloud STT.
    def _start_streaming_thread(self) -> None:
        ended_on : list[AudioBarrier] = []  # The barrier this stream ended on (local, so a dead generator cannot touch a live stream)
        staged   : list[Future]       = []  # Staging work scheduled for this stream's final results
        failed   = False
        try:
            responses = self._api.responses(self._audio_generator(ended_on))
            self._listen_responses(responses, staged)

        # Retire this worker, then hand queued resume data to one successor if necessary
        except Exception as e:
            failed = True
            logger.exception(f"{STT_MAIN} STT streaming connection {BOLD}{lu.RED}FAILED{UNBOLD}{lu.BRIGHT_BLUE}: {e} {RESET}")
        finally:
            # Release the barrier that ended this stream once its final results are staged
            barrier = ended_on[0] if (ended_on) else None
            if barrier is not None:
                if (failed) or (self._closed): barrier.fail("STT stream ended before returning its final results")
                else:                          thread_FL(self._loop, SpeechToTextProvider._resolve_after_staging(barrier, staged), name="stt::release_barrier")

            next_thread = None
            with self._state_lock:
                if self._thread is threading.current_thread():
                    self._thread = None

                    # Audio queued behind the barrier (or a resume) continues on one successor stream
                    if (barrier is not None) and (not self._closed) and (self._accepting_audio or self._audio_buffer.qsize()):
                        next_thread = self._prepare_stream()

            if next_thread is not None: next_thread.start()

    # Resolve a stream's barrier on the consumer loop after that stream's staging tasks finish
    @staticmethod
    async def _resolve_after_staging(barrier: AudioBarrier, staged: list[Future]) -> None:
        await asyncio.gather(*(asyncio.wrap_future(fut) for fut in staged), return_exceptions=True)
        barrier.resolve()

    # --------------------------------------------------------------------------------
    # Pause the stream after draining audio that was already accepted
    # --------------------------------------------------------------------------------
    def stop(self) -> None:
        """
        Reject new audio immediately, but keep the already accepted queue prefix. The
        pause barrier ends the Google request stream once that prefix has been sent, and
        `reply_now` can still wait on it while listening is paused.
        """
        with self._state_lock:
            if (self._closed) or (not self._accepting_audio): return
            self._accepting_audio = False

            # With no worker, there cannot be an accepted prefix still waiting to drain
            if self._thread is None:
                self._pause_barrier = AudioBarrier()
                self._pause_barrier.resolve()
                return

            # Keep the barrier ordered after every chunk accepted before this pause
            self._pause_barrier = self._audio_buffer.put_barrier()

    # Permanently stop callbacks when the owning WebSocket disconnects
    def shutdown(self) -> None:
        with self._state_lock:
            if self._closed: return
            self._closed          = True
            self._accepting_audio = False
            self._audio_buffer.abort()

    # --------------------------------------------------------------------------------
    # Sends audio data to the audio buffer
    # --------------------------------------------------------------------------------
    def send_audio(self, audio_bytes: bytes) -> bool:
        thread = None
        with self._state_lock:
            # Paused streams deliberately drop frontend audio instead of silently restarting
            if not self._accepting_audio: return False

            # Reserve a replacement worker before adding the chunk it will consume
            if self._thread is None:
                logger.info(f"{STT_MAIN} Restarting streaming. {RESET}")
                thread = self._prepare_stream()

            # Count the chunk on the audio clock, and queue it with where it starts
            first_sample = self._clock.note(audio_bytes, datetime.now(timezone.utc))
            self._audio_buffer.put_audio(received_at=now_ts(), first_sample=first_sample, data=audio_bytes)

        if thread is not None: thread.start()
        return True

    # Enqueue a boundary after all audio received so far (ends the stream there; resolves once its finals are staged)
    def create_audio_barrier(self) -> AudioBarrier:
        barrier = AudioBarrier()
        thread  = None
        with self._state_lock:
            if self._closed:
                barrier.fail("STT provider is closed")
                return barrier

            # While paused, reuse the pause barrier (it already ends the stream after the accepted audio)
            if not self._accepting_audio:
                if self._pause_barrier is not None: return self._pause_barrier
                barrier.resolve()
                return barrier

            # Recover queued input after an unexpected stream exit before adding the boundary
            if (self._thread is None) and self._audio_buffer.qsize(): thread = self._prepare_stream()
            if self._thread is None:                                  barrier.resolve()
            else:                                                     self._audio_buffer.put_barrier(barrier)

        if thread is not None: thread.start()
        return barrier


    # ================================================================================
    # Handles responses from the Google Cloud STT API
    # ================================================================================
    def _listen_responses(self, responses: Iterable[Any], staged: list[Future]) -> None:
        """
        Hands every interim and final result to the chat's event loop, and stages
        final results with their word-level timestamps. Only genuinely advancing
        interims count as new speech (which cancels a pending automatic response);
        text that was repeated due to glitches or same-length reinterpretations of the
        same audio does not.
        TODO: Need to double check the logic on the repeated-text thing...
        """
        for response in responses:
            if self._closed: return
            for result in response.results:

                # --------------------------------------------------------------------------------
                # Interim Result: the user is still speaking
                # --------------------------------------------------------------------------------
                # Interim results only cancel when timing + transcript progress show
                # speech beyond the response attempt's current snapshot
                if not result.is_final:
                    # Check if empty; skip if so
                    transcript = result.alternatives[0].transcript.strip()
                    if not transcript: continue

                    # The user is mid-utterance, so the stream doesn't end here (`_rotation_due`)
                    self._last_result_at    = now_ts()
                    self._last_result_final = False

                    consumer = self._consumer()
                    if consumer is None: continue

                    # Repeated/revised interims for the same audio are not new speech
                    result_end = self._api.result_end(result)
                    speech     = InterimSpeech(
                        text       = transcript,
                        new_speech = self._interim_progress.has_new_speech(result_end, transcript),
                        stability  = result.stability,
                        ended_at   = self._time_at(result_end, end=True),
                    )
                    self._loop.call_soon_threadsafe(handle_interim, consumer, speech)

                    # Never actually process interim results as a transcription
                    continue

                # --------------------------------------------------------------------------------
                # Final Result: validate and extract words
                # --------------------------------------------------------------------------------
                # 1) Make sure this isn't a duplicate transcript (a quiet moment can follow any final)
                transcript = result.alternatives[0].transcript.strip()
                self._interim_progress.record_final(self._api.result_end(result))
                self._last_result_at    = now_ts()
                self._last_result_final = True
                valid, transcript = self._check_transcript(transcript)
                if not valid: continue

                # 2) Format the word-level timestamps how we want them (when each word was actually spoken)
                words = self._get_word_timestamps(result.alternatives[0].words)

                # 3) Prepare references to the ChatConsumer's methods
                consumer = self._consumer()
                if consumer is None: return  # consumer gone; abandon the task

                # Log the resulting transcription
                logger.info(f"{STT_MAIN} Final transcription: \"{transcript}\" ({BOLD}{len(words)} words{UNBOLD}) {RESET}")

                # 4) Let the harness hear the utterance, then stage it on the ChatConsumer event loop
                #    (both are queued from here, so the harness hears it in order with the interims)
                self._loop.call_soon_threadsafe(handle_final, consumer, FinalUtterance(text=transcript, words=tuple(words)))
                t_sched = now_ts()
                fut = thread_FL(
                    self._loop, ChatHandler.stage_and_schedule(consumer, transcript, wall_ts(), words),
                    name="stt::stage_and_schedule"
                )
                def _done(_, _ts=t_sched): logger.info(f"{STT_MAIN} Handler latency={BOLD}{now_ts()-_ts:.3f}s{UNBOLD}.{RESET}")
                fut.add_done_callback(_done)
                staged.append(fut)  # This stream's barrier waits for it (see `_resolve_after_staging`)


    # ================================================================================
    # Format STT results with timestamps
    # ================================================================================
    # Each word with when it was said, on the wall clock
    def _get_word_timestamps(self, words: Iterable[Any]) -> list[dict[str, object]]:
        timestamps = []
        for word in words:
            start, end = self._api.word_times(word)
            timestamps.append({"word": word.word, "start": self._time_at(start), "end": self._time_at(end, end=True)})
        return timestamps

    # When a moment of this stream's audio was captured (`end`: the moment ends something)
    def _time_at(self, offset: timedelta, *, end: bool = False) -> datetime:
        return self._clock.time_at(self._stream_first_sample + round(offset.total_seconds() * AUDIO_SAMPLE_RATE), end=end)
