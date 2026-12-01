"""
The post-chat analysis: the language it is told, and the switch that skips it.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_post_chat_analysis`

The analysis writes in English for every chat. These tests check that a German
or Greek chat has each call's instructions name its language, that an English
chat's calls are left exactly as their prompts build them, which language a
closing session's analysis is given, and that a participant whose analysis is
switched off has their chats close with none. The LLM client is a stand-in
throughout.

"""
from types         import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import asyncio, unittest

from django.contrib.auth import get_user_model
from django.test         import TransactionTestCase

# From this project
from chat_app.models                                               import Account, ChatMessage, ChatRun, ChatSession, Profile, UserSettings
from chat_app.services.db_services                                 import ChatService
from chat_app.services.llm.non_chat                                import post_chat_analysis as analysis
from chat_app.services.llm.non_chat.response_models.chat_risks     import build_risk_assessment_messages
from chat_app.services.llm.non_chat.response_models.chat_sentiment import build_sentiment_messages
from chat_app.services.llm.non_chat.response_models.chat_summary   import build_summary_topics_messages
from chat_app.websocket.harnesses.languages                        import CHAT_LANGUAGES, ChatLanguage

# Each language as the tests name it
ENGLISH, GERMAN, GREEK = (CHAT_LANGUAGES[code] for code in ("en-US", "de-DE", "el-GR"))

# One chat's messages, and the transcript the analysis makes of them
MESSAGES   = [SimpleNamespace(id=1, ts=1, role="assistant", content="Hallo!"), SimpleNamespace(id=2, ts=2, role="user", content="Guten Tag.")]
TRANSCRIPT = "ASSISTANT: Hallo!\nUSER: Guten Tag."


# ================================================================================
# The Language in Each Call
# ================================================================================
class AnalysisLanguageTests(unittest.IsolatedAsyncioTestCase):
    # Run the analysis with a stand-in client, and return the messages each of its three calls sent
    async def analysis_calls(self, language: ChatLanguage) -> list[list[dict[str, str]]]:
        answer = AsyncMock(side_effect=lambda client, **call: call["default"])
        with (
            patch.object(analysis, "USE_LLM", True),
            patch.object(analysis.InstructWrapper, "init_async_client",       new=Mock()),
            patch.object(analysis.InstructWrapper, "call_with_retries_async", new=answer),
        ):
            await analysis.post_chat_analysis(MESSAGES, language)
        return [call.kwargs["messages"] for call in answer.await_args_list]

    # A chat that wasn't in English: each call's instructions end by naming the language it was in
    async def test_a_german_or_greek_chat_names_its_language_in_every_call(self) -> None:
        for language in (GERMAN, GREEK):
            with self.subTest(language.code):
                calls = await self.analysis_calls(language)
                self.assertEqual(len(calls), 3)
                for system, user in calls:
                    self.assertTrue(system["content"].endswith(analysis.ANALYSIS_LANGUAGE_RULES.format(name=language.name)))
                    self.assertIn(f"The conversation is in {language.name}", system["content"])
                    self.assertIn("write every field in English",            system["content"])
                    self.assertTrue(user["content"].endswith(TRANSCRIPT))

    # An English chat's calls are exactly the ones its prompts build
    async def test_an_english_chat_sends_its_calls_unchanged(self) -> None:
        self.assertEqual(await self.analysis_calls(ENGLISH), [
            build_summary_topics_messages (TRANSCRIPT),
            build_sentiment_messages      (TRANSCRIPT),
            build_risk_assessment_messages(TRANSCRIPT),
        ])


# ================================================================================
# The Language a Session Is Analyzed In
# ================================================================================
class SessionLanguageTests(TransactionTestCase):
    # A participant with no chats yet
    def setUp(self) -> None:
        self.user    = get_user_model().objects.create_user(username="analysis_owner")
        self.profile = Profile.objects.create(account=Account.objects.create(user=self.user, role="patient"))

    # One finished task chat whose run recorded a language
    def task_chat(self, recorded: str) -> ChatSession:
        session = ChatSession.objects.create(profile=self.profile, chat_type="speech_elicitation", is_active=False)
        ChatRun.objects.create(session=session, condition="cues", variant="demo", language=recorded)
        return session

    # A task chat is analyzed in the language its run recorded
    def test_a_task_chat_is_analyzed_in_its_runs_language(self) -> None:
        for code in ("de-DE", "el-GR", "en-GB"):
            with self.subTest(code): self.assertIs(ChatService.get_session_language(self.task_chat(code).id), CHAT_LANGUAGES[code])

    # A chat without a run ran in English, and so did an older run that saved the profile's setting
    def test_any_other_chat_is_analyzed_as_english(self) -> None:
        unguided = ChatSession.objects.create(profile=self.profile, chat_type="unguided", is_active=False)
        self.assertIs(ChatService.get_session_language(unguided.id), ENGLISH)
        for older in ("es-MX", ""):
            with self.subTest(older): self.assertIs(ChatService.get_session_language(self.task_chat(older).id), ENGLISH)

    # A closing session's analysis is given its messages and the language its chat ran in
    def test_a_closing_session_is_analyzed_in_its_language(self) -> None:
        session = self.task_chat("de-DE")
        ChatMessage.objects.create(session=session, role="user", content="Guten Tag.")

        # Close it with the analysis and the saving of its results replaced
        analysis_call = AsyncMock(return_value={})
        with (
            patch("chat_app.services.db_services.post_chat_analysis", new=analysis_call),
            patch.object(ChatService, "save_session_fields", new=Mock(return_value=session)),
        ):
            asyncio.run(ChatService.close_session(self.user.id, session.id))

        messages, language = analysis_call.await_args.args
        self.assertEqual([message.content for message in messages], ["Guten Tag."])
        self.assertIs(language, GERMAN)


# ================================================================================
# Switching the Analysis Off
# ================================================================================
class AnalysisSwitchTests(TransactionTestCase):
    # A participant whose analysis is switched off, partway through a chat
    def setUp(self) -> None:
        self.user    = get_user_model().objects.create_user(username="analysis_off")
        self.profile = Profile.objects.create(account=Account.objects.create(user=self.user, role="patient"), run_post_chat_analysis=False)
        UserSettings.objects.create(profile=self.profile, taskType="chattopic", taskSubtype="travel")
        self.session = ChatSession.objects.create(profile=self.profile, chat_type="speech_elicitation", is_active=True)
        ChatMessage.objects.create(session=self.session, role="user", content="Guten Tag.")

    # It closes with no analysis or guessed stand-ins, and still records its task type
    def test_the_chat_closes_without_any_analysis(self) -> None:
        analysis_call = AsyncMock()
        with patch("chat_app.services.db_services.post_chat_analysis", new=analysis_call):
            asyncio.run(ChatService.close_session(self.user.id, self.session.id))
        analysis_call.assert_not_awaited()

        # No summary, topics, emotion, risk, or picture (no local topic or emotion guesses either)
        session = ChatSession.objects.get(id=self.session.id)
        self.assertFalse(session.is_active)
        self.assertEqual((session.summary, session.topics, session.emotion, session.risk_level, session.image), (None, None, "N/A", None, None))
        self.assertEqual((session.taskType, session.taskSubtype), ("chattopic", "travel"))
