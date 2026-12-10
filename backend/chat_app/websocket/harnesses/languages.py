"""
The languages a chat can run in, and what each sets for speech and the LLM.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.languages`

A chat runs in one language from start to finish: the participant's profile
language when the chat type supports it (`ChatHarness.LANGUAGES`), and US
English otherwise (`chat_language`). One row per language holds everything that
follows from it: the speech recognizer and its model, the voice, the rules added
to every LLM call, and whether the biomarker models can score it.

Every language speaks with the same named voice (`TTS_PERSONA`), so the avatar
sounds like one speaker in all of them. English and German are recognized by one
model, which both of Google's speech APIs serve (`STT_LONG_API` picks which).
That model never ends a Greek utterance on its own, so Greek uses the older
API's Greek model, which writes no punctuation (`services/speech/README.md`).

What the avatar says, and the words code listens for, are kept per content
language (`ChatLanguage.content`): a chat type's fixed lines and word lists are
dicts keyed by it, and its task files have one folder per translation
(`harnesses/README.md`, "Languages"). Code compares the user's words with those
lists through `matching_text`.

NOTE: This module is plain Python on purpose, with no Django, channels, or
      Google imports, so the harness modules still load wherever the notebook
      bridge runs them.

"""
from __future__  import annotations
from dataclasses import dataclass
from typing      import Literal

import re, unicodedata

# The named Chirp 3: HD voice every language speaks with (a placeholder until the study picks one)
TTS_PERSONA = "Achernar"

# The API that recognizes English and German, and what each API calls their model (the same one)
# TODO: Back to "v2" once the deployed key has `roles/speech.client` (`services/speech/README.md`)
STT_LONG_API   = "v1"
STT_LONG_MODEL = {"v1": "latest_long", "v2": "long"}

# The language a chat runs in when its chat type doesn't support the profile's
DEFAULT_CHAT_LANGUAGE = "en-US"

# The content language prompts and task files are written in (each translation has its own folder)
SOURCE_CONTENT = "en"

# The marks that end a sentence, and the two ways Greek writes its question mark (";" and U+037E)
SENTENCE_ENDS       = ".!?"
GREEK_QUESTION_ENDS = (";", "\u037e")

# Any Greek letter, and one Greek letter with the accent marks after it in decomposed text
GREEK_LETTER   = re.compile(r"[\u0370-\u03ff\u1f00-\u1fff]")
GREEK_ACCENTED = re.compile(r"([\u0370-\u03ff])[\u0300-\u036f]+")

# Rules every LLM call gets in a chat not in English (`name`: the language; `formal`: its address)
LLM_LANGUAGE_RULES = """
LANGUAGE:
- The user speaks {name}, and their words come from a {name} speech recognizer.
- Everything the user will hear or read must be in natural, simple {name}: every spoken line
  and question, and anything written on their card. Address them formally ({formal}).
- When you quote the user's words, keep them in {name}, as they said them.
- Write every other field (reasons, notes, assessments) in English.
- The examples in these instructions are in English. Say the same kind of thing in {name}, and
  never copy their English wording.
""".strip()

# What the Greek rules add (its recognition model writes no punctuation)
LLM_GREEK_RULES = """
- The recognizer writes no punctuation, so tell questions and sentence ends from the words.
- End a question of your own with the Greek question mark (;).
""".strip()


# --------------------------------------------------------------------------------
# Chat Languages
# --------------------------------------------------------------------------------
# One language a chat can run in, and everything that follows from it
@dataclass(frozen=True, slots=True)
class ChatLanguage:
    code            : str                  # BCP-47 tag, as `Profile.language` and `ChatRun.language` save it
    name            : str                  # Its name in English, as instructions to the LLM write it
    content         : str                  # Which translation of the spoken lines, word lists, and task files it uses
    stt_api         : Literal["v1", "v2"]  # Google Speech-to-Text API that recognizes it (`speech/stt/recognition_api.py`)
    stt_model       : str                  # That API's recognition model
    stt_punctuation : bool                 # The model punctuates its transcripts
    tts_voice       : str                  # Google text-to-speech voice that speaks it
    sentence_ends   : str                  # The marks that end a sentence in its text
    llm_rules       : str | None           # Added to every LLM call's instructions (None for English)
    biomarkers      : bool                 # The biomarker models can score it (they were trained on English)

# The persona's voice for one language
def _voice(code: str) -> str:
    return f"{code}-Chirp3-HD-{TTS_PERSONA}"

# Every language a chat can run in, by its BCP-47 tag
CHAT_LANGUAGES = {language.code: language for language in (
    ChatLanguage(code="en-US", name="English", content="en", stt_api=STT_LONG_API, stt_model=STT_LONG_MODEL[STT_LONG_API], stt_punctuation=True,  tts_voice=_voice("en-US"), sentence_ends=SENTENCE_ENDS, biomarkers=True,  llm_rules=None),
    ChatLanguage(code="en-GB", name="English", content="en", stt_api=STT_LONG_API, stt_model=STT_LONG_MODEL[STT_LONG_API], stt_punctuation=True,  tts_voice=_voice("en-GB"), sentence_ends=SENTENCE_ENDS, biomarkers=True,  llm_rules=None),
    ChatLanguage(code="de-DE", name="German",  content="de", stt_api=STT_LONG_API, stt_model=STT_LONG_MODEL[STT_LONG_API], stt_punctuation=True,  tts_voice=_voice("de-DE"), sentence_ends=SENTENCE_ENDS, biomarkers=False, llm_rules=LLM_LANGUAGE_RULES.format(name="German", formal="Sie, never du")),
    ChatLanguage(code="el-GR", name="Greek",   content="el", stt_api="v1",         stt_model="default",                      stt_punctuation=False, tts_voice=_voice("el-GR"), sentence_ends=SENTENCE_ENDS + "".join(GREEK_QUESTION_ENDS), biomarkers=False, llm_rules=LLM_LANGUAGE_RULES.format(name="Greek", formal="εσείς, never εσύ") + "\n" + LLM_GREEK_RULES),
)}

# The language a chat runs in: the profile's when its chat type has it, and US English otherwise
def chat_language(profile_language: str, supported: tuple[str, ...]) -> ChatLanguage:
    return CHAT_LANGUAGES[profile_language if (profile_language in supported) else DEFAULT_CHAT_LANGUAGE]

# The content languages a chat type needs its lines and files in, for the languages it runs in
def content_languages(codes: tuple[str, ...]) -> tuple[str, ...]:
    return tuple(dict.fromkeys(CHAT_LANGUAGES[code].content for code in codes))


# --------------------------------------------------------------------------------
# Comparing Text
# --------------------------------------------------------------------------------
# Text as code compares it with a word list: without case, or the accents on Greek letters
def matching_text(text: str) -> str:
    """
    Greek writes a word with one accent, two, or none, by where it falls in a sentence,
    so its accents come off. German umlauts stay: they tell words apart ("schon", "schön").
    """
    decomposed = unicodedata.normalize("NFD", text.casefold())
    return unicodedata.normalize("NFC", GREEK_ACCENTED.sub(r"\1", decomposed))

# Whether spoken text ends by asking something (";" is a question mark only in Greek text)
def asks_question(text: str) -> bool:
    return text.endswith("?") or (text.endswith(GREEK_QUESTION_ENDS) and (GREEK_LETTER.search(text) is not None))
