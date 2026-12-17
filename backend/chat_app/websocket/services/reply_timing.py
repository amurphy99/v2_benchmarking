"""
Time each reply's stages, save them with the reply, and send them to debug pages.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.services.reply_timing`

A reply's record follows it from the user's last word to the avatar's voice:

1. Google returns the final text of what they said (`final_ms`).
2. The reply starts. Usually that is at once, but it can have to wait
   (`wait_ms`, and `wait_for` says what for): words said over the avatar wait for
   it to finish talking, and words said just before a pause wait for the resume.
3. The chat type works the reply out (`generate_ms`), with each model call and any
   hold inside that (`services/step_timing.py`).
4. The exchange is saved, and the reply's text goes out (`save_ms`).
5. The first sentence's speech is synthesized (`tts_ms`).
6. The client reports that the reply's audio started. `delay_ms` counts the whole
   way there, from the user's last word.

The record is saved with the reply (`ChatMessage.timing`) and sent to the admin
listeners, and to the client too when the chat is in debug mode (`reply_timing`,
`CLIENT_PROTOCOL.md`). Stages 4 to 6 come after that, so it is saved and sent
again once the client reports.

It also keeps what the voice detector heard of the turn the reply answers
(`voice`, `speech/voice_activity.py`), taken as the reply is saved.

When the user spoke over the avatar, part of `delay_ms` is the avatar still
talking (`avatar_until_ms`), and the silence they heard is what is left.

NOTE: Both ends of the delay are on the backend's clock. The word times come from
      the audio clock (`speech/audio_clock.py`), which is late by the network trip
      the audio took, and the client's report arrives one trip after the audio
      started, so the two cancel. The report's time is when it arrived, taken
      before anything waits for the database.

NOTE: A record without `version` is from before the audio clock. Its words could be
      dated too late in a chat's first minutes (by as long as the chat took to
      connect), which made `stt_ms` and `delay_ms` too short, or negative. It also
      has only `stt_ms` for stages 1 and 2.

"""
from __future__  import annotations
from dataclasses import dataclass
from datetime    import datetime, timezone
from typing      import TYPE_CHECKING

import time

from channels.db import database_sync_to_async as db_s2a

# From this project
from ...services.db_services import ChatService
from   .bg_helpers           import fire_and_log

if TYPE_CHECKING:
    from ...services.step_timing  import TimedStep
    from  ..consumers.consumers   import ChatConsumer
    from  ..harnesses.base        import ResponseTrigger
    from   .chat_state            import StagedUtterance
    from   .speech.voice_activity import VoiceRecord

# Saved replies whose timing waits for the client to report their audio started (a reply never heard drops out)
REPLY_TIMING_KEEP = 4

# The records' version: 2 dates words on the audio clock, and tells waiting apart from recognition
REPLY_TIMING_VERSION = 2


# ================================================================================
# Reply Timing
# ================================================================================
# One reply attempt's timing, filled in as the attempt goes
@dataclass(slots=True)
class ReplyTiming:
    # What the attempt started from
    started    : float            # When the attempt started (monotonic seconds)
    started_at : datetime         # ...and on the wall clock (the word timestamps' time base)
    speech_end : datetime | None  # When the user's last word ended (None without word timings)
    final_at   : datetime | None  # When the final with that word arrived (None without word timings)
    wait_for   : str              # What the reply had to wait for after that ("" for nothing)
    trigger    : ResponseTrigger  # What asked for the reply
    dropped    : int              # Replies to the same words dropped before this one, because the user went on
    features   : dict[str, bool]  # The chat type's shared features, as switched when the attempt started
    prop       : str              # The level its avatar's prop was set to then ("" for a chat type without the setting)

    # Each stage, once it has happened
    steps           : tuple[TimedStep, ...] = ()    # Model calls and holds while the reply was worked out
    generate_ms     : int | None            = None  # The reply worked out (the chat type's whole `generate`)
    save_ms         : int | None            = None  # The exchange saved, and the reply's text sent
    tts_ms          : int | None            = None  # The first sentence's speech synthesized
    avatar_until_ms : int | None            = None  # The user's last word ended -> the avatar stopped saying its last reply (None: it already had)
    delay_ms        : int | None            = None  # The user's last word ended -> the client reported the reply's audio started
    voice           : VoiceRecord | None    = None  # What the voice detector heard of the turn (None while it is off)

    # The reply was worked out: keep its timed steps, how long it took, and what the voice detector heard
    def generated(self, steps: list[TimedStep], voice: VoiceRecord | None) -> None:
        self.steps       = tuple(steps)
        self.generate_ms = _ms(time.monotonic() - self.started)
        self.voice       = voice

    # The exchange was saved, and its text sent
    def saved(self) -> None:
        self.save_ms = _ms(time.monotonic() - self.started) - self.generate_ms

    # The first sentence's audio started going out this long after synthesis began
    def note_tts(self, seconds: float) -> None:
        self.tts_ms = _ms(seconds)

    # The client reported the reply's audio started (`avatar_quiet_at`: when its last reply stopped)
    def heard(self, reported_at: datetime, avatar_quiet_at: datetime | None) -> None:
        # The delay counts only after speech (a harness turn with nothing staged has none)
        if self.speech_end is None: return
        self.delay_ms = _ms_between(self.speech_end, reported_at)
        if (avatar_quiet_at is not None) and (avatar_quiet_at > self.speech_end): self.avatar_until_ms = _ms_between(self.speech_end, avatar_quiet_at)

    # The record saved with the reply and sent in `reply_timing` (a call's `at_ms` counts from the attempt's start)
    def record(self) -> dict[str, object]:
        holds = [step.ended - step.started for step in self.steps if step.kind == "hold"]
        timed = (self.speech_end is not None)
        return {
            "version"         : REPLY_TIMING_VERSION,
            "stt_ms"          : _ms_between(self.speech_end, self.started_at) if timed else None,
            "final_ms"        : _ms_between(self.speech_end, self.final_at)   if timed else None,
            "wait_ms"         : _ms_between(self.final_at,   self.started_at) if timed else None,
            "wait_for"        : self.wait_for,
            "trigger"         : self.trigger,
            "dropped"         : self.dropped,
            "generate_ms"     : self.generate_ms,
            "calls"           : [{"label": step.label, "at_ms": _ms(step.started - self.started), "ms": _ms(step.ended - step.started)} for step in self.steps if step.kind == "call"],
            "hold_ms"         : _ms(sum(holds)) if holds else None,
            "save_ms"         : self.save_ms,
            "tts_ms"          : self.tts_ms,
            "avatar_until_ms" : self.avatar_until_ms,
            "delay_ms"        : self.delay_ms,
            "voice"           : self.voice,
            "features"        : self.features,
            "prop"            : self.prop,
        }


# Start timing a reply attempt now: the words it answers, what it waited for, and what it runs with
def start_reply_timing(
    consumer : ChatConsumer,                 # Chat the reply is for
    staged   : tuple[StagedUtterance, ...],  # The utterances it answers (none for a turn of the avatar's own)
    trigger  : ResponseTrigger,              # What asked for it
    *,

    cut_off_wait : bool,  # It waited for the report of a reply that was cut off
) -> ReplyTiming:
    # The last utterance with word times (a text client's has none), and what its reply waited for
    spoken = [utterance for utterance in staged if utterance.words]
    last   = spoken[-1] if spoken else None
    if last is None: wait_for = ""
    else:            wait_for = last.held_for or ("cut_off" if cut_off_wait else "")

    return ReplyTiming(
        started    = time.monotonic(),
        started_at = datetime.now(timezone.utc),
        speech_end = None if (last is None) else max(word["end"] for utterance in spoken for word in utterance.words),
        final_at   = None if (last is None) else datetime.fromtimestamp(last.timestamp, timezone.utc),
        wait_for   = wait_for,
        trigger    = trigger,
        dropped    = consumer._staged_utterances.dropped_replies,
        features   = {name: feature.on for name, feature in consumer.harness.features.items()},
        prop       = consumer.harness.prop_level,
    )


# --------------------------------------------------------------------------------
# Sending and Saving
# --------------------------------------------------------------------------------
# The reply was saved with its timing: send it, and keep it until the client reports the reply's audio started
def track_reply_timing(consumer: ChatConsumer, response_id: int, timing: ReplyTiming) -> None:
    consumer._reply_timings[response_id] = timing
    while len(consumer._reply_timings) > REPLY_TIMING_KEEP: consumer._reply_timings.pop(next(iter(consumer._reply_timings)))
    fire_and_log(_send_reply_timing(consumer, response_id, timing.record()), name="chat::reply_timing")

# The client reported a reply's audio started: add the delay the user heard, then save and send the record again
async def finish_reply_timing(consumer: ChatConsumer, response_id: int, reported_at: datetime) -> None:
    # A supplied reply was never timed, and a reply's second report finds its timing gone
    timing = consumer._reply_timings.pop(response_id, None)
    if timing is None: return

    timing.heard(reported_at, consumer._avatar_quiet_at)
    record = timing.record()
    await db_s2a(ChatService.save_reply_timing)(consumer.session_id, response_id, record)
    await _send_reply_timing(consumer, response_id, record)

# Send one reply's timing to every admin listener, and to the client in debug mode
async def _send_reply_timing(consumer: ChatConsumer, response_id: int, record: dict[str, object]) -> None:
    frame = {"type": "reply_timing", "data": {"response_id": response_id, **record}}
    if consumer.debug_mode: await consumer.send_json(frame)
    await consumer._broadcast_monitor(frame)


# Seconds as whole milliseconds
def _ms(seconds: float) -> int:
    return round(seconds * 1_000)

# Whole milliseconds from one moment to a later one
def _ms_between(start: datetime, end: datetime) -> int:
    return _ms((end - start).total_seconds())
