"""
Hand each speech result to the reply pipeline and the chat type's harness.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.consumers.processing.speech`

The STT provider calls these on the chat's event loop, in the order Google
returned the results, and a text client's `transcription` reaches `handle_final`
as well. An interim with new speech cancels an automatic reply before the harness
hears it, unless the harness is weighing the user's speech against the reply they
are hearing: it then decides what stops that reply. Staging a final for the next
reply stays with `ChatHandler`, which the caller schedules right after
`handle_final`. New words in an interim, and every final, also count as the chat
being used, so it doesn't go idle (`idle.py`). The voice detector hears both too,
to tell which of the voices it heard had words, and how soon Google found them
(`websocket/services/speech/voice_activity.py`).

"""
from __future__ import annotations
from typing     import TYPE_CHECKING

import logging
logger = logging.getLogger(__name__)

# From this project
from ....services.logging_utils import RESET, STT_MAIN
from  ...services.chatHelpers   import ChatHandler

if TYPE_CHECKING:
    from ...harnesses.base import FinalUtterance, InterimSpeech
    from  ..consumers      import ChatConsumer


# Cancel an automatic reply when the user says more, then let the harness hear the interim
def handle_interim(consumer: ChatConsumer, speech: InterimSpeech) -> None:
    if consumer._close_scheduled: return

    # New words mean the chat is in use
    if speech.new_speech: consumer.idle.note_activity()

    # A harness weighing this speech against the reply being heard decides what stops that reply
    if speech.new_speech and ChatHandler.note_stt_progress(consumer, cancel=(not consumer.harness.weighs_speech())):
        logger.info(f"{STT_MAIN} Interim speech progress: cancelling pending response. {RESET}")
    consumer.harness.on_interim(speech)

    # The voice detector notes when Google found new words, and where
    if speech.new_speech: consumer.voice_detector.note_interim(speech)

# Note the chat is in use, and let the harness and the voice detector hear a finished utterance,
# in order with the interims around it
def handle_final(consumer: ChatConsumer, utterance: FinalUtterance) -> None:
    if consumer._close_scheduled: return
    consumer.idle.note_activity()
    consumer.harness.on_final(utterance)
    consumer.voice_detector.note_final(utterance)
