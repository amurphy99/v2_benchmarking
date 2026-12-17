"""
A chat's language: what picks it, and what speech and the LLM take from it.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_chat_languages`

A chat runs in its participant's profile language when its chat type has that
language, and in US English otherwise. These tests check that choice, the row
each language gives the speech recognizer and the voice, the rules a chat that
isn't in English adds to every LLM call, and that every line the avatar says
from code and every word list code reads with exists in each language a chat
type runs in. Google's clients are stand-ins throughout, so nothing here reaches
a speech service.

"""
from dataclasses   import replace
from datetime      import datetime, timedelta, timezone
from types         import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import asyncio, unittest

from channels.db      import database_sync_to_async as db_s2a
from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator

from django.contrib.auth import get_user_model
from django.test         import TransactionTestCase

from pydantic import BaseModel, ValidationError

# From this project
from chat_app.models                                                   import Account, ChatRun, ChatSession, Profile, UserSettings
from chat_app.services.db_services                                     import ChatService
from chat_app.services.llm.structured_api                              import StructuredAPI
from chat_app.websocket.harnesses.cooperative_planning                 import harness as cooperative_harness, prompts as cooperative_prompts
from chat_app.websocket.harnesses.features.intro                       import prompts as intro_prompts
from chat_app.websocket.harnesses.features.overlap.config              import OVERLAP_LISTENING_PHRASES
from chat_app.websocket.harnesses.features.reply_gate.response_models  import Clarify
from chat_app.websocket.harnesses.languages                            import CHAT_LANGUAGES, ChatLanguage, STT_LONG_API, STT_LONG_MODEL, TTS_PERSONA, asks_question, chat_language, content_languages, matching_text
from chat_app.websocket.harnesses.map_task                             import behaviors as map_behaviors, cues as map_cues, finish as map_finish, harness as map_harness
from chat_app.websocket.harnesses.map_task                             import maps as map_files, pipelines as map_pipelines, prompts as map_prompts, understanding as map_reading
from chat_app.websocket.harnesses.negotiation                          import harness as negotiation_harness, prompts as negotiation_prompts
from chat_app.websocket.harnesses.planning                             import behaviors as planning_behaviors, prompts as planning_prompts
from chat_app.websocket.harnesses.planning.response_models             import ClarifyingQuestion
from chat_app.websocket.harnesses.registry                             import CHAT_TYPES, build_harness
from chat_app.websocket.harnesses.speech_elicitation                   import behaviors as elicitation_behaviors, harness as elicitation_harness, topics as elicitation_topics
from chat_app.websocket.harnesses.speech_elicitation.response_models   import ElicitationTurn
from chat_app.websocket.routing                                        import websocket_urlpatterns
from chat_app.websocket.services.chatHelpers                           import ChatHandler
from chat_app.websocket.services.speech.audio_clock                    import AudioClock
from chat_app.websocket.services.speech.audio_recorder                 import AUDIO_SAMPLE_RATE
from chat_app.websocket.services.speech.stt.recognition_api            import STT_V2_MAX_REQUEST_BYTES, RecognitionV1, RecognitionV2, recognition_api
from chat_app.websocket.services.speech.stt.speechProvider             import SpeechToTextProvider
from chat_app.websocket.services.speech.tts                            import tts_google, tts_streaming

# Where the recognition API, the STT provider, and the registry look up what these tests replace
RECOGNITION_API = "chat_app.websocket.services.speech.stt.recognition_api"
STT_PROVIDER    = "chat_app.websocket.services.speech.stt.speechProvider"
REGISTRY_LOGGER = "chat_app.websocket.harnesses.registry"
CONSUMER_LOGGER = "chat_app.websocket.consumers"

# Each language as the tests name it, and every content language the task chats are translated into
ENGLISH, BRITISH, GERMAN, GREEK = (CHAT_LANGUAGES[code] for code in ("en-US", "en-GB", "de-DE", "el-GR"))
CONTENTS                        = ("en", "de", "el")

# The chat types that run in German and Greek
TASK_CHAT_TYPES = ("speech_elicitation", "cooperative_planning", "negotiation", "map_task")

# One call's messages, before any language rules join them
MESSAGES = [{"role": "system", "content": "Reply to the user."}, {"role": "assistant", "content": "Hallo!"}, {"role": "user", "content": "Guten Tag."}]

# Long enough for a chat socket to connect or close
SOCKET_TIMEOUT_SEC = 5


# A model call's structured answer
class Answer(BaseModel):
    text : str = "Okay."


# ================================================================================
# The Language Table
# ================================================================================
class LanguageTableTests(unittest.TestCase):
    # English and German share one model on the API the switch picks, and Greek has the v1 model
    def test_each_language_sets_its_recognizer(self) -> None:
        recognizers = {code: (language.stt_api, language.stt_model, language.stt_punctuation) for code, language in CHAT_LANGUAGES.items()}
        long_model  = (STT_LONG_API, STT_LONG_MODEL[STT_LONG_API], True)
        self.assertEqual(recognizers, {
            "en-US" : long_model,
            "en-GB" : long_model,
            "de-DE" : long_model,
            "el-GR" : ("v1", "default", False),
        })

    # Each language's name in English, as instructions to the LLM write it
    def test_each_language_has_its_english_name(self) -> None:
        self.assertEqual({code: language.name for code, language in CHAT_LANGUAGES.items()}, {"en-US": "English", "en-GB": "English", "de-DE": "German", "el-GR": "Greek"})

    # One named voice speaks every language, so the avatar sounds like the same speaker in each
    def test_every_language_speaks_with_the_same_persona(self) -> None:
        for code, language in CHAT_LANGUAGES.items():
            with self.subTest(code): self.assertEqual(language.tts_voice, f"{code}-Chirp3-HD-{TTS_PERSONA}")

    # Only a chat that isn't in English adds rules to its LLM calls, and they ask for the formal address
    def test_only_other_languages_add_rules_for_the_llm(self) -> None:
        self.assertIsNone(ENGLISH.llm_rules)
        self.assertIsNone(BRITISH.llm_rules)
        for language, name, formal in ((GERMAN, "German", "Sie"), (GREEK, "Greek", "εσείς")):
            with self.subTest(language.code):
                self.assertIn(f"The user speaks {name}", language.llm_rules)
                self.assertIn(formal,                    language.llm_rules)
                self.assertIn("in English",              language.llm_rules)

        # Greek's recognizer writes no punctuation, which its rules say (German's writes it)
        self.assertIn   ("no punctuation", GREEK .llm_rules)
        self.assertNotIn("no punctuation", GERMAN.llm_rules)

    # The biomarker models were trained on English, so only English chats are scored
    def test_only_english_chats_are_scored_for_biomarkers(self) -> None:
        self.assertEqual({code: language.biomarkers for code, language in CHAT_LANGUAGES.items()}, {"en-US": True, "en-GB": True, "de-DE": False, "el-GR": False})

    # A participant's profile can be set to every language a chat can run in
    def test_every_chat_language_is_a_profile_choice(self) -> None:
        self.assertLessEqual(set(CHAT_LANGUAGES), {code for code, _label in Profile.LANGUAGE_CHOICES})

    # English in either spelling shares one translation, and each other language has its own
    def test_content_languages_are_listed_once_each(self) -> None:
        self.assertEqual(content_languages(("en-US", "en-GB", "de-DE", "el-GR")), CONTENTS)
        self.assertEqual(content_languages(("en-US", "en-GB")),                   ("en",))


class TextComparisonTests(unittest.TestCase):
    # Greek words match with any accents and in any case, and a final sigma matches a plain one
    def test_greek_matches_without_its_accents(self) -> None:
        self.assertEqual(matching_text("Το αυτοκίνητό μου"), matching_text("το αυτοκινητο μου"))
        self.assertEqual(matching_text("ΓΈΦΥΡΑΣ"),           matching_text("γέφυρας"))
        self.assertEqual(matching_text("πού είναι"),         "που ειναι")

    # German keeps its umlauts, which tell words apart, and "ß" matches "ss"
    def test_german_keeps_its_umlauts(self) -> None:
        self.assertNotEqual(matching_text("schön"), matching_text("schon"))
        self.assertEqual   (matching_text("Für die BRÜCKE"), "für die brücke")
        self.assertEqual   (matching_text("Straße"),         matching_text("STRASSE"))

    # Greek writes its question mark as a semicolon, which is no question in any other language
    def test_a_semicolon_asks_a_question_only_in_greek(self) -> None:
        self.assertTrue (asks_question("Do you have a bus?"))
        self.assertTrue (asks_question("Haben Sie einen Bus?"))
        self.assertTrue (asks_question("Έχετε λεωφορείο;"))
        self.assertTrue (asks_question("Έχετε λεωφορείο\u037e"))
        self.assertFalse(asks_question("Wait;"))
        self.assertFalse(asks_question("Έχω λεωφορείο."))


# ================================================================================
# Which Language a Chat Runs In
# ================================================================================
class ChatLanguageChoiceTests(unittest.TestCase):
    # A task chat runs in the profile's language, in any of the four it has
    def test_a_task_chat_runs_in_the_profiles_language(self) -> None:
        for chat_type in TASK_CHAT_TYPES:
            for code in CHAT_LANGUAGES:
                with self.subTest(chat_type=chat_type, code=code), self.assertNoLogs(REGISTRY_LOGGER, level="INFO"):
                    self.assertIs(build_harness(SimpleNamespace(), chat_type, None, None, code).language, CHAT_LANGUAGES[code])

    # A profile set to a language no chat type has gets the whole chat in US English, logged once
    def test_a_language_no_chat_type_has_runs_in_english(self) -> None:
        for chat_type in (*TASK_CHAT_TYPES, "unguided"):
            with self.subTest(chat_type), self.assertLogs(REGISTRY_LOGGER, level="INFO") as logged:
                harness = build_harness(SimpleNamespace(), chat_type, None, None, "fr-FR")
            self.assertIs(harness.language, ENGLISH)
            self.assertEqual(len(logged.records), 1)
            self.assertIn("fr-FR", logged.output[0])

    # An untranslated chat type runs in English for a German profile (British English for a British one)
    def test_a_chat_type_without_the_language_runs_in_english(self) -> None:
        with self.assertLogs(REGISTRY_LOGGER, level="INFO"):
            self.assertIs(build_harness(SimpleNamespace(), "unguided", None, None, "de-DE").language, ENGLISH)
        self.assertIs(build_harness(SimpleNamespace(), "unguided", None, None, "en-GB").language, BRITISH)

    # Every language a chat type lists is one a chat can run in
    def test_every_chat_types_languages_are_in_the_table(self) -> None:
        for name, harness_class in CHAT_TYPES.items():
            with self.subTest(name): self.assertLessEqual(set(harness_class.LANGUAGES), set(CHAT_LANGUAGES))

    # The choice itself: the profile's language when it is supported, and US English otherwise
    def test_the_choice_is_the_profiles_language_or_english(self) -> None:
        self.assertIs(chat_language("el-GR", ("en-US", "el-GR")), GREEK)
        self.assertIs(chat_language("el-GR", ("en-US", "en-GB")), ENGLISH)


# ================================================================================
# Translated Lines and Word Lists
# ================================================================================
class TranslatedContentTests(unittest.TestCase):
    # Every line the avatar says from code and every word list code reads with, by its table's name
    TABLES = {
        "intro hello"               : intro_prompts.INTRO_HELLO,
        "intro question"            : intro_prompts.INTRO_QUESTION,
        "intro ready"               : intro_prompts.INTRO_READY,
        "intro begin"               : intro_prompts.INTRO_BEGIN,
        "intro wait"                : intro_prompts.INTRO_WAIT,
        "intro say again"           : intro_prompts.INTRO_SAY_AGAIN,
        "overlap listening phrases" : OVERLAP_LISTENING_PHRASES,
        "elicitation openings"      : elicitation_topics.ELICITATION_OPENINGS,
        "elicitation topics"        : elicitation_topics.ELICITATION_TOPICS,
        "elicitation sounds"        : elicitation_behaviors.ELICITATION_SOUNDS,
        "elicitation say more"      : elicitation_harness.MSG_SAY_MORE,
        "planning scenarios"        : cooperative_harness.COOPERATIVE_SCENARIOS,
        "planning say again"        : cooperative_prompts.MSG_SAY_AGAIN,
        "planning recap"            : cooperative_prompts.COOPERATIVE_RECAP,
        "planning recap joins"      : planning_prompts.PLANNING_RECAP_JOINS,
        "planning intro rules"      : cooperative_prompts.COOPERATIVE_INTRO_RULES,
        "planning sounds"           : planning_behaviors.PLANNING_SOUNDS,
        "planning card labels"      : cooperative_prompts.COOPERATIVE_CARD_LABELS,
        "negotiation scenarios"     : negotiation_harness.NEGOTIATION_SCENARIOS,
        "negotiation say again"     : negotiation_prompts.MSG_SAY_AGAIN,
        "negotiation recap"         : negotiation_prompts.NEGOTIATION_RECAP,
        "negotiation intro rules"   : negotiation_prompts.NEGOTIATION_INTRO_RULES,
        "negotiation card labels"   : negotiation_prompts.NEGOTIATION_CARD_LABELS,
        "map maps"                  : map_harness.MAP_TASK_MAPS,
        "map say again"             : map_harness.MSG_SAY_AGAIN,
        "map sounds"                : map_behaviors.MAP_TASK_SOUNDS,
        "map intro"                 : map_prompts.MAP_TASK_INTRO,
        "map name forms"            : map_files.MAP_TASK_NAME_FORMS,
        "map reached finish"        : map_finish.MSG_REACHED_FINISH,
        "map finish confirmed"      : map_finish.MSG_FINISH_CONFIRMED,
        "map finish check"          : map_finish.MSG_FINISH_CHECK,
        "map spoken regions"        : map_finish.MAP_TASK_SPOKEN_REGIONS,
        "map beside"                : map_finish.MAP_TASK_BESIDE,
        "map beside here"           : map_finish.MAP_TASK_BESIDE_HERE,
        "map where question"        : map_pipelines.MAP_TASK_WHERE_QUESTION,
        "map draft directions"      : map_pipelines.MAP_TASK_DRAFT_DIRECTIONS,
        "map draft have"            : map_pipelines.MSG_DRAFT_HAVE,
        "map draft where"           : map_pipelines.MSG_DRAFT_WHERE,
        "map draft here"            : map_pipelines.MSG_DRAFT_HERE,
        "map draft far"             : map_pipelines.MSG_DRAFT_FAR,
        "map question"              : map_reading.MAP_TASK_QUESTION,
        "map move verb"             : map_reading.MAP_TASK_MOVE_VERB,
        "map plural"                : map_reading.MAP_TASK_PLURAL,
        "map spoken directions"     : map_cues.MAP_TASK_SPOKEN_DIRECTIONS,
    }

    # A chat in any content language finds its entry in every table
    def test_every_table_has_every_content_language(self) -> None:
        for name, table in self.TABLES.items():
            with self.subTest(name): self.assertEqual(tuple(table), CONTENTS)

    # A table keyed further (a sound's name, a direction, a variant) has the same keys in every language
    def test_every_language_has_the_same_entries(self) -> None:
        for name, table in self.TABLES.items():
            if not isinstance(table["en"], dict): continue
            for content in ("de", "el"):
                with self.subTest(name=name, content=content): self.assertEqual(set(table[content]), set(table["en"]))

    # A line the avatar says was translated, not copied from the English one
    def test_no_spoken_line_is_left_in_english(self) -> None:
        for name, table in self.TABLES.items():
            if not isinstance(table["en"], str) or (name == "map plural"): continue
            for content in ("de", "el"):
                with self.subTest(name=name, content=content): self.assertNotEqual(table[content], table["en"])

    # Each task chat type runs in exactly the content languages every table above has
    def test_task_chat_types_run_in_every_translated_language(self) -> None:
        for chat_type in TASK_CHAT_TYPES:
            with self.subTest(chat_type): self.assertEqual(content_languages(CHAT_TYPES[chat_type].LANGUAGES), CONTENTS)

    # A line that asks something ends as a question in its own language
    def test_every_question_line_asks_a_question(self) -> None:
        questions = ("intro question", "intro ready", "intro say again", "elicitation say more", "planning say again", "planning recap", "negotiation say again", "negotiation recap", "map say again", "map finish check")
        for name in questions:
            for content, line in self.TABLES[name].items():
                with self.subTest(name=name, content=content): self.assertTrue(asks_question(line), line)


# ================================================================================
# Language Rules in LLM Calls
# ================================================================================
class LanguageRulesTests(unittest.IsolatedAsyncioTestCase):
    # The messages one request sends the endpoint, for a chat in one language
    async def sent_messages(self, language: object) -> list[dict[str, str]]:
        api    = StructuredAPI(timeout_sec=1.0, max_retries=0, retry_delay_sec=0.0)
        create = AsyncMock(return_value=Answer())
        with patch.object(api, "client", SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))):
            await api._request(label="reply", response_model=Answer, messages=MESSAGES, temperature=0.0, language=language)
        return create.await_args.kwargs["messages"]

    # An English chat's messages go out exactly as its chat type built them
    async def test_english_messages_are_left_alone(self) -> None:
        for language in (ENGLISH, BRITISH):
            with self.subTest(language.code): self.assertEqual(await self.sent_messages(language), MESSAGES)

    # A German or Greek chat's rules end the one system message, and the conversation follows unchanged
    async def test_another_languages_rules_end_the_instructions(self) -> None:
        for language in (GERMAN, GREEK):
            with self.subTest(language.code):
                sent = await self.sent_messages(language)
                self.assertEqual(sent[0], {"role": "system", "content": f"Reply to the user.\n\n{language.llm_rules}"})
                self.assertEqual(sent[1:], MESSAGES[1:])
                self.assertEqual([message["role"] for message in sent].count("system"), 1)

        # The chat type's own messages are never changed in place
        self.assertEqual(MESSAGES[0]["content"], "Reply to the user.")


class QuestionCheckTests(unittest.TestCase):
    # A reply that must hand the turn back passes with a question in any of the chat's languages
    def test_a_question_in_any_language_passes(self) -> None:
        for question in ("Sorry, did you say 'tad person'?", "Entschuldigung, meinten Sie den Bus?", "Συγγνώμη, είπατε «λεωφορείο»;"):
            with self.subTest(question):
                self.assertEqual(Clarify(next_step="clarify", misheard="x", message=question).message, question)
                self.assertEqual(ClarifyingQuestion(understood="x", message=question).message, question)
                self.assertEqual(ElicitationTurn(basis="b", move="follow_up", behavior="none", message=question).message, question)

    # A statement is refused in every language, and so is an English reply that ends on a semicolon
    def test_a_statement_is_refused(self) -> None:
        for statement in ("That sounds nice.", "Das klingt schön.", "Ακούγεται ωραίο.", "That sounds nice;"):
            with self.subTest(statement):
                with self.assertRaises(ValidationError): Clarify(next_step="clarify", misheard="x", message=statement)
                with self.assertRaises(ValidationError): ClarifyingQuestion(understood="x", message=statement)
                with self.assertRaises(ValidationError): ElicitationTurn(basis="b", move="follow_up", behavior="none", message=statement)


# ================================================================================
# Speech Recognition
# ================================================================================
# A row with English and German's model on one API, as `STT_LONG_API` would build it
def on_api(language: ChatLanguage, api: str) -> ChatLanguage:
    return replace(language, stt_api=api, stt_model=STT_LONG_MODEL[api])


# Builds either recognition API around stand-in Google clients
class RecognitionTestCase(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        for target, value in ((f"{RECOGNITION_API}.speech.SpeechClient", Mock()), (f"{RECOGNITION_API}.speech_v2.SpeechClient", Mock()), (f"{RECOGNITION_API}.google_auth.default", Mock(return_value=(Mock(), "test-project")))):
            replaced = patch(target, value)
            replaced.start()
            self.addCleanup(replaced.stop)


class RecognitionApiTests(RecognitionTestCase):
    # On v2, English and German streams go to `long`, with punctuation, word times, and interims on
    def test_english_and_german_stream_to_the_v2_model(self) -> None:
        for language in (ENGLISH, BRITISH, GERMAN):
            with self.subTest(language.code):
                api      = recognition_api(on_api(language, "v2"))
                settings = api._config.config
                self.assertIsInstance(api, RecognitionV2)
                self.assertEqual((settings.model, list(settings.language_codes)), ("long", [language.code]))
                self.assertEqual((settings.features.enable_automatic_punctuation, settings.features.enable_word_time_offsets), (True, True))
                self.assertEqual((settings.explicit_decoding_config.sample_rate_hertz, settings.explicit_decoding_config.audio_channel_count), (16_000, 1))
                self.assertTrue(api._config.streaming_features.interim_results)
                self.assertEqual(api._recognizer, "projects/test-project/locations/us/recognizers/_")

    # On v1, English and German streams go to `latest_long`, with both punctuation settings on
    def test_english_and_german_stream_to_the_v1_model(self) -> None:
        for language in (ENGLISH, BRITISH, GERMAN):
            with self.subTest(language.code):
                api      = recognition_api(on_api(language, "v1"))
                settings = api._config.config
                self.assertIsInstance(api, RecognitionV1)
                self.assertEqual((settings.language_code, settings.model, settings.sample_rate_hertz), (language.code, "latest_long", 16_000))
                self.assertEqual((settings.enable_automatic_punctuation, settings.enable_spoken_punctuation, settings.enable_word_time_offsets), (True, True, True))
                self.assertTrue(api._config.interim_results)

    # Greek streams go to the v1 model that has it, which writes no punctuation
    def test_greek_streams_to_the_v1_model(self) -> None:
        api      = recognition_api(GREEK)
        settings = api._config.config
        self.assertIsInstance(api, RecognitionV1)
        self.assertEqual((settings.language_code, settings.model, settings.sample_rate_hertz), ("el-GR", "default", 16_000))
        self.assertEqual((settings.enable_automatic_punctuation, settings.enable_spoken_punctuation, settings.enable_word_time_offsets), (False, False, True))
        self.assertTrue(api._config.interim_results)

    # A v2 stream names its recognizer and settings first, then sends its audio in pieces Google accepts
    def test_a_v2_stream_sends_its_settings_first_and_splits_large_audio(self) -> None:
        api      = recognition_api(on_api(GERMAN, "v2"))
        requests = list(api._requests([bytes(60_000), b"\x01\x02"]))

        self.assertEqual((requests[0].recognizer, requests[0].streaming_config, requests[0].audio), (api._recognizer, api._config, b""))
        self.assertEqual([len(request.audio) for request in requests[1:]], [STT_V2_MAX_REQUEST_BYTES, STT_V2_MAX_REQUEST_BYTES, 10_000, 2])
        self.assertEqual(b"".join(request.audio for request in requests[1:]), bytes(60_000) + b"\x01\x02")

    # A v1 stream hands its settings over beside its audio requests
    def test_a_v1_stream_sends_its_settings_beside_its_audio(self) -> None:
        api = recognition_api(GREEK)
        api._client.streaming_recognize.side_effect = lambda config, requests: [request.audio_content for request in requests]
        self.assertEqual(api.responses([b"one", b"two"]), [b"one", b"two"])
        self.assertIs(api._client.streaming_recognize.call_args.kwargs["config"], api._config)

    # Each API reads a result's end time and a word's times from its own fields
    def test_each_api_reads_its_own_result_fields(self) -> None:
        end, start, stop = timedelta(seconds=1.5), timedelta(seconds=0.2), timedelta(seconds=0.6)
        v2, v1           = recognition_api(on_api(ENGLISH, "v2")), recognition_api(GREEK)
        self.assertEqual((v2.result_end(SimpleNamespace(result_end_offset=end)), v2.word_times(SimpleNamespace(start_offset=start, end_offset=stop))), (end, (start, stop)))
        self.assertEqual((v1.result_end(SimpleNamespace(result_end_time=end)),   v1.word_times(SimpleNamespace(start_time=start,   end_time=stop))),   (end, (start, stop)))

    # Credentials that name no project can't address a v2 recognizer: refused before any stream opens
    def test_credentials_without_a_project_are_refused(self) -> None:
        with patch(f"{RECOGNITION_API}.google_auth.default", Mock(return_value=(Mock(), None))):
            with self.assertRaisesRegex(RuntimeError, "name no project"): recognition_api(on_api(ENGLISH, "v2"))


class RecognizedSpeechTests(RecognitionTestCase):
    """
    Either API's results reach the chat as the same interim and the same word
    times, each on the wall clock from the moment the stream's audio began.
    """
    # When the stand-in stream's first audio was captured
    STREAM_START = datetime(2026, 11, 30, 12, 0, 0, tzinfo=timezone.utc)

    # One interim and one final with a word, as each API's results carry them
    RESULTS = {
        "v2": [
            SimpleNamespace(is_final=False, stability=0.9, result_end_offset=timedelta(seconds=1.5), alternatives=[SimpleNamespace(transcript="Guten", words=[])]),
            SimpleNamespace(is_final=True,                 result_end_offset=timedelta(seconds=2.0), alternatives=[SimpleNamespace(transcript="Guten Tag.", words=[SimpleNamespace(word="Guten", start_offset=timedelta(seconds=0.2), end_offset=timedelta(seconds=0.6))])]),
        ],
        "v1": [
            SimpleNamespace(is_final=False, stability=0.9, result_end_time=timedelta(seconds=1.5), alternatives=[SimpleNamespace(transcript="Guten", words=[])]),
            SimpleNamespace(is_final=True,                 result_end_time=timedelta(seconds=2.0), alternatives=[SimpleNamespace(transcript="Guten Tag.", words=[SimpleNamespace(word="Guten", start_time=timedelta(seconds=0.2), end_time=timedelta(seconds=0.6))])]),
        ],
    }

    # Hand one API's results to a provider; return the interim the chat heard and the words it staged
    async def recognized(self, language: object) -> tuple[object, list[dict[str, object]]]:
        consumer = type("WeakConsumer", (), {})()  # The provider only keeps a weak reference to it
        stage    = AsyncMock()
        with patch(f"{STT_PROVIDER}.handle_interim") as heard, patch(f"{STT_PROVIDER}.handle_final"), patch.object(ChatHandler, "stage_and_schedule", new=stage):
            clock    = AudioClock()
            provider = SpeechToTextProvider(consumer=consumer, loop=asyncio.get_running_loop(), language=language, clock=clock)

            # The stream's audio began at its start, and two seconds of it have arrived
            provider._stream_first_sample = clock.note(b"\x00\x00" * (2 * AUDIO_SAMPLE_RATE), self.STREAM_START + timedelta(seconds=2))
            provider._listen_responses([SimpleNamespace(results=self.RESULTS[language.stt_api])], [])
            await asyncio.sleep(0.05)
        return heard.call_args.args[1], stage.await_args.args[3]

    # The v2 and v1 results give the chat the same interim and the same word times
    async def test_both_apis_give_the_chat_the_same_speech(self) -> None:
        for language in (on_api(GERMAN, "v2"), GREEK):
            with self.subTest(language.stt_api):
                interim, words = await self.recognized(language)
                self.assertEqual((interim.text, interim.new_speech, interim.stability), ("Guten", True, 0.9))
                self.assertEqual(interim.ended_at, self.STREAM_START + timedelta(seconds=1.5))
                self.assertEqual(words, [{"word": "Guten", "start": self.STREAM_START + timedelta(seconds=0.2), "end": self.STREAM_START + timedelta(seconds=0.6)}])


# ================================================================================
# The Voice
# ================================================================================
class SpeechVoiceTests(unittest.TestCase):
    # The provider asks Google for the voice of the chat's language
    def test_the_provider_speaks_with_the_languages_voice(self) -> None:
        with patch.object(tts_google.g_tts, "TextToSpeechClient"):
            for language in CHAT_LANGUAGES.values():
                with self.subTest(language.code):
                    voice = tts_google.TextToSpeechProvider(language)._voice
                    self.assertEqual((voice.language_code, voice.name), (language.code, language.tts_voice))

    # A Greek reply splits into sentences at its question mark, which no other language's reply does
    def test_a_reply_splits_at_its_own_languages_sentence_ends(self) -> None:
        greek   = "Πώς ήταν η μέρα σας σήμερα; Ελπίζω να περάσατε όμορφα."
        english = "It was a long day; I stayed in. What did you get up to today?"
        self.assertEqual(tts_streaming._speech_pieces(greek,   GREEK  .sentence_ends), ["Πώς ήταν η μέρα σας σήμερα;", "Ελπίζω να περάσατε όμορφα."])
        self.assertEqual(tts_streaming._speech_pieces(english, ENGLISH.sentence_ends), ["It was a long day; I stayed in.", "What did you get up to today?"])
        self.assertEqual(tts_streaming._speech_pieces(greek,   ENGLISH.sentence_ends), [greek])


# ================================================================================
# A Chat Connection in Each Language
# ================================================================================
# A participant's web chat with its recognizer, recording, sounds, and opening turn replaced
class ChatLanguageConnectionTests(TransactionTestCase):
    def setUp(self) -> None:
        self.user    = get_user_model().objects.create_user(username="language_participant")
        self.profile = Profile.objects.create(account=Account.objects.create(user=self.user, role="patient"), run_biomarkers=True)
        UserSettings.objects.create(profile=self.profile)

        # The recognizer every connection builds, so a test can read the language it was given
        self.provider_class = Mock()
        recorder_class      = Mock()
        recorder_class.return_value.finalize.return_value = None

        for replacement in (
            patch("chat_app.websocket.consumers.consumers.SpeechToTextProvider", new=self.provider_class),
            patch("chat_app.websocket.consumers.consumers.SessionAudioRecorder", new=recorder_class),
            patch("chat_app.websocket.harnesses.features.backchannels.cue.synthesize_sounds", new=AsyncMock(return_value={})),
            patch.object(ChatService, "close_session",        new=AsyncMock(return_value=None)),
            patch.object(ChatHandler, "request_harness_turn", new=Mock(return_value=None)),
        ):
            replacement.start()
            self.addCleanup(replacement.stop)

    # Set the profile's language, open one chat, and close it again
    async def run_chat(self, profile_language: str, chat_type: str | None) -> None:
        await db_s2a(Profile.objects.filter(id=self.profile.id).update)(language=profile_language)
        socket = WebsocketCommunicator(URLRouter(websocket_urlpatterns), "/ws/chat/")
        socket.scope.update({"user": self.user, "source": "webapp", "chat_type": chat_type, "condition": None, "variant": None, "avatar": "", "subtitles": "", "study_step": None})
        accepted, _ = await socket.connect(timeout=SOCKET_TIMEOUT_SEC)
        self.assertTrue(accepted)
        await socket.disconnect(timeout=SOCKET_TIMEOUT_SEC)

    # The language the recognizer was built with, and the one the chat's run recorded
    async def chat_languages(self) -> tuple[str, str]:
        recorded = await db_s2a(lambda: ChatRun.objects.get().language)()
        return self.provider_class.call_args.kwargs["language"].code, recorded

    # A German participant's task chat is recognized and recorded as German, with its biomarkers skipped
    async def test_a_german_task_chat_runs_in_german(self) -> None:
        with self.assertLogs(CONSUMER_LOGGER, level="INFO") as logged:
            await self.run_chat("de-DE", "speech_elicitation")
        self.assertEqual(await self.chat_languages(), ("de-DE", "de-DE"))
        self.assertTrue(any("Biomarkers are skipped" in line for line in logged.output))

    # An English participant's task chat records English, and its biomarkers run as the profile says
    async def test_an_english_task_chat_keeps_its_biomarkers(self) -> None:
        with self.assertLogs(CONSUMER_LOGGER, level="INFO") as logged:
            await self.run_chat("en-US", "speech_elicitation")
        self.assertEqual(await self.chat_languages(), ("en-US", "en-US"))
        self.assertFalse(any("Biomarkers are skipped" in line for line in logged.output))

    # A profile set to a language the chat type lacks runs in English, and its run says so
    async def test_an_unsupported_language_records_english(self) -> None:
        await self.run_chat("fr-FR", "speech_elicitation")
        self.assertEqual(await self.chat_languages(), ("en-US", "en-US"))

    # An open conversation isn't translated: a German participant's runs in English, with no run
    async def test_an_untranslated_chat_type_runs_in_english(self) -> None:
        await self.run_chat("de-DE", None)
        self.assertEqual(self.provider_class.call_args.kwargs["language"].code, "en-US")
        self.assertFalse(await db_s2a(ChatRun.objects.exists)())
        self.assertEqual(await db_s2a(ChatSession.objects.count)(), 1)
