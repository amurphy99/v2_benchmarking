"""
Speech elicitation replies, prompts, threads, cues, and the harness.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_speech_elicitation`

The LLM clients are replaced with stand-ins that return fixed structured
responses, so these tests check what code decides: that every reply hands the
turn back with a question, how deep a thread goes before the reply may move on,
which threads the task history and the participant's end view list, what the
prompt tells the model when the chat is flagging, which frames go to the client,
and when the avatar speaks up. The reply gate and the signs of listening
themselves are tested in `test_harness_features.py`.

"""
from datetime      import datetime, timezone
from types         import SimpleNamespace
from typing        import get_args
from unittest.mock import AsyncMock, Mock, patch

import asyncio, unittest

from pydantic import ValidationError

# From this project
from chat_app.websocket.harnesses.avatar                              import synthesize_sounds
from chat_app.websocket.harnesses.base                                import CutOffReply, FinalUtterance, InterimSpeech, TurnAttempt
from chat_app.websocket.harnesses.cues                                import BackToListening, TurnState
from chat_app.websocket.harnesses.features.backchannels.config        import BACKCHANNEL_MIN_WORDS, BACKCHANNEL_PAUSE_SEC
from chat_app.websocket.harnesses.features.overlap.cue                import Overlap
from chat_app.websocket.harnesses.features.reply_gate.response_models import CheckResult, Reply, check_model
from chat_app.websocket.harnesses.features.state_lights.config        import STATE_LIGHT_OWN_COLOR, STATE_LIGHTS
from chat_app.websocket.harnesses.languages                           import CHAT_LANGUAGES, asks_question
from chat_app.websocket.harnesses.reactions                           import REACTIONS
from chat_app.websocket.harnesses.registry                            import build_harness
from chat_app.websocket.harnesses.speech_elicitation.behaviors        import ELICITATION_SIGNS, ELICITATION_SOUNDS, ELICITATION_THINKING_LOOK
from chat_app.websocket.harnesses.speech_elicitation.config           import ELICITATION_DRY_AFTER_SHORT, ELICITATION_MAX_QUIET_PROMPTS, ELICITATION_MIN_FOLLOW_UPS, ELICITATION_QUIET_AFTER_SEC
from chat_app.websocket.harnesses.speech_elicitation.cues             import ElicitationBackchannels, QuietPrompt
from chat_app.websocket.harnesses.speech_elicitation.elicitation_api  import ElicitationAPIError
from chat_app.websocket.harnesses.speech_elicitation.harness          import MSG_SAY_MORE, ElicitationState, Thread
from chat_app.websocket.harnesses.speech_elicitation.prompts          import ELICITATION_NO_ANGLES_YET, REPLY_TASK, build_messages, directive_for, offer_angles
from chat_app.websocket.harnesses.speech_elicitation.response_models  import Behavior, ElicitationTurn
from chat_app.websocket.harnesses.speech_elicitation.topics           import ELICITATION_TOPICS

# The topic every test talks about (the default variant)
TOPIC = ELICITATION_TOPICS["en"]["pet_person"]

# The language the chats here run in, unless a test says otherwise
ENGLISH = CHAT_LANGUAGES["en-US"]

# Where the harness, the reply gate, and the signs of listening look up what these tests replace
HARNESS      = "chat_app.websocket.harnesses.speech_elicitation.harness"
GATE         = "chat_app.websocket.harnesses.features.reply_gate.gate"
BACKCHANNELS = "chat_app.websocket.harnesses.features.backchannels.cue"

# The setup's sounds as the stand-in synthesis returns them
SOUNDS = {name: {"audio": "AAA=", "sample_rate": 24_000} for name in ELICITATION_SOUNDS["en"]}


# --------------------------------------------------------------------------------
# Test Doubles
# --------------------------------------------------------------------------------
# A reply call's response
def turn(message: str, move: str = "follow_up", behavior: str = "none") -> ElicitationTurn:
    return ElicitationTurn(basis="b", move=move, behavior=behavior, message=message)

# The conversation once the opening question is out, with the replies its thread has had so far
def opened(*replies: str, **fields: object) -> ElicitationState:
    return ElicitationState(threads=(Thread(question=TOPIC.opening, replies=replies),), **fields)

# One reply attempt after the avatar's opening question ("" for a turn of the avatar's own)
def make_attempt(text: str) -> TurnAttempt:
    context = [("assistant", TOPIC.opening, 0.0), ("user", text, 0.0)] if text else [("assistant", TOPIC.opening, 0.0)]
    return TurnAttempt(context=context, user_text=text, trigger="automatic" if text else "harness", publish_mood=AsyncMock(), publish_plan=AsyncMock())

# A connection with the parts the harness and its cues use
def make_consumer() -> SimpleNamespace:
    return SimpleNamespace(send_json=AsyncMock(), request_harness_turn=Mock(return_value=Mock()), streaming_active=True, use_backend_TTS=False)

# One interim result: the utterance so far
def interim(text: str) -> InterimSpeech:
    return InterimSpeech(text=text, new_speech=True, stability=0.9, ended_at=datetime.now(timezone.utc))

# A reply check that always finds the user done, so the reply goes out as usual
def done_check() -> SimpleNamespace:
    return SimpleNamespace(check=AsyncMock(return_value=CheckResult(basis="done", verdict=Reply(next_step="reply"))))

# Replace a name for the rest of one test
def replace_for_test(test: unittest.TestCase, target: str, value: object) -> None:
    started = patch(target, value)
    started.start()
    test.addCleanup(started.stop)


# ================================================================================
# Replies and Prompts
# ================================================================================
class ReplyTests(unittest.TestCase):
    # Every reply hands the turn back with a question; only a wind-down may ask nothing
    def test_a_reply_must_end_with_a_question_unless_it_winds_down(self) -> None:
        with self.assertRaisesRegex(ValidationError, "must end with a question"): turn("Dogs are great.")
        self.assertEqual(turn("Dogs are great. What was yours called?").move, "follow_up")
        self.assertEqual(turn("Thanks for the chat! End it whenever you're ready.", move="wind_down").move, "wind_down")

    # Every topic's opening line is itself a question, in every language
    def test_every_topic_opens_with_a_question(self) -> None:
        for content, topics in ELICITATION_TOPICS.items():
            for variant, topic in topics.items():
                with self.subTest(content=content, variant=variant): self.assertTrue(asks_question(topic.opening))

    # Every language has every topic, with an opening of its own and the shared angles
    def test_every_language_has_every_topic(self) -> None:
        english = ELICITATION_TOPICS["en"]
        for content in ("de", "el"):
            with self.subTest(content):
                self.assertEqual(list(ELICITATION_TOPICS[content]), list(english))
                for variant, topic in ELICITATION_TOPICS[content].items():
                    self.assertNotEqual(topic.opening, english[variant].opening)
                    self.assertEqual(topic.angles, english[variant].angles)

    # Code tells the reply when the chat is flagging: a silence, a short answer, or short answers in a row
    def test_the_directive_follows_how_much_the_user_said(self) -> None:
        self.assertEqual(directive_for("", 0), "quiet")
        self.assertEqual(directive_for("Dogs, I guess.", 0), "short_answer")
        self.assertEqual(directive_for("Dogs, I guess.", ELICITATION_DRY_AFTER_SHORT - 1), "thread_dry")
        self.assertIsNone(directive_for("Definitely dogs, we always had one growing up.", ELICITATION_DRY_AFTER_SHORT))

    # A thread is offered fresh angles once it has had its follow-ups, or when the chat is flagging (one short answer isn't)
    def test_fresh_angles_wait_until_a_thread_is_explored_or_runs_dry(self) -> None:
        self.assertFalse(offer_angles(ELICITATION_MIN_FOLLOW_UPS - 1, None))
        self.assertFalse(offer_angles(0, "short_answer"))
        self.assertTrue(offer_angles(ELICITATION_MIN_FOLLOW_UPS, None))
        self.assertTrue(offer_angles(0, "thread_dry"))
        self.assertTrue(offer_angles(0, "quiet"))

    # Each behavior is a shared reaction, in the prompt with its look and when it fits (none first)
    def test_every_behavior_is_a_shared_reaction_in_the_prompt(self) -> None:
        menu = get_args(Behavior)
        self.assertEqual(menu[0], "none")
        self.assertLessEqual(set(menu), set(REACTIONS))
        for name in menu: self.assertIn(f"  - {name}: {REACTIONS[name].look}, {REACTIONS[name].when}.", REPLY_TASK)

    # The prompt carries the opening question, the angles only when offered, and the directive only when there is one
    def test_the_prompt_carries_the_topic_the_angles_and_the_directive(self) -> None:
        plain = build_messages(TOPIC, [], None, False)[0]["content"]
        self.assertIn(TOPIC.opening, plain)
        self.assertIn(ELICITATION_NO_ANGLES_YET, plain)
        for angle in TOPIC.angles: self.assertNotIn(f"- {angle}", plain)
        self.assertNotIn("RIGHT NOW", plain)

        offered = build_messages(TOPIC, [], "quiet", True)[0]["content"]
        for angle in TOPIC.angles: self.assertIn(f"- {angle}", offered)
        self.assertNotIn(ELICITATION_NO_ANGLES_YET, offered)
        self.assertIn("RIGHT NOW: The user has gone quiet.", offered)


# ================================================================================
# Harness
# ================================================================================
class HarnessTests(unittest.IsolatedAsyncioTestCase):
    # A harness with the cues on (or off), and the stand-in clients its calls reach (the check finds the user done, unless given another)
    def make(self, condition: str = "cues", reply: object = None, check: SimpleNamespace | None = None) -> tuple[object, SimpleNamespace, SimpleNamespace]:
        consumer = make_consumer()
        api      = SimpleNamespace(reply=AsyncMock(side_effect=reply if isinstance(reply, Exception) else None, return_value=reply))
        replace_for_test(self, f"{HARNESS}.get_elicitation_api",    Mock(return_value=api))
        replace_for_test(self, f"{GATE}.get_reply_check_api",       Mock(return_value=check or done_check()))
        replace_for_test(self, f"{BACKCHANNELS}.synthesize_sounds", AsyncMock(return_value=SOUNDS))
        harness = build_harness(consumer, "speech_elicitation", condition, None, "en-US")
        self.addCleanup(harness.stop)
        return harness, consumer, api

    # The setup carries the listening sounds either way (the signs can be switched on later), and each state's light
    # only with cues. Either way the avatar starts idle and asks for its own opening turn
    async def test_start_sets_the_avatar_up_and_opens_the_chat(self) -> None:
        for condition in ("cues", "no_cues"):
            with self.subTest(condition):
                harness, consumer, _ = self.make(condition)
                await harness.start()
                setup, start = (call.args[0] for call in consumer.send_json.await_args_list)
                self.assertEqual((setup["type"], start["type"], start["data"]["steps"]), ("avatar_setup", "avatar_plan", [{"state": "idle"}]))
                self.assertEqual((setup["data"]["sounds"], setup["data"]["lights"]), (SOUNDS, {"own": STATE_LIGHT_OWN_COLOR, **STATE_LIGHTS} if (condition == "cues") else {}))
                self.assertEqual(setup["data"]["auto"].get("state_eyes", True), condition == "cues")
                self.assertEqual({name: feature.on for name, feature in harness.features.items()}, dict.fromkeys(("backchannels", "turn_end", "misheard", "overlap", "state_lights"), condition == "cues"))
                consumer.request_harness_turn.assert_called_once()

    # Switching the state lights partway through a chat sends the setup again, with the table or without it
    async def test_switching_the_state_lights_sends_the_setup_again(self) -> None:
        harness, consumer, _ = self.make("no_cues")
        await harness.start()
        harness.features["state_lights"].on = True
        await asyncio.sleep(0.01)
        resent = consumer.send_json.await_args.args[0]
        self.assertEqual((resent["type"], resent["data"]["lights"], resent["data"]["sounds"]), ("avatar_setup", {"own": STATE_LIGHT_OWN_COLOR, **STATE_LIGHTS}, SOUNDS))

    # Every sound a sign of listening plays at a pause is one the setup carries
    def test_every_listening_sound_is_in_the_setup(self) -> None:
        played = {step["sound"]["name"] for step in ELICITATION_SIGNS if "sound" in step}
        self.assertTrue(played)
        self.assertLessEqual(played, set(ELICITATION_SOUNDS["en"]))

    # The avatar's first turn asks the topic's question, with no LLM call, and starts the first thread
    async def test_the_opening_turn_asks_the_topics_question(self) -> None:
        harness, _, api = self.make()
        outcome = await harness.generate(TurnAttempt(context=[], user_text="", trigger="harness", publish_mood=AsyncMock(), publish_plan=AsyncMock()))
        self.assertEqual((outcome.message, outcome.state), (TOPIC.opening, opened()))
        api.reply.assert_not_awaited()

    # Each reply carries the plan for the behavior it picked whole only with cues: without them, only the states
    # go out (thinking as the attempt starts and with its thinking plan, then idle as the reply's audio starts)
    async def test_a_reply_carries_its_behavior_plan_whole_only_with_cues(self) -> None:
        for condition, look in (("cues", {"gaze": ELICITATION_THINKING_LOOK}), ("no_cues", {})):
            with self.subTest(condition):
                harness, _, _ = self.make(condition, reply=turn("Ha! What did the cat do next?", behavior="laugh"))
                attempt = make_attempt("My cat once stole a whole roast chicken off the table.")
                harness.on_reply_started(attempt)
                outcome = await harness.generate(attempt)
                await asyncio.sleep(0)   # The shared cue's `thinking` goes out in the background
                self.assertEqual((outcome.message, outcome.behavior, outcome.avatar_plan["id"]), ("Ha! What did the cat do next?", "laugh", "t1-reply"))
                self.assertCountEqual([call.args[0]["steps"] for call in attempt.publish_plan.await_args_list], [[{"state": "thinking"}], [{"state": "thinking", **look}]])

                opening = outcome.avatar_plan["steps"][0]
                self.assertEqual((opening["start_on"], opening["state"]), ("reply_audio", "idle"))
                if condition == "cues": self.assertEqual(opening["move"]["name"], "Bounce")
                else:                   self.assertEqual(outcome.avatar_plan["steps"], [{"start_on": "reply_audio", "state": "idle"}])

    # A short answer and a silence each reach the reply call as a directive
    async def test_a_flagging_chat_reaches_the_reply_as_a_directive(self) -> None:
        harness, _, api = self.make(reply=turn("Fair enough! What about plants?", move="new_angle"))
        for text, directive in (("Dogs.", "short_answer"), ("", "quiet"), ("Oh, dogs, without any doubt at all.", None)):
            with self.subTest(text):
                await harness.generate(make_attempt(text))
                self.assertEqual(api.reply.await_args.args[2], directive)

    # Each reply on a thread joins it, short answers add up until a longer one, and a new angle starts the next thread
    async def test_the_state_follows_the_thread(self) -> None:
        harness, _, api = self.make()
        harness.state          = opened()
        api.reply.return_value = turn("Ha! Which dog?")
        outcome = await harness.generate(make_attempt("Dogs."))
        self.assertEqual(outcome.state, opened("follow_up", short_answers=1))

        harness.state          = outcome.state
        api.reply.return_value = turn("Beagles are so loud! What did the mailman make of it?", move="share")
        outcome = await harness.generate(make_attempt("Our old beagle, Rusty, who used to howl at the mailman."))
        self.assertEqual((outcome.state, outcome.state.follow_ups), (opened("follow_up", "share", short_answers=0), 2))

        harness.state          = outcome.state
        api.reply.return_value = turn("Fair enough! What about plants?", move="new_angle")
        outcome = await harness.generate(make_attempt("Dogs."))
        self.assertEqual(outcome.state.threads, (Thread(TOPIC.opening, ("follow_up", "share")), Thread("Fair enough! What about plants?")))
        self.assertEqual((outcome.state.follow_ups, outcome.state.short_answers), (0, 0))

    # The reply is offered the fresh angles only once its thread has had its follow-ups, or has run dry
    async def test_a_new_thread_is_kept_from_the_fresh_angles(self) -> None:
        harness, _, api = self.make(reply=turn("Ha! Which dog?"))
        cases = (
            (opened(),                                              "Our old beagle used to howl at the mailman.", False),
            (opened(*("follow_up",) * ELICITATION_MIN_FOLLOW_UPS),  "Our old beagle used to howl at the mailman.", True ),
            (opened(short_answers=ELICITATION_DRY_AFTER_SHORT - 1), "Dogs.",                                       True ),
        )
        for state, text, angles in cases:
            with self.subTest(state=state):
                harness.state = state
                await harness.generate(make_attempt(text))
                self.assertEqual(api.reply.await_args.args[3], angles)

    # A likely misheard word gets the reply check's question instead, asked with a curious look; the thread stays where it was, and the question is counted
    async def test_a_misheard_word_gets_a_question_instead(self) -> None:
        question = "Sorry, did you say 'tad person'?"
        verdict  = check_model(tuple(ELICITATION_SOUNDS["en"]), ElicitationBackchannels.GESTURES, turn_end=True, misheard=True).model_validate({"basis": "b", "verdict": {"next_step": "clarify", "misheard": "tad person", "message": question}})
        harness, _, _ = self.make(reply=turn("A tad person! What's that?"), check=SimpleNamespace(check=AsyncMock(return_value=verdict)))
        harness.state = opened("follow_up", "follow_up")

        with self.assertLogs(GATE, level="INFO"): outcome = await harness.generate(make_attempt("I'm a tad person."))
        self.assertEqual((outcome.message, outcome.behavior, outcome.state), (question, "curious", opened("follow_up", "follow_up", clarifications=1)))
        self.assertEqual(outcome.avatar_plan["steps"][0]["move"]["name"], "Head Tilt")

    # A call that fails every attempt still hands the turn back with a question, recorded on the thread as the scripted line
    async def test_a_failed_call_asks_the_user_to_say_more(self) -> None:
        harness, _, _ = self.make(reply=ElicitationAPIError("down"))
        harness.state = opened()
        with self.assertLogs(HARNESS, level="ERROR"): outcome = await harness.generate(make_attempt("Dogs, because they are loyal."))
        self.assertEqual((outcome.message, outcome.state.threads[-1].replies), (MSG_SAY_MORE["en"], ("fallback",)))
        for content, line in MSG_SAY_MORE.items():
            with self.subTest(content): self.assertTrue(asks_question(line))

    # Each reply is saved with the topic and every thread, and once the chat ends the participant is shown the threads
    async def test_the_threads_go_into_the_history_and_the_reveal(self) -> None:
        harness, _, _ = self.make(reply=turn("Fair enough! What about plants?", move="new_angle"))
        harness.state = opened("follow_up", "share", clarifications=1)
        outcome       = await harness.generate(make_attempt("I have nothing more to say about dogs."))
        threads       = [{"question": TOPIC.opening, "replies": ["follow_up", "share"]}, {"question": "Fair enough! What about plants?", "replies": []}]
        self.assertEqual(outcome.task_snapshot, {"kind": "speech_elicitation", "opening": TOPIC.opening, "angles": list(TOPIC.angles), "threads": threads, "clarifications": 1, "wound_down": False})

        harness.state = outcome.state
        self.assertEqual(harness.reveal_view(), {"kind": "speech_elicitation", "threads": threads})

    # A reply while no thread is open (the user spoke before the opening question went out) starts the first thread, and still winds down
    async def test_a_reply_with_no_thread_open_starts_one(self) -> None:
        for message, move in (("Dogs! What kind?", "follow_up"), ("Thanks, this was fun!", "wind_down")):
            with self.subTest(move):
                harness, _, _ = self.make(reply=turn(message, move=move))
                attempt = TurnAttempt(context=[("user", "Dogs, definitely.", 0.0)], user_text="Dogs, definitely.", trigger="automatic", publish_mood=AsyncMock(), publish_plan=AsyncMock())
                state   = (await harness.generate(attempt)).state
                self.assertEqual((state.threads, state.wound_down), ((Thread(message),), move == "wind_down"))

    # A reply cut off partway never got to its question, so its place on the thread is undone
    async def test_a_cut_off_reply_leaves_the_thread_as_it_was(self) -> None:
        harness, _, _ = self.make(reply=turn("Fair enough! What about plants?", move="new_angle"))
        harness.state = opened("follow_up")
        attempt       = make_attempt("I have nothing more to say about dogs.")
        outcome       = await harness.generate(attempt)
        harness.on_reply_saved(outcome)
        self.assertEqual(len(harness.state.threads), 2)

        harness.on_reply_cut_off(CutOffReply(attempt=attempt, outcome=outcome, heard="Fair enough!", unsaid="What about plants?"))
        self.assertEqual(harness.state.threads, opened("follow_up").threads)

    # Only the latest reply saved can be undone: a late cut-off of an older one changes nothing
    async def test_a_cut_off_of_an_older_reply_changes_nothing(self) -> None:
        harness, _, _ = self.make(reply=turn("Ha! Which dog?"))
        harness.state = opened()
        older_attempt = make_attempt("Dogs.")
        older         = await harness.generate(older_attempt)
        harness.on_reply_saved(older)
        latest = await harness.generate(make_attempt("Our old beagle, Rusty."))
        harness.on_reply_saved(latest)

        harness.on_reply_cut_off(CutOffReply(attempt=older_attempt, outcome=older, heard="Ha!", unsaid="Which dog?"))
        self.assertEqual(harness.state, latest.state)

    # A reply an admin supplied proposed nothing, so its cut-off undoes nothing, even before any reply of the harness's own
    async def test_a_cut_off_of_a_supplied_reply_changes_nothing(self) -> None:
        harness, _, _ = self.make(reply=turn("Ha! Which dog?"))
        harness.state = opened()
        harness.on_reply_cut_off(CutOffReply(attempt=None, outcome=None, heard="Let's", unsaid="take a short break."))
        self.assertEqual(harness.state, opened())


# ================================================================================
# Cues
# ================================================================================
class CueTests(unittest.IsolatedAsyncioTestCase):
    # A harness with its cues, and a connection that records what they send
    async def asyncSetUp(self) -> None:
        replace_for_test(self, f"{GATE}.get_reply_check_api", Mock(return_value=done_check()))
        self.consumer = make_consumer()
        self.harness  = build_harness(self.consumer, "speech_elicitation", "cues", None, "en-US")

    # Stop the cues, so no silence timer outlives the test
    async def asyncTearDown(self) -> None:
        self.harness.stop()

    # A pause inside a long enough utterance gets this chat's first sign of listening, which is audible
    async def test_a_pause_inside_an_utterance_gets_a_sign_of_listening(self) -> None:
        signs = next(cue for cue in self.harness.cues if isinstance(cue, ElicitationBackchannels))
        signs.on_interim(interim(" ".join(["word"] * BACKCHANNEL_MIN_WORDS)))
        signs.on_silence(BACKCHANNEL_PAUSE_SEC)
        await asyncio.sleep(0)
        plans = [call.args[0]["data"] for call in self.consumer.send_json.await_args_list]
        self.assertEqual([plan["id"] for plan in plans], ["listen-1"])
        self.assertEqual(plans[0]["steps"][0]["sound"]["name"], "mm_hm")

    # A long silence asks for a turn a few times in a row, and never once the user has said they want to stop
    async def test_silence_prompts_a_few_times_then_waits(self) -> None:
        prompt = next(cue for cue in self.harness.cues if isinstance(cue, QuietPrompt))
        for _ in range(ELICITATION_MAX_QUIET_PROMPTS + 2): prompt.on_silence(ELICITATION_QUIET_AFTER_SEC)
        self.assertEqual(self.consumer.request_harness_turn.call_count, ELICITATION_MAX_QUIET_PROMPTS)

        self.harness.state = opened("follow_up")
        prompt.on_final(FinalUtterance(text="I think I'm done", words=()))
        with patch(f"{HARNESS}.get_elicitation_api", Mock(return_value=SimpleNamespace(reply=AsyncMock(return_value=turn("Thanks, this was fun!", move="wind_down"))))):
            self.harness.on_reply_saved(await self.harness.generate(make_attempt("I think I'm done")))
        prompt.on_silence(ELICITATION_QUIET_AFTER_SEC)
        self.assertEqual(self.consumer.request_harness_turn.call_count, ELICITATION_MAX_QUIET_PROMPTS)

    # Without cues the avatar gives no sign of listening and has nothing to put down after a cancelled reply, but its
    # state still follows the turn, and it still speaks up after a silence
    async def test_without_cues_only_the_state_and_the_quiet_prompt_act(self) -> None:
        plain = build_harness(make_consumer(), "speech_elicitation", "no_cues", None, "en-US")
        self.addCleanup(plain.stop)
        self.assertFalse(plain.backchannels.on)
        self.assertEqual([type(cue) for cue in plain.cues], [TurnState, QuietPrompt, ElicitationBackchannels, Overlap])
        self.assertNotIn(BackToListening, [type(cue) for cue in plain.cues])


# ================================================================================
# Setup Sounds
# ================================================================================
class SetupSoundTests(unittest.IsolatedAsyncioTestCase):
    # Where `synthesize_sounds` looks the text-to-speech provider up, and its clips so far
    PROVIDER = "chat_app.websocket.services.speech.tts.tts_google.TextToSpeechProvider"
    CLIPS    = "chat_app.websocket.harnesses.avatar._sound_clips"

    # Each sound is synthesized once in the reply voice, and sent as base64 PCM with its sample rate
    async def test_each_sound_is_synthesized_once(self) -> None:
        provider = Mock(synthesize_speech=Mock(return_value=(b"\x01\x02", 24_000, 1, 16)))
        with patch(self.PROVIDER, Mock(return_value=provider)), patch.dict(self.CLIPS, clear=True):
            sounds = await synthesize_sounds({"yeah": "Yeah.", "right": "Right."}, ENGLISH)
            again  = await synthesize_sounds({"yeah": "Yeah."}, ENGLISH)
        self.assertEqual(sounds, {"yeah": {"audio": "AQI=", "sample_rate": 24_000}, "right": {"audio": "AQI=", "sample_rate": 24_000}})
        self.assertEqual(again, {"yeah": sounds["yeah"]})
        self.assertEqual(provider.synthesize_speech.call_count, 2)

    # The same words are synthesized again for another language's voice, never shared between the two
    async def test_each_voice_keeps_its_own_clips(self) -> None:
        german    = CHAT_LANGUAGES["de-DE"]
        providers = {ENGLISH.code: Mock(synthesize_speech=Mock(return_value=(b"\x01", 24_000, 1, 16))), german.code: Mock(synthesize_speech=Mock(return_value=(b"\x02", 24_000, 1, 16)))}
        with patch(self.PROVIDER, Mock(side_effect=lambda language: providers[language.code])) as provider_class, patch.dict(self.CLIPS, clear=True):
            in_english = await synthesize_sounds({"oh_wow": "Oh, wow."}, ENGLISH)
            in_german  = await synthesize_sounds({"oh_wow": "Oh, wow."}, german)
            again      = await synthesize_sounds({"oh_wow": "Oh, wow."}, ENGLISH)
        self.assertEqual((in_english["oh_wow"]["audio"], in_german["oh_wow"]["audio"]), ("AQ==", "Ag=="))
        self.assertEqual(again, in_english)
        self.assertEqual([call.args[0].code for call in provider_class.call_args_list], [ENGLISH.code, german.code])

    # A sound that comes back empty stops the chat from starting as a cue session without it
    async def test_an_empty_clip_is_refused(self) -> None:
        provider = Mock(synthesize_speech=Mock(return_value=(b"", 24_000, 1, 16)))
        with patch(self.PROVIDER, Mock(return_value=provider)), patch.dict(self.CLIPS, clear=True):
            with self.assertRaisesRegex(RuntimeError, "No audio was synthesized"): await synthesize_sounds({"yeah": "Yeah."}, ENGLISH)
