"""
Chat-type selection, and when a reply's effects apply.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_chat_types`

Covers the boundary that turns `chat_type`, `condition`, and `variant` into a
harness (and refuses an unrecognized `avatar` or `subtitles` with them), a task
chat's prop level from its connection to its run, the unguided chat's scripted
end-chat and pause replies, and the rule that a reply changes chat state only
once its exchange is saved.

"""
from types         import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import asyncio, unittest

from channels.db      import database_sync_to_async as db_s2a
from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator

from django.contrib.auth import get_user_model
from django.test         import TransactionTestCase

# From this project
from chat_app.models                                    import Account, ChatRun, ChatSession, Profile, UserSettings
from chat_app.services.db_services                      import ChatService
from chat_app.websocket.harnesses.base                  import ChatHarness, MoodPublisher, ResponseOutcome, ResponseTrigger, TurnAttempt
from chat_app.websocket.harnesses.languages             import CHAT_LANGUAGES
from chat_app.websocket.harnesses.negotiation.behaviors import NEGOTIATION_LAPTOP_REST_RAISE
from chat_app.websocket.harnesses.registry              import CHAT_TYPES, ChatTypeRejected, build_harness
from chat_app.websocket.harnesses.unguided.harness      import UnguidedHarness
from chat_app.websocket.harnesses.unguided.intents      import MSG_END_CANCEL, MSG_END_CONFIRM, MSG_END_GOODBYE, MSG_PAUSE
from chat_app.websocket.routing                         import websocket_urlpatterns
from chat_app.websocket.services.chatHelpers            import ChatHandler
from chat_app.websocket.services.chat_state             import StagedUtteranceBuffer

# Long enough for a refused connection to report its close code
CONNECT_TIMEOUT_SEC = 5

# The language the chats here run in, as a row and as the profile's tag that picks it
ENGLISH     = CHAT_LANGUAGES["en-US"]
ENGLISH_TAG = ENGLISH.code

# Where the negotiation harness looks up which prop an avatar drawn with both works at (patched there)
NEGOTIATION_PROP = "chat_app.websocket.harnesses.negotiation.harness.NEGOTIATION_PROP"


# One reply attempt for a single staged user turn
def make_attempt(text: str, publish_mood: MoodPublisher, trigger: ResponseTrigger = "automatic") -> TurnAttempt:
    return TurnAttempt(context=[("user", text, 0.0)], user_text=text, trigger=trigger, publish_mood=publish_mood, publish_plan=AsyncMock())


# ================================================================================
# Chat Type Selection
# ================================================================================
# A chat type with conditions and variants, registered only inside the test that needs it
class FixtureHarness(ChatHarness):
    NAME       = "fixture"
    CONDITIONS = ("cues", "baseline")
    VARIANTS   = ("map_1", "map_2")

    # Never asked for a reply here
    async def generate(self, attempt: TurnAttempt) -> ResponseOutcome:
        return ResponseOutcome(message="")


class ChatTypeSelectionTests(unittest.TestCase):
    """
    Check the boundary that turns a client's `chat_type`, `condition`, and `variant`
    into one harness, with the documented defaults.
    """
    # A client that sends no chat type gets the unguided chat, with no condition or variant
    def test_no_chat_type_selects_the_unguided_chat(self) -> None:
        harness = build_harness(SimpleNamespace(), None, None, None, ENGLISH_TAG)
        self.assertIsInstance(harness, UnguidedHarness)
        self.assertEqual((harness.condition, harness.variant), ("", ""))

    # Every registered name builds its own harness
    def test_each_chat_type_name_builds_its_harness(self) -> None:
        for name, harness_class in CHAT_TYPES.items():
            self.assertIsInstance(build_harness(SimpleNamespace(), name, None, None, ENGLISH_TAG), harness_class)

    # `FEATURES` names exactly the shared features a chat type builds (a protocol's steps rely on it)
    def test_each_chat_type_names_the_features_it_builds(self) -> None:
        for name, harness_class in CHAT_TYPES.items():
            harness = build_harness(SimpleNamespace(), name, None, None, ENGLISH_TAG)
            self.assertEqual(tuple(harness.features), harness_class.FEATURES, name)

    # A study step's switches replace the ones a chat type's condition sets, whichever way they differ
    def test_given_switches_replace_the_conditions_own(self) -> None:
        for name, harness_class in CHAT_TYPES.items():
            if not harness_class.FEATURES: continue
            every_other = {feature: (place % 2 == 0) for place, feature in enumerate(harness_class.FEATURES)}
            for condition, switches in (("no_cues", dict.fromkeys(harness_class.FEATURES, True)), ("cues", dict.fromkeys(harness_class.FEATURES, False)), ("cues", every_other)):
                harness = build_harness(SimpleNamespace(), name, condition, None, ENGLISH_TAG, switches)
                self.assertEqual({feature: switch.on for feature, switch in harness.features.items()}, switches, (name, condition))

    # `PROP_LEVELS` names the levels a chat type's prop takes, and its chats start at the one their condition names:
    # in use with cues and only shown without them where the avatar has a prop, `none` where it has none, and no
    # setting at all for a chat type without one (a protocol's steps rely on it)
    def test_each_chat_type_starts_its_prop_at_its_conditions_level(self) -> None:
        with_prop = ("map_task", "cooperative_planning", "negotiation")
        for name, harness_class in CHAT_TYPES.items():
            levels = ("none", "shown", "used") if (name in with_prop) else ("none",) if (name == "speech_elicitation") else ()
            self.assertEqual(harness_class.PROP_LEVELS, levels, name)
            for condition in harness_class.CONDITIONS or (None,):
                harness = build_harness(SimpleNamespace(), name, condition, None, ENGLISH_TAG)
                start   = {"cues": "used", "no_cues": "shown"}[condition] if (name in with_prop) else ("none" if levels else "")
                self.assertEqual(harness.prop_level, start, (name, condition))

    # A study step's prop level replaces the one a chat type's condition names, whichever way they differ, and a
    # step of a chat type without the setting (its level is "") leaves the harness as it is
    def test_a_given_prop_level_replaces_the_conditions_own(self) -> None:
        for name in ("map_task", "cooperative_planning", "negotiation"):
            for condition in ("cues", "no_cues"):
                for level in ("none", "shown", "used"):
                    harness = build_harness(SimpleNamespace(), name, condition, None, ENGLISH_TAG, None, level)
                    self.assertEqual(harness.prop_level, level, (name, condition, level))
        self.assertEqual(build_harness(SimpleNamespace(), "speech_elicitation", "cues", None, ENGLISH_TAG, None, "none").prop_level, "none")
        self.assertEqual(build_harness(SimpleNamespace(), "unguided", None, None, ENGLISH_TAG, {}, "").prop_level, "")

    # A chat type this backend doesn't have is refused
    def test_unknown_chat_type_is_refused(self) -> None:
        with self.assertRaises(ChatTypeRejected): build_harness(SimpleNamespace(), "nope", None, None, ENGLISH_TAG)

    # A condition or variant is refused for a chat type that takes none
    def test_options_are_refused_for_a_chat_type_without_them(self) -> None:
        with self.assertRaises(ChatTypeRejected): build_harness(SimpleNamespace(), "unguided", "cues", None, ENGLISH_TAG)
        with self.assertRaises(ChatTypeRejected): build_harness(SimpleNamespace(), "unguided", None, "map_1", ENGLISH_TAG)

    # An option left out takes the chat type's first one; a name not on its list is refused
    def test_options_default_to_the_first_and_must_be_on_the_list(self) -> None:
        with patch.dict(CHAT_TYPES, {FixtureHarness.NAME: FixtureHarness}):
            default  = build_harness(SimpleNamespace(), "fixture", None,       None,    ENGLISH_TAG)
            explicit = build_harness(SimpleNamespace(), "fixture", "baseline", "map_2", ENGLISH_TAG)
            with self.assertRaises(ChatTypeRejected): build_harness(SimpleNamespace(), "fixture", "louder", None, ENGLISH_TAG)

        self.assertEqual((default .condition, default .variant), ("cues",     "map_1"))
        self.assertEqual((explicit.condition, explicit.variant), ("baseline", "map_2"))


# --------------------------------------------------------------------------------
# Connection Refusal
# --------------------------------------------------------------------------------
# An unknown chat type or setup closes the socket before it is accepted or a session exists
class ChatTypeRefusalTests(TransactionTestCase):
    # A participant whose connection reaches the chat-type check (the profile's language is read first)
    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(username="chat_type_refused")
        Profile.objects.create(account=Account.objects.create(user=self.user, role="patient"))

    # Connect with these choices (filled in as the middleware would); return (accepted, close code)
    async def _connect(self, chat_type: str | None, avatar: str, subtitles: str) -> tuple[bool, object]:
        communicator = WebsocketCommunicator(URLRouter(websocket_urlpatterns), "/ws/chat/")
        communicator.scope.update({"user": self.user, "source": "webapp", "chat_type": chat_type, "condition": None, "variant": None, "avatar": avatar, "subtitles": subtitles, "study_step": None})
        accepted, close_code = await communicator.connect(timeout=CONNECT_TIMEOUT_SEC)
        await communicator.disconnect(timeout=CONNECT_TIMEOUT_SEC)
        return accepted, close_code

    # The documented close code comes back, and no session row is created
    async def test_unknown_chat_type_closes_with_4005(self) -> None:
        self.assertEqual(await self._connect("nope", "", ""), (False, 4005))
        self.assertFalse(await db_s2a(ChatSession.objects.exists)())

    # An avatar or subtitles setting off the protocol's lists is refused the same way
    async def test_unknown_setup_closes_with_4005(self) -> None:
        self.assertEqual(await self._connect(None, "nope",   "on"   ), (False, 4005))
        self.assertEqual(await self._connect(None, "smiley", "maybe"), (False, 4005))
        self.assertFalse(await db_s2a(ChatSession.objects.exists)())


# --------------------------------------------------------------------------------
# A Task Chat's Prop
# --------------------------------------------------------------------------------
# A participant's planning chat on a real socket, with its recognizer, recording, sounds, and opening turn replaced
class PropLevelConnectionTests(TransactionTestCase):
    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(username="prop_level_participant")
        UserSettings.objects.create(profile=Profile.objects.create(account=Account.objects.create(user=self.user, role="patient")))

        recorder_class = Mock()
        recorder_class.return_value.finalize.return_value = None
        for replacement in (
            patch("chat_app.websocket.consumers.consumers.SpeechToTextProvider", new=Mock()),
            patch("chat_app.websocket.consumers.consumers.SessionAudioRecorder", new=recorder_class),
            patch("chat_app.websocket.harnesses.features.backchannels.cue.synthesize_sounds", new=AsyncMock(return_value={})),
            patch.object(ChatService, "close_session",        new=AsyncMock(return_value=None)),
            patch.object(ChatHandler, "request_harness_turn", new=Mock(return_value=None)),
        ):
            replacement.start()
            self.addCleanup(replacement.stop)

    # Send one command, and return every frame up to its ack, then the ack's body
    async def frames_to_ack(self, socket: WebsocketCommunicator, name: str, data: object, command_id: str) -> tuple[list[dict[str, object]], dict[str, object]]:
        await socket.send_json_to({"type": "command", "data": {"id": command_id, "name": name, "data": data}})
        frames = []
        while True:
            frame = await socket.receive_json_from(timeout=CONNECT_TIMEOUT_SEC)
            if (frame["type"] == "command_ack") and (frame["data"]["id"] == command_id): return frames, frame["data"]
            frames.append(frame)

    # A chat without cues starts with its card shown: the avatar picks it up, and the run records that level. A
    # command then sets another for the rest of the chat, which puts the card away at once, and a level the chat
    # type doesn't take is refused
    async def test_a_chats_prop_starts_at_its_conditions_level_and_a_command_sets_another(self) -> None:
        socket = WebsocketCommunicator(URLRouter(websocket_urlpatterns), "/ws/chat/")
        socket.scope.update({"user": self.user, "source": "webapp", "chat_type": "cooperative_planning", "condition": "no_cues", "variant": None, "avatar": "robot", "subtitles": "off", "study_step": None})
        self.assertTrue((await socket.connect(timeout=CONNECT_TIMEOUT_SEC))[0])

        # 1) Its start: the card is picked up, and the control state names the level
        opening, ack = await self.frames_to_ack(socket, "get_control_state", None, "start")
        start_plan,  = [frame["data"] for frame in opening if frame["type"] == "avatar_plan"]
        self.assertEqual((start_plan["steps"], ack["state"]["prop"]), ([{"prop": {"hold": "card"}, "state": "idle"}], "shown"))

        # 2) No prop: the card is put away at once, with a plan of its own
        before, set_ack = await self.frames_to_ack(socket, "set_prop", {"level": "none"}, "none")
        after,  _       = await self.frames_to_ack(socket, "get_control_state", None, "after")
        self.assertEqual((set_ack["ok"], set_ack["state"]["prop"]), (True, "none"))
        self.assertEqual([frame["data"] for frame in (*before, *after) if frame["type"] == "avatar_plan"], [{"id": "t0-prop-none", "turn": 0, "steps": [{"prop": {"hold": None}}]}])

        # 3) A level the chat type doesn't take changes nothing
        _, refused = await self.frames_to_ack(socket, "set_prop", {"level": "raised"}, "raised")
        self.assertEqual((refused["ok"], refused["state"]["prop"]), (False, "none"))
        await socket.disconnect(timeout=CONNECT_TIMEOUT_SEC)

        # 4) The run keeps the level the chat started at
        self.assertEqual(await db_s2a(lambda: ChatRun.objects.get().prop)(), "shown")

    # The avatar a client says it shows reaches the chat's harness: a negotiation chat's Robot works at
    # the prop the chat type's setting names (its laptop, out from the start with its lid half shut, or
    # its hologram screens, with nothing to pick up), and its Smiley holds the card
    async def test_a_negotiation_chats_avatar_decides_its_prop(self) -> None:
        starts = {}
        for prop, avatar in (("laptop", "robot"), ("hologram", "robot"), ("laptop", "smiley")):
            with patch(NEGOTIATION_PROP, prop):
                socket = WebsocketCommunicator(URLRouter(websocket_urlpatterns), "/ws/chat/")
                socket.scope.update({"user": self.user, "source": "webapp", "chat_type": "negotiation", "condition": "cues", "variant": None, "avatar": avatar, "subtitles": "off", "study_step": None})
                self.assertTrue((await socket.connect(timeout=CONNECT_TIMEOUT_SEC))[0])
                opening, ack = await self.frames_to_ack(socket, "get_control_state", None, "start")
                start_plan,  = [frame["data"] for frame in opening if frame["type"] == "avatar_plan"]
                starts[(prop, avatar)] = (start_plan["steps"], ack["state"]["prop"])
                await socket.disconnect(timeout=CONNECT_TIMEOUT_SEC)
        self.assertEqual(starts, {
            ("laptop",   "robot")  : ([{"prop": {"hold": "laptop", "raise": NEGOTIATION_LAPTOP_REST_RAISE}, "state": "idle"}], "used"),
            ("hologram", "robot")  : ([{"state": "idle"}],                                                                     "used"),
            ("laptop",   "smiley") : ([{"prop": {"hold": "card"}, "state": "idle"}],                                           "used"),
        })


# ================================================================================
# Unguided Scripted Replies
# ================================================================================
class UnguidedIntentTests(unittest.IsolatedAsyncioTestCase):
    """
    The unguided chat's end-chat and pause replies propose their effects, and the
    harness changes its own state only when `committed` is called.
    """
    # A fresh harness in its starting state
    def setUp(self) -> None:
        self.harness = UnguidedHarness(SimpleNamespace(), condition="", variant="", language=ENGLISH)

    # An end request asks for confirmation, but enters that state only once its reply is saved
    async def test_end_request_asks_to_confirm_and_waits_for_the_save(self) -> None:
        outcome = await self.harness.generate(make_attempt("I think we should end the chat now", AsyncMock()))

        self.assertEqual(outcome.message, MSG_END_CONFIRM)
        self.assertEqual(self.harness.state, "normal")
        self.harness.on_reply_saved(outcome)
        self.assertEqual(self.harness.state, "awaiting_end_confirmation")

    # After the confirmation question, "yes" says goodbye and closes, and "no" resumes
    async def test_confirmation_closes_and_denial_resumes(self) -> None:
        self.harness.state = "awaiting_end_confirmation"
        goodbye = await self.harness.generate(make_attempt("yes",            AsyncMock()))
        resume  = await self.harness.generate(make_attempt("no, keep going", AsyncMock()))

        self.assertEqual((goodbye.message, goodbye.close_after), (MSG_END_GOODBYE, True    ))
        self.assertEqual((resume .message, resume .state      ), (MSG_END_CANCEL,  "normal"))

    # A pause request asks for listening to stop in its outcome
    async def test_pause_request_asks_to_stop_listening(self) -> None:
        outcome = await self.harness.generate(make_attempt("can we take a break", AsyncMock()))
        self.assertEqual((outcome.message, outcome.pause_listening), (MSG_PAUSE, True))

    # Anything else gets the LLM's reply with its mood sent first, which drops a pending end request
    async def test_other_speech_gets_the_llm_reply_and_its_mood(self) -> None:
        self.harness.state = "awaiting_end_confirmation"
        publish_mood = AsyncMock()
        llm_reply    = SimpleNamespace(message="It is sunny today.", response_mood="Happy")

        with patch("chat_app.websocket.harnesses.unguided.harness.get_LLM_response", new=AsyncMock(return_value=llm_reply)):
            outcome = await self.harness.generate(make_attempt("what is the weather like", publish_mood))

        publish_mood.assert_awaited_once_with("Happy")
        self.assertEqual((outcome.message, outcome.state), ("It is sunny today.", "normal"))
        self.assertEqual(self.harness.state, "awaiting_end_confirmation")


# ================================================================================
# Effects Wait for the Saved Exchange
# ================================================================================
class ReplyEffectTests(unittest.IsolatedAsyncioTestCase):
    """
    Run `ChatHandler._execute_response` with the real unguided harness, the database
    writes and background work replaced, to check when a reply's effects apply.
    """
    # Replace the exchange commit, stream control, and background biomarker work
    def setUp(self) -> None:
        saved        = (SimpleNamespace(id=1), SimpleNamespace(id=2))
        commit_patch = patch("chat_app.websocket.services.chatHelpers.commit_chat_exchange", new=AsyncMock(return_value=saved))
        stream_patch = patch("chat_app.websocket.services.chatHelpers.set_streaming_active", new=AsyncMock())
        work_patch   = patch("chat_app.websocket.services.chatHelpers.fire_and_log",         new=Mock(side_effect=lambda work, name: work.close()))

        self.commit = commit_patch.start(); self.addCleanup(commit_patch.stop)
        self.stream = stream_patch.start(); self.addCleanup(stream_patch.stop)
        work_patch.start();                 self.addCleanup(work_patch.stop)

    # A text-only connection with one staged user turn, served by the unguided harness
    def make_consumer(self, text: str) -> SimpleNamespace:
        consumer = SimpleNamespace(
            context_buffer         = [],
            use_backend_TTS        = False,
            run_biomarkers         = True,
            last_response          = None,
            debug_mode             = False,
            voice_detector         = Mock(heard_turn=Mock(return_value=None)),
            send                   = AsyncMock(),
            _broadcast_monitor     = AsyncMock(),
            _reply_timings         = {},
            _cut_off_pending       = None,
            _cut_off               = None,
            _staged_utterances     = StagedUtteranceBuffer(),
            _stt_progress_revision = 0,
            _response_lock         = asyncio.Lock(),
        )
        consumer.harness = UnguidedHarness(consumer, condition="", variant="", language=ENGLISH)
        consumer._staged_utterances.append(text=text, words=None, timestamp=0.0)
        return consumer

    # A saved end request enters its pending state and consumes the staged turn
    async def test_saved_end_request_enters_its_pending_state(self) -> None:
        consumer = self.make_consumer("I'd like to end the chat")

        self.assertEqual(await ChatHandler._execute_response(consumer), MSG_END_CONFIRM)
        self.commit.assert_awaited_once()
        self.assertEqual(consumer.harness.state, "awaiting_end_confirmation")
        self.assertEqual(len(consumer._staged_utterances), 0)

    # A saved pause request stops listening after its reply goes out
    async def test_saved_pause_request_stops_listening(self) -> None:
        consumer = self.make_consumer("can we take a break")

        await ChatHandler._execute_response(consumer)
        consumer.send.assert_awaited_once()
        self.stream.assert_awaited_once_with(consumer, active=False)

    # A reply cancelled by newer speech changes no state and keeps its staged turn for the retry
    async def test_cancelled_reply_changes_nothing(self) -> None:
        consumer = self.make_consumer("what is the weather like")
        consumer.harness.state = "awaiting_end_confirmation"
        started = asyncio.Event()

        # Stand in for an LLM call that is still running when newer speech arrives
        async def slow_llm(context: list) -> None:
            started.set()
            await asyncio.Event().wait()

        with patch("chat_app.websocket.harnesses.unguided.harness.get_LLM_response", new=slow_llm):
            attempt = asyncio.create_task(ChatHandler._execute_response(consumer))
            await started.wait()
            attempt.cancel()
            await asyncio.gather(attempt, return_exceptions=True)

        self.commit.assert_not_awaited()
        self.assertEqual(consumer.harness.state, "awaiting_end_confirmation")
        self.assertEqual(len(consumer._staged_utterances), 1)


# ================================================================================
# Mood Timing
# ================================================================================
class MoodGateTests(unittest.IsolatedAsyncioTestCase):
    """
    Newer speech cancels an automatic reply but never a `reply_now` one, so only an
    automatic reply's mood is dropped once the STT revision has moved.
    """
    # Newer speech has arrived since the attempt started at revision 4
    def setUp(self) -> None:
        self.consumer = SimpleNamespace(_stt_progress_revision=5)

    # The mood of an automatic reply that newer speech cancelled never goes out
    async def test_automatic_mood_is_dropped_after_newer_speech(self) -> None:
        with patch("chat_app.websocket.services.chatHelpers.send_mood", new=AsyncMock()) as send_mood:
            await ChatHandler._publish_response_mood(self.consumer, "Happy", "automatic", 4)
        send_mood.assert_not_awaited()

    # A `reply_now` reply still plays after newer speech, so its mood goes out too
    async def test_reply_now_mood_survives_newer_speech(self) -> None:
        with patch("chat_app.websocket.services.chatHelpers.send_mood", new=AsyncMock()) as send_mood:
            await ChatHandler._publish_response_mood(self.consumer, "Happy", "reply_now", 4)
        send_mood.assert_awaited_once_with(self.consumer, "Happy")


if __name__ == "__main__":
    unittest.main()
