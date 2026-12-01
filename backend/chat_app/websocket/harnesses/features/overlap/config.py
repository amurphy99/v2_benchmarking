"""
Overlapped speech tunables: when the avatar pauses, goes on, or gives way.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.features.overlap.config`

"""
OVERLAP_PAUSE_WORDS = 2    # Words said over the avatar's voice that pause it (one word alone never does)
OVERLAP_CLAIM_WORDS = 4    # Words that take the turn: the avatar stops, and the rest of its reply is dropped
OVERLAP_YIELD_SEC   = 0.5  # Time without a new word before a paused avatar goes on
OVERLAP_ONSET_SEC   = 0.4  # Speech recognized as ending this soon after the avatar's voice started began before it

# Phrases that only show the user is listening or fill a silence, by content language
# (alone over the avatar's voice they never pause it and get no reply; compared by `matching_text`)
OVERLAP_LISTENING_PHRASES = {
    "en": (
        "yeah", "yep", "yup", "yes", "okay", "ok", "alright", "all right", "right", "sure", "of course",
        "mm", "mhm", "hmm", "hm", "uh huh", "oh", "ah", "aha", "ooh", "wow", "cool", "nice", "really",
        "i see", "got it", "gotcha", "um", "uh", "er",
    ),
    "de": (
        "ja", "jaja", "jo", "genau", "okay", "ok", "alles klar", "in ordnung", "stimmt", "richtig", "klar", "na klar", "sicher", "natürlich",
        "mm", "mhm", "hmm", "hm", "aha", "ach so", "achso", "oh", "ah", "ach", "wow", "cool", "toll", "schön", "gut", "echt", "wirklich",
        "ich verstehe", "verstehe", "verstanden", "äh", "ähm", "öh", "hä",
    ),
    "el": (
        "ναι", "μάλιστα", "εντάξει", "οκ", "οκέι", "σωστά", "ακριβώς", "βέβαια", "βεβαίως", "φυσικά", "σίγουρα",
        "μμ", "μμμ", "χμ", "αχά", "α", "αα", "ω", "ωχ", "ουάου", "τέλεια", "ωραία", "καλά", "αλήθεια",
        "κατάλαβα", "καταλαβαίνω", "το κατάλαβα", "ε", "εε", "εμ",
    ),
}
