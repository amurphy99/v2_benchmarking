"""
Record how much of a reply the user heard when its audio is cut off.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.services.reply_cut_off`

A reply is saved before any of its audio goes out, so its message, the LLM
context, and the chat type's state all say the whole reply was heard. When its
audio is cut off (newer speech cancels it, the user takes the turn, or the
client drops it on a pause), the client reports how much of the reply's audio
reached the speakers (`tts_playback` with `cut_off`, `CLIENT_PROTOCOL.md` §2.5).
The words heard are worked out from that, and every record is made to match:

* the saved message keeps the words heard, marked as cut off, and the rest
  moves to `ChatMessage.unsaid`;
* the LLM context keeps the same words, and until the next reply is saved each
  reply attempt also reads a note saying what the user never heard;
* the chat type's harness hears `on_reply_cut_off`, and what it undoes is saved.

A reply none of whose audio went out is recorded as unheard without a report.
A reply attempt waits a moment for the report of a reply the backend cut off
itself (`settle_cut_off`), so it never starts from the uncorrected records. If
the report doesn't come, the reply stays as it was saved (`harnesses/README.md`).

The client reports a position in the reply's audio, and each piece of text
synthesized on its own is kept with its audio's length, so nothing here depends
on a reply being synthesized a sentence at a time.

NOTE: Text-to-speech returns audio with no word times, so the words heard are
      an estimate. A piece's text is taken to be spoken evenly across the parts
      of its audio that have a voice in them. The estimate is rounded down to
      whole words, and a reply with only a word or two left counts as said.

"""
from __future__  import annotations
from dataclasses import dataclass, field
from datetime    import datetime, timedelta, timezone
from typing      import TYPE_CHECKING

import asyncio, logging, re
logger = logging.getLogger(__name__)

from channels.db import database_sync_to_async as db_s2a

import numpy as np

# From this project
from ...services.db_services   import ChatService
from ...services.logging_utils import RESET, CC_MAIN, CC_H, CC_R, ROBO_MSG
from  ..harnesses.base         import CutOffReply
from   .bg_helpers             import fire_and_log

if TYPE_CHECKING:
    from ..consumers.consumers      import ChatConsumer
    from ..harnesses.base           import ChatContext, ResponseOutcome, TurnAttempt
    from  .speech.tts.tts_streaming import SendCallback

# How the saved text of a reply that was cut off ends
CUT_OFF_MARK = "—"

# What the next reply attempt reads on a cut-off reply (`unsaid`: the words the user never heard)
CUT_OFF_NOTE         = '[Your voice was cut off here. The user never heard: "{unsaid}"]'
CUT_OFF_UNHEARD_NOTE = '[You started to say this, but the user spoke first and heard none of it: "{unsaid}"]'

# How the words heard are worked out, and how long a reply attempt waits for a report
CUT_OFF_SAID_WITHIN_WORDS = 2     # A reply with this few words left counts as said in full
CUT_OFF_REPORT_WAIT_SEC   = 1.0   # Longest a reply attempt waits for the report of a reply the backend cut off
CUT_OFF_FRAME_SEC         = 0.02  # Length of the audio frames a piece's voice is measured in
CUT_OFF_VOICE_LEVEL       = 0.05  # A frame this loud, next to its piece's loudest, has a voice in it

# Replies whose audio is tracked at once (the oldest drops out)
SENT_REPLY_KEEP = 4


# --------------------------------------------------------------------------------
# Sent Replies
# --------------------------------------------------------------------------------
# One piece of a reply's text, and where the voice is in the audio synthesized for it
@dataclass(frozen=True, slots=True)
class SentPiece:
    text     : str         # The words this audio says
    audio_ms : float       # How long the audio lasts
    frame_ms : float       # Length of one of its frames
    voiced   : np.ndarray  # Frames with a voice in them, counted up to and including each frame

    # Whole words of the piece heard once `heard_ms` of its audio has played (less than all of it)
    def words_heard(self, heard_ms: float) -> int:
        frames = int(heard_ms / self.frame_ms)
        if frames == 0: return 0

        # The share of its voice heard is the share of its text heard
        chars = (self.voiced[frames - 1] / self.voiced[-1]) * len(self.text)
        return sum(1 for word in re.finditer(r"\S+", self.text) if word.end() <= chars)

# One reply whose audio the backend sends, tracked until it finishes or is cut off
@dataclass(slots=True)
class SentReply:
    response_id : int                     # The saved assistant message
    text        : str                     # The whole reply, as saved
    timestamp   : float                   # Its timestamp in the LLM context
    attempt     : TurnAttempt | None      # The reply attempt that made it (None for a supplied reply)
    outcome     : ResponseOutcome | None  # What that attempt proposed (None for a supplied reply)
    task        : asyncio.Task            # The task that sends its audio
    transport   : SendCallback            # The connection's sender

    pieces     : list[SentPiece] = field(default_factory=list)  # Each piece synthesized so far, in order
    sending    : bool            = False                        # Its audio is being synthesized and sent
    audio_sent : bool            = False                        # At least one chunk of its audio has gone out
    recorded   : bool            = False                        # Its cut-off has been recorded

    # Send one frame of the reply's audio (from then on the client has audio to report on)
    async def send(self, frame: str) -> None:
        await self.transport(frame)
        self.audio_sent = True

    # One piece's audio is ready: keep its text, its length, and where its voice is
    def add_piece(
        self,
        text            : str,    # The words the audio says
        audio_bytes     : bytes,  # The piece's PCM audio (16-bit samples, as the synthesizer is set up to return)
        sample_rate     : int,    # Its sample rate
        channels        : int,    # Its channel count
        bits_per_sample : int,    # Its bit depth
    ) -> None:
        # 1) Frames of about `CUT_OFF_FRAME_SEC`, in whole samples
        frame   = round(sample_rate * CUT_OFF_FRAME_SEC) * channels
        samples = np.frombuffer(audio_bytes, dtype=f"<i{bits_per_sample // 8}").astype(np.float64)
        count   = len(samples) // frame

        # 2) Each frame's loudness, and the frames loud enough to have a voice in them
        levels = np.sqrt((samples[:count * frame].reshape(count, frame) ** 2).mean(axis=1))
        voiced = np.cumsum(levels >= (levels.max(initial=0.0) * CUT_OFF_VOICE_LEVEL))
        self.pieces.append(SentPiece(
            text     = text,
            audio_ms = (len(samples) / channels / sample_rate) * 1_000,
            frame_ms = (frame        / channels / sample_rate) * 1_000,
            voiced   = voiced,
        ))

    # Whole words of the reply heard once `heard_ms` of its audio has played
    def words_heard(self, heard_ms: float) -> int:
        words = 0
        for piece in self.pieces:
            # A piece heard to its end counts in full, and the next one starts where it ended
            if heard_ms >= piece.audio_ms:
                words    += len(piece.text.split())
                heard_ms -= piece.audio_ms
                continue
            return words + piece.words_heard(heard_ms)
        return words

# The cut-off report a reply attempt waits for
@dataclass(slots=True)
class PendingCutOff:
    response_id : int                                                   # The reply the backend cut off
    deadline    : float                                                 # When the wait gives up (on the event loop's clock)
    recorded    : asyncio.Event = field(default_factory=asyncio.Event)  # Set once the cut-off is recorded

# What the next reply attempt is told about a reply that was cut off
@dataclass(slots=True)
class CutOffNote:
    timestamp : float         # The reply's timestamp in the LLM context (where its note goes)
    content   : str | None    # The words heard, as the context now has them (None: nobody heard any, and it left the context)
    unsaid    : str           # The words the user never heard
    read      : bool = False  # A reply attempt has read it (it goes once a reply is saved after that)


# Start tracking a reply whose audio is about to go out (called from the task that sends it)
def track_sent_reply(
    consumer    : ChatConsumer,            # Connection the reply goes to
    response_id : int,                     # The saved assistant message
    text        : str,                     # The whole reply, as saved
    timestamp   : float,                   # Its timestamp in the LLM context
    attempt     : TurnAttempt | None,      # The reply attempt that made it (None for a supplied reply)
    outcome     : ResponseOutcome | None,  # What that attempt proposed (None for a supplied reply)
) -> SentReply:
    sent = SentReply(response_id, text, timestamp, attempt, outcome, task=asyncio.current_task(), transport=consumer.send)
    consumer._sent_replies[response_id] = sent
    while len(consumer._sent_replies) > SENT_REPLY_KEEP: consumer._sent_replies.pop(next(iter(consumer._sent_replies)))
    return sent


# A reply played to its end and can't be cut off any more (an untracked one has nothing to forget)
def forget_sent_reply(consumer: ChatConsumer, response_id: int) -> None:
    consumer._sent_replies.pop(response_id, None)


# ================================================================================
# Record a Cut-Off
# ================================================================================
# A reply's audio stopped partway: keep the words heard in every record, and tell the harness
async def record_cut_off(
    consumer    : ChatConsumer,  # Connection whose reply was cut off
    response_id : int,           # The reply, by its saved message
    heard_ms    : int,           # How much of its audio reached the speakers
    paused_ms   : int,           # How long its audio had been paused when it was dropped
    received_at : datetime,      # When the report arrived
) -> None:
    """
    Reached by the client's report (`processing/playback.py`), and by the backend
    itself for a reply none of whose audio went out. A reply this connection isn't
    tracking (it finished, or was recorded already) is left alone.
    """
    sent = consumer._sent_replies.pop(response_id, None)
    if sent is None:
        logger.warning(f"{CC_MAIN} Ignoring a cut-off report for a reply that isn't playing.{RESET}")
        return
    sent.recorded = True

    # 1) The words heard, and when the voice stopped (a pause stopped it before the audio was dropped;
    #    the voice detector tells a voice heard over the avatar's from one in quiet)
    words      = sent.text.split()
    heard      = sent.words_heard(heard_ms)
    stopped_at = received_at - timedelta(milliseconds=paused_ms)
    if heard_ms > 0:
        consumer._avatar_quiet_at = stopped_at
        consumer.voice_detector.note_avatar(False, stopped_at)

    # 2) With only a word or two left, the reply counts as said: it ended where it was cut
    if (heard > 0) and ((len(words) - heard) <= CUT_OFF_SAID_WITHIN_WORDS):
        logger.info(f"{CC_MAIN} Reply {CC_H}{response_id}{CC_R} was cut off {CC_H}{len(words) - heard}{CC_R} word(s) from its end, so it counts as said.{RESET}")
        await db_s2a(ChatService.mark_assistant_playback)(consumer.session_id, response_id, "finished", stopped_at)
        consumer.harness.on_playback(response_id, "finished")

    # 3) Otherwise every record keeps only the words heard
    else: await _keep_heard_words(consumer, sent, " ".join(words[:heard]), " ".join(words[heard:]), stopped_at)

    # 4) A reply attempt waiting for this cut-off can go on
    pending = consumer._cut_off_pending
    if (pending is not None) and (pending.response_id == response_id): pending.recorded.set()


# --------------------------------------------------------------------------------
# The Words Heard, in Every Record
# --------------------------------------------------------------------------------
# Trim one reply to the words heard: its message, the context, the pages, and the harness's state
async def _keep_heard_words(
    consumer   : ChatConsumer,  # Connection whose reply was cut off
    sent       : SentReply,     # The reply
    heard      : str,           # The words the user heard ("" for none)
    unsaid     : str,           # The rest of the reply
    stopped_at : datetime,      # When the voice stopped
) -> None:
    # 1) The saved message keeps the words heard, and the rest moves to `unsaid`
    content = f"{heard}{CUT_OFF_MARK}"
    await db_s2a(ChatService.cut_off_reply)(consumer.session_id, sent.response_id, content, unsaid, stopped_at)
    logger.info(f"{CC_MAIN} Reply {CC_H}{sent.response_id}{CC_R} was cut off after {CC_H}{len(heard.split())}{CC_R} of {CC_H}{len(sent.text.split())}{CC_R} words: {ROBO_MSG}\"{content}\"{RESET}")

    # 2) The context keeps the same words (or drops a reply nobody heard), with a note of what was lost
    #    (a disconnect empties the context while a cancelled reply's cut-off is still being recorded)
    entry = ("assistant", sent.text, sent.timestamp)
    if entry in consumer.context_buffer:
        index = consumer.context_buffer.index(entry)
        if heard: consumer.context_buffer[index] = ("assistant", content, sent.timestamp)
        else:     del consumer.context_buffer[index]
        consumer._cut_off = CutOffNote(timestamp=sent.timestamp, content=(content if heard else None), unsaid=unsaid)

    # 3) The pages showing the reply trim it too
    await consumer._broadcast_room({"type": "reply_cut_off", "data": {"response_id": sent.response_id, "content": content}})

    # 4) The harness undoes what the reply never got to say, and a state it changes is saved again
    state = consumer.harness.state
    consumer.harness.on_reply_cut_off(CutOffReply(attempt=sent.attempt, outcome=sent.outcome, heard=heard, unsaid=unsaid))
    if consumer.harness.state is not state: await _save_task_state(consumer)

# Save the task history again, and send listeners the task view (a chat type may have neither)
async def _save_task_state(consumer: ChatConsumer) -> None:
    snapshot = consumer.harness.history_view()
    if snapshot is not None: await db_s2a(ChatService.save_task_snapshot)(consumer.session_id, snapshot)
    consumer.harness.publish_monitor_view()


# --------------------------------------------------------------------------------
# Replies the Backend Cuts Off
# --------------------------------------------------------------------------------
# The backend cut a reply off: the client's report records it (the backend does if no audio went)
def expect_cut_off(consumer: ChatConsumer, sent: SentReply) -> None:
    # A client that dropped the reply first (a pause) has reported on it already
    if sent.recorded: return
    consumer._cut_off_pending = PendingCutOff(sent.response_id, deadline=asyncio.get_running_loop().time() + CUT_OFF_REPORT_WAIT_SEC)

    # With none of its audio sent, the client has nothing to report on: nobody heard any of it
    if not sent.audio_sent:
        fire_and_log(record_cut_off(consumer, sent.response_id, heard_ms=0, paused_ms=0, received_at=datetime.now(timezone.utc)), name="chat::unheard_reply")

# Wait for the cut-off of a reply the backend cut off, so a reply attempt starts from what was heard
# (returns whether it had to wait)
async def settle_cut_off(consumer: ChatConsumer) -> bool:
    """
    The report usually arrives well before the user's next utterance is final, so this
    rarely waits. A cancelled attempt leaves the wait to the next, up to the same deadline.
    """
    pending = consumer._cut_off_pending
    if pending is None: return False

    waited = not pending.recorded.is_set()
    try:
        async with asyncio.timeout_at(pending.deadline): await pending.recorded.wait()
    except TimeoutError:
        logger.warning(f"{CC_MAIN} No cut-off report came for reply {CC_H}{pending.response_id}{CC_R}, so it stays as it was saved.{RESET}")
    consumer._cut_off_pending = None
    return waited


# --------------------------------------------------------------------------------
# What the Next Reply Attempt Reads
# --------------------------------------------------------------------------------
# The conversation one reply attempt reads: the saved turns, with a note on a reply that was cut off
def context_for_attempt(consumer: ChatConsumer) -> ChatContext:
    context = list(consumer.context_buffer)
    note    = consumer._cut_off
    if note is None: return context
    note.read = True

    # A reply heard in part carries its note after the words heard
    # (one the context no longer reaches back to has no turn left to carry it)
    if note.content is not None:
        heard = ("assistant", note.content, note.timestamp)
        noted = ("assistant", f"{note.content} {CUT_OFF_NOTE.format(unsaid=note.unsaid)}", note.timestamp)
        return [noted if (turn == heard) else turn for turn in context]

    # A reply nobody heard left the context, so its note goes where it was (the turns are in time order)
    index = next((i for i, turn in enumerate(context) if turn[2] > note.timestamp), len(context))
    context.insert(index, ("assistant", CUT_OFF_UNHEARD_NOTE.format(unsaid=note.unsaid), note.timestamp))
    return context

# A reply was saved: a note its attempt read has done its job
def clear_cut_off_note(consumer: ChatConsumer) -> None:
    note = consumer._cut_off
    if (note is not None) and note.read: consumer._cut_off = None
