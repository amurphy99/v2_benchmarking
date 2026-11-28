"""
Overlapped speech tunables: when the avatar pauses, goes on, or gives way.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.features.overlap.config`

"""
OVERLAP_PAUSE_WORDS = 2    # Words said over the avatar's voice that pause it (one word alone never does)
OVERLAP_CLAIM_WORDS = 4    # Words that take the turn: the avatar stops, and the rest of its reply is dropped
OVERLAP_YIELD_SEC   = 0.5  # Time without a new word before a paused avatar goes on
OVERLAP_ONSET_SEC   = 0.4  # Speech recognized as ending this soon after the avatar's voice started began before it

# Phrases that only show the user is listening or fill a silence. Alone over the avatar's voice,
# they never pause it and get no reply (as the recognizer writes them: no case or punctuation)
OVERLAP_LISTENING_PHRASES = (
    "yeah", "yep", "yup", "yes", "okay", "ok", "alright", "all right", "right", "sure", "of course",
    "mm", "mhm", "hmm", "hm", "uh huh", "oh", "ah", "aha", "ooh", "wow", "cool", "nice", "really",
    "i see", "got it", "gotcha", "um", "uh", "er",
)
