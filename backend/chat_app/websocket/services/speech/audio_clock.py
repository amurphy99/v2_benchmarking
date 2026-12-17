"""
When each moment of the user's audio was captured, on the backend's clock.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.services.speech.audio_clock`

Google gives a word's time as a position in the audio it was sent, and the
recording and the biomarkers find their audio by position too. This turns a
position into a time, once for all of them, so a word, the recording's start,
and a biomarker window always agree.

The speech-to-text provider counts every chunk it accepts (`note`), and whoever
needs a time asks for one (`time_at`).

"""
from __future__  import annotations
from dataclasses import dataclass
from datetime    import datetime, timedelta

import logging
logger = logging.getLogger(__name__)

# From this project
from ....services.logging_utils import RESET, AUDIO_REC, AR_H, AR_R
from    .audio_recorder         import AUDIO_SAMPLE_RATE, AUDIO_SAMPLE_WIDTH

# A chunk this much later than the audio before it allows has audio missing in front of it
AUDIO_CLOCK_GAP = timedelta(seconds=0.5)


# One unbroken stretch of the user's audio
@dataclass(frozen=True, slots=True)
class AudioStretch:
    first    : int       # Its first sample, counted from the start of the chat's audio
    began_at : datetime  # When that sample was captured, as far as the chunks so far can tell


# ================================================================================
# Audio Clock
# ================================================================================
# Date any sample of one chat's audio, from when the chunks that carried it arrived
class AudioClock:
    """
    A chunk is handled some time after it was captured: the network trip at least,
    and longer when it had to wait (the chat was still connecting, or the network
    stalled). So its arrival only says when its audio was captured at the latest.
    The chunk that waited least says it best, and every sample is counted from that
    one. No sample is ever dated after its own chunk arrived.

    When audio goes missing (listening was paused, or the microphone's audio was
    lost), the chunks after it arrive later than the count allows, and a new stretch
    starts. A stalled network looks the same at first, and the chunks queued behind
    the first one then bring the new stretch back in line.

    NOTE: Every time is late by one network trip, since nothing says how long the
          quickest chunk took. A client's reports reach the backend just as late, so
          the two cancel in a wait measured from one to the other.

    NOTE: The chat's event loop counts chunks while the recognizer's thread reads
          times. A stretch is never changed in place, so a read sees a whole one.
    """
    # Start with no audio
    def __init__(self) -> None:
        self.samples    : int                = 0   # Samples counted so far (where the next chunk starts)
        self._stretches : list[AudioStretch] = []  # Every stretch, in order

    # Count one accepted chunk of 16-bit mono PCM, and return where it starts
    def note(self, pcm: bytes, received_at: datetime) -> int:
        samples       = len(pcm) // AUDIO_SAMPLE_WIDTH
        chunk         = AudioStretch(self.samples, received_at - _length(samples))
        self.samples += samples

        if not self._stretches:
            self._stretches.append(chunk)
            return chunk.first

        # When this chunk's arrival says the stretch it continues began
        stretch  = self._stretches[-1]
        began_at = chunk.began_at - _length(chunk.first - stretch.first)

        # Too late to follow the audio before it: something is missing, so a new stretch starts here
        missing = began_at - stretch.began_at
        if missing > AUDIO_CLOCK_GAP:
            logger.info(f"{AUDIO_REC} The user's audio jumped ahead {AR_H}{missing.total_seconds():.1f}s{AR_R} (a pause, a stalled network, or lost audio).{RESET}")
            self._stretches.append(chunk)

        # It waited less than any chunk before it, so it knows better when the stretch began
        elif began_at < stretch.began_at: self._stretches[-1] = AudioStretch(stretch.first, began_at)
        return chunk.first

    # When a sample was captured (`end`: when the audio before it ended, even with a gap right there)
    def time_at(self, sample: int, *, end: bool = False) -> datetime:
        for stretch in reversed(self._stretches):
            if (stretch.first < sample) or ((stretch.first == sample) and (not end)): break
        return stretch.began_at + _length(sample - stretch.first)


# How long this many samples last
def _length(samples: int) -> timedelta:
    return timedelta(seconds=samples / AUDIO_SAMPLE_RATE)
