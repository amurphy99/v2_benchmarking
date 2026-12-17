"""
Shared harness pieces: signs, state lights, props, reply gate, intro, reactions.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_harness_features`

The features run for a stand-in chat, the gate's replies are stand-ins, and the
check and intro clients return fixed results, so these tests check what code
decides: when a sign of listening goes out and which flash it carries, what the
state lights put in a setup, which parts of a plan a chat with a prop is sent,
when a reply goes out, waits, or gives way to a question, what newer speech
cancels, what the check is asked, and which line the intro says next. The shared
reactions are checked against
the Smiley's catalog as the protocol document lists it, so a misspelled name
fails here rather than in the client, which would refuse the whole plan.

"""
from datetime      import datetime, timezone
from pathlib       import Path
from types         import SimpleNamespace
from typing        import get_args
from unittest.mock import AsyncMock, Mock, patch

import asyncio, unittest

from pydantic import ValidationError

# From this project
from chat_app.services.step_timing                                    import collect_steps
from chat_app.websocket.harnesses.avatar                              import prop_plan
from chat_app.websocket.harnesses.base                                import FinalUtterance, InterimSpeech, ResponseOutcome, TurnAttempt
from chat_app.websocket.harnesses.features.backchannels.config        import BACKCHANNEL_MIN_WORDS, BACKCHANNEL_PAUSE_SEC
from chat_app.websocket.harnesses.features.backchannels.cue           import BACKCHANNEL_NOD, BACKCHANNEL_TILT, Backchannels, listening_sound
from chat_app.websocket.harnesses.features.intro.flow                 import Intro, IntroScript, IntroState, intro_record
from chat_app.websocket.harnesses.features.intro.intro_api            import IntroAPIError, IntroReading
from chat_app.websocket.harnesses.features.intro.prompts              import INTRO_QUESTION, INTRO_READY, INTRO_SAY_AGAIN, INTRO_WAIT, build_intro_messages
from chat_app.websocket.harnesses.features.props.setting              import PROP_LEVELS_NO_PROP, PROP_LEVELS_WITH_PROP, PropSetting
from chat_app.websocket.harnesses.features.reply_gate.config          import REPLY_CHECK_CONTEXT_MESSAGES
from chat_app.websocket.harnesses.features.reply_gate.gate            import MisheardCheck, ReplyGate, TurnEndCheck
from chat_app.websocket.harnesses.features.reply_gate.prompts         import build_check_messages
from chat_app.websocket.harnesses.features.reply_gate.reply_check_api import ReplyCheckAPIError
from chat_app.websocket.harnesses.features.reply_gate.response_models import CheckResult, Clarify, check_model
from chat_app.websocket.harnesses.features.state_lights.config        import STATE_LIGHT_FLASHES, STATE_LIGHT_OWN_COLOR, STATE_LIGHTS
from chat_app.websocket.harnesses.features.state_lights.lights        import StateLights
from chat_app.websocket.harnesses.languages                           import CHAT_LANGUAGES
from chat_app.websocket.harnesses.reactions                           import REACTIONS, ReactionName, reaction_lines, reaction_steps

# Where the gate, the signs of listening, and the intro look up what these tests replace
GATE         = "chat_app.websocket.harnesses.features.reply_gate.gate"
BACKCHANNELS = "chat_app.websocket.harnesses.features.backchannels.cue"
INTRO        = "chat_app.websocket.harnesses.features.intro.flow"

# The stand-in chat's language, and the marks its sentences end on
ENGLISH       = CHAT_LANGUAGES["en-US"]
SENTENCE_ENDS = ENGLISH.sentence_ends

# The stand-in chat's sounds and gestures, and the check's response with both checks on
SOUNDS      = {"mm_hm": "Mm-hm.", "oh_no": "Oh no."}
GESTURES    = Backchannels.GESTURES
CHECK_MODEL = check_model(tuple(SOUNDS), GESTURES, turn_end=True, misheard=True)

# An utterance long enough for a sign of listening
LONG_ENOUGH = " ".join(["word"] * BACKCHANNEL_MIN_WORDS)

# The stand-in reply's thinking plan and outcome, and the question a clarification asks
THINKING = {"id": "t1-think", "steps": [{"state": "thinking"}]}
REPLY    = ResponseOutcome(message="Oh, which dog was that?")
QUESTION = "Sorry, did you say 'tad person'?"

# The stand-in chat's own lines for the intro
INTRO_SCRIPT = IntroScript(
    about       = "Today we're going to sort some shapes together.",
    rules       = "Here's how it works: I name a shape, and you tell me where it goes.",
    start       = "First, a circle. Where does it go?",
    starts_task = "a place for a shape",
)

# The protocol document whose §9 lists the Smiley's catalog
HARNESS_PROTOCOL = Path(__file__).resolve().parents[1] / "consumers" / "HARNESS_PROTOCOL.md"

# One reply's plan with something of every part: the state, the prop's own action and looks at it (a held card, a
# map), and the avatar's other cues (a face, a nod, a look at the user)
MIXED_PLAN = {"id": "t1-reply", "turn": 1, "feedback": "end", "steps": [
    {"start_on": "reply_audio", "state": "idle", "prop": {"raise": 0}, "gaze": {"on": "user", "hold_ms": 1_500}, "face": {"name": "Smiling Face"}},
    {"gaze": {"on": "card", "at": [0.6, 0.7], "hold_ms": 700}},
    {"move": {"name": "Nod"}},
    {"start_on": "reply_end", "gaze": {"on": "map", "at": [0.5, 0.5]}, "ms": 400},
    {"gaze": "release"},
]}

# A stand-in plan for a prop that is out only for a turn: it comes out and is looked at, then is put away into the reply
OUT_PLAN = {"id": "t1-think", "turn": 1, "steps": [
    {"state": "thinking", "prop": {"hold": "hologram", "screens": "right", "move_ms": 500}, "gaze": {"on": "hologram_right"}},
    {"prop": {"raise": 1, "move_ms": 300}},
    {"start_on": "reply_audio", "wait_ms": 1_600, "prop": {"hold": None}, "gaze": {"on": "user"}},
]}

# Each verdict the stand-in check can give
DONE      = {"next_step": "reply",   "likely_said": None}
MID_SOUND = {"next_step": "wait",    "sound": "mm_hm", "gesture": "nod"}
MID_QUIET = {"next_step": "wait",    "sound": "none",  "gesture": "nod"}
MISHEARD  = {"next_step": "clarify", "misheard": "tad person", "message": QUESTION}


# --------------------------------------------------------------------------------
# Test Doubles
# --------------------------------------------------------------------------------
# Signs of listening with the stand-in chat's sounds, and three signs in turn
class StubBackchannels(Backchannels):
    SOUNDS = {"en": SOUNDS}
    SIGNS  = ({"move": BACKCHANNEL_NOD, "sound": listening_sound("mm_hm")}, {"move": BACKCHANNEL_TILT}, {"move": BACKCHANNEL_NOD})

# A chat type's reply: it publishes its thinking plan, then answers (or works until cancelled)
class StubReply:
    # Answer at once, or keep working until something cancels it
    def __init__(self, *, forever: bool = False) -> None:
        self.forever   = forever
        self.attempts  : list[TurnAttempt] = []  # Every attempt it was handed
        self.cancelled = False                   # It was cancelled while working

    # Reply to one attempt
    async def __call__(self, attempt: TurnAttempt) -> ResponseOutcome:
        self.attempts.append(attempt)
        await attempt.publish_plan(THINKING)
        try:
            if self.forever: await asyncio.Event().wait()
            return REPLY
        except asyncio.CancelledError:
            self.cancelled = True
            raise

# The chat type's question about misheard words (here, the check's own)
async def clarify(verdict: Clarify) -> ResponseOutcome:
    return ResponseOutcome(message=verdict.message)

# A chat in one condition, on its first turn, on a connection that records what it is sent
def make_harness(condition: str = "cues") -> SimpleNamespace:
    return SimpleNamespace(NAME="stub_chat", condition=condition, language=ENGLISH, turn_number=1, consumer=SimpleNamespace(send_json=AsyncMock(), streaming_active=True, voice_detector=Mock()))

# The stand-in chat with the levels its chat type's prop takes (every level, or `none` alone when its avatar has no prop)
def make_prop_harness(condition: str, levels: tuple[str, ...] = PROP_LEVELS_WITH_PROP) -> SimpleNamespace:
    harness             = make_harness(condition)
    harness.PROP_LEVELS = levels
    return harness

# The stand-in chat's state lights, switched as a test needs them (before any setup, so none is sent again)
def make_lights(harness: SimpleNamespace, on: bool) -> StateLights:
    lights    = StateLights(harness, AsyncMock())
    lights.on = on
    return lights

# One reply attempt for a user's turn
def make_attempt(trigger: str = "automatic") -> TurnAttempt:
    context = [("assistant", "Are you a cat person, a dog person, or a plant person?", 0.0), ("user", "I'm a tad person.", 0.0)]
    return TurnAttempt(context=context, user_text="I'm a tad person.", trigger=trigger, publish_mood=AsyncMock(), publish_plan=AsyncMock())

# One interim result: the utterance so far
def interim(text: str) -> InterimSpeech:
    return InterimSpeech(text=text, new_speech=True, stability=0.9, ended_at=datetime.now(timezone.utc))

# A harness turn with nothing staged (the opening, or a nudge after a silence)
def quiet_turn() -> TurnAttempt:
    return TurnAttempt(context=[], user_text="", trigger="harness", publish_mood=AsyncMock(), publish_plan=AsyncMock())

# The user's answer to the intro, after its opening
def intro_answer(text: str) -> TurnAttempt:
    context = [("assistant", f"Hi! {INTRO_SCRIPT.about} {INTRO_QUESTION['en']}", 0.0), ("user", text, 0.0)]
    return TurnAttempt(context=context, user_text=text, trigger="automatic", publish_mood=AsyncMock(), publish_plan=AsyncMock())

# One reading of the user's answer, as the intro's call returns it
def reading(step: str, knows: bool | None = None, answer: str | None = None) -> IntroReading:
    return IntroReading(basis="b", knows_task=knows, next_step=step, answer=answer)

# The avatar plans a connection was sent, in order
def sent_plans(consumer: SimpleNamespace) -> list[dict]:
    return [call.args[0]["data"] for call in consumer.send_json.await_args_list]

# A check client that answers `delay_sec` after it is asked (by default, once the reply has started)
def check_client(verdict: dict[str, object] | None, *, fails: bool = False, delay_sec: float = 0.01) -> SimpleNamespace:
    async def check(messages: list[dict[str, str]], response_model: type, language: object) -> CheckResult:
        await asyncio.sleep(delay_sec)
        if fails: raise ReplyCheckAPIError("Reply check check failed after all attempts")
        return CHECK_MODEL.model_validate({"basis": "b", "verdict": verdict})
    return SimpleNamespace(check=AsyncMock(side_effect=check))

# Every item in the Smiley's catalog tables (`HARNESS_PROTOCOL.md` §9): its names and other cells
def smiley_names() -> set[str]:
    text    = HARNESS_PROTOCOL.read_text(encoding="utf-8")
    catalog = text[text.index("## 9. "):text.index("## 10. ")]
    rows    = [line.strip("|").split("|") for line in catalog.splitlines() if line.startswith("|")]
    return {item.strip() for row in rows for cell in row for item in cell.split(",")}


# ================================================================================
# Signs of Listening
# ================================================================================
class BackchannelTests(unittest.IsolatedAsyncioTestCase):
    # Signs for a chat with the cues on (or off) and its state lights off (or on), stopped once the test ends
    def make(self, condition: str = "cues", lights: bool = False) -> tuple[StubBackchannels, SimpleNamespace]:
        harness = make_harness(condition)
        signs   = StubBackchannels(harness, make_lights(harness, lights))
        self.addCleanup(signs.stop)
        return signs, harness.consumer

    # A pause in a long enough utterance gets a sign, but a short utterance doesn't, and neither does a pause right after a sign
    # (the voice detector notes the one given, as a pause's)
    async def test_a_pause_in_a_long_enough_utterance_gets_a_sign(self) -> None:
        signs, consumer = self.make()
        signs.on_interim(interim("well I"))
        signs.on_silence(BACKCHANNEL_PAUSE_SEC)
        signs.on_interim(interim(LONG_ENOUGH))
        signs.on_silence(BACKCHANNEL_PAUSE_SEC)
        signs.on_silence(BACKCHANNEL_PAUSE_SEC)
        await asyncio.sleep(0)
        self.assertEqual([(plan["id"], plan["steps"]) for plan in sent_plans(consumer)], [("listen-1", [StubBackchannels.SIGNS[0]])])
        consumer.voice_detector.note_sign.assert_called_once_with("pause")

    # Pauses take the signs in turn, and start over after the last
    async def test_pauses_take_the_signs_in_turn(self) -> None:
        signs, consumer   = self.make()
        signs.MIN_GAP_SEC = 0
        signs.on_interim(interim(LONG_ENOUGH))
        for _ in range(len(StubBackchannels.SIGNS) + 1): signs.on_silence(BACKCHANNEL_PAUSE_SEC)
        await asyncio.sleep(0)
        self.assertEqual([plan["steps"][0] for plan in sent_plans(consumer)], [*StubBackchannels.SIGNS, StubBackchannels.SIGNS[0]])

    # Once the utterance is finished the reply is the answer, so the pause that ended it gets no sign
    async def test_a_finished_utterance_gets_no_sign(self) -> None:
        signs, consumer = self.make()
        signs.on_interim(interim(LONG_ENOUGH))
        signs.on_final(FinalUtterance(text=LONG_ENOUGH, words=()))
        signs.on_silence(BACKCHANNEL_PAUSE_SEC)
        await asyncio.sleep(0)
        consumer.send_json.assert_not_awaited()

    # The check's sign plays what it picked, and the signs at pauses keep their distance from it
    # (the voice detector notes it as a held reply's)
    async def test_the_checks_sign_shares_the_gap_with_the_pause_signs(self) -> None:
        signs, consumer = self.make()
        self.assertIsNone(signs.chosen_sign("none", "none"))
        self.assertEqual(signs.chosen_sign("oh_no", "tilt")["steps"], [{"move": BACKCHANNEL_TILT, "sound": listening_sound("oh_no")}])

        signs.on_interim(interim(LONG_ENOUGH))
        signs.on_silence(BACKCHANNEL_PAUSE_SEC)
        await asyncio.sleep(0)
        consumer.send_json.assert_not_awaited()
        self.assertIsNone(signs.chosen_sign("mm_hm", "nod"))
        consumer.voice_detector.note_sign.assert_called_once_with("held")

    # Switched off (no cues), it gives no signs, though the setup still gets its sounds; switched on partway through, it gives them
    async def test_the_switch_turns_the_signs_off_but_keeps_the_sounds(self) -> None:
        signs, consumer = self.make("no_cues")
        signs.on_interim(interim(LONG_ENOUGH))
        signs.on_silence(BACKCHANNEL_PAUSE_SEC)
        with patch(f"{BACKCHANNELS}.synthesize_sounds", AsyncMock(return_value={"mm_hm": "clip"})) as synthesize: self.assertEqual(await signs.sounds(), {"mm_hm": "clip"})
        synthesize.assert_awaited_once_with(SOUNDS, ENGLISH)
        self.assertIsNone(signs.chosen_sign("mm_hm", "nod"))
        await asyncio.sleep(0)
        consumer.send_json.assert_not_awaited()

        signs.on = True
        self.assertIsNotNone(signs.chosen_sign("mm_hm", "nod"))

    # With the state lights on, a sign at a pause carries a quick flash, and the check's sign two soft pulses
    # (which go out by themselves when the check picked neither a sound nor a gesture)
    async def test_each_sign_carries_its_flash_while_the_state_lights_are_on(self) -> None:
        signs, consumer   = self.make(lights=True)
        signs.MIN_GAP_SEC = 0
        signs.on_interim(interim(LONG_ENOUGH))
        signs.on_silence(BACKCHANNEL_PAUSE_SEC)
        await asyncio.sleep(0)
        self.assertEqual(sent_plans(consumer)[0]["steps"], [{**StubBackchannels.SIGNS[0], "light": STATE_LIGHT_FLASHES["sign"]}])
        self.assertEqual(signs.chosen_sign("none", "tilt")["steps"], [{"move": BACKCHANNEL_TILT, "light": STATE_LIGHT_FLASHES["go_on"]}])
        self.assertEqual(signs.chosen_sign("none", "none")["steps"], [{"light": STATE_LIGHT_FLASHES["go_on"]}])


# ================================================================================
# State Lights
# ================================================================================
class StateLightsTests(unittest.IsolatedAsyncioTestCase):
    # The feature runs with cues: its color and table go into the setup, and without it the setup carries neither
    # (so the lights keep the avatar's own color)
    def test_the_setup_carries_the_table_only_while_it_is_on(self) -> None:
        for condition, table in (("cues", {"own": STATE_LIGHT_OWN_COLOR, **STATE_LIGHTS}), ("no_cues", {})):
            with self.subTest(condition):
                lights = StateLights(make_harness(condition), AsyncMock())
                self.assertEqual((lights.on, lights.table()), (condition == "cues", table))
                self.assertEqual(lights.flash("sign"), {"light": STATE_LIGHT_FLASHES["sign"]} if lights.on else {})

    # Every state with a light is one the client knows, and each flash is the listening light's color
    def test_the_table_names_real_states_and_the_flashes_match_listening(self) -> None:
        self.assertLessEqual(set(STATE_LIGHTS), {"idle", "listening", "thinking", "speaking"})
        for flash in STATE_LIGHT_FLASHES.values(): self.assertEqual(flash["color"], STATE_LIGHTS["listening"]["color"])

    # Every pulse is one the client accepts (`HARNESS_PROTOCOL.md` §7): no faster than 400 ms a swell, so no light on the
    # avatar ever flashes, and dimming no lower than nothing and no higher than its light
    def test_every_pulse_is_one_the_client_accepts(self) -> None:
        pulsing = [look for look in (*STATE_LIGHTS.values(), *STATE_LIGHT_FLASHES.values()) if "pulse" in look]
        self.assertTrue(pulsing)
        for look in pulsing:
            self.assertGreaterEqual(look["pulse"]["ms"], 400)
            self.assertTrue(0 <= look["pulse"]["low"] <= look["strength"])

    # A switch before the chat's first setup rides on that setup (a study step's), and one after it sends the setup again
    async def test_a_switch_after_the_first_setup_sends_the_setup_again(self) -> None:
        send_setup = AsyncMock()
        lights     = StateLights(make_harness("no_cues"), send_setup)
        lights.on  = True
        await asyncio.sleep(0)
        send_setup.assert_not_awaited()

        lights.live = True
        lights.on   = True
        lights.on   = False
        await asyncio.sleep(0)
        send_setup.assert_awaited_once()
        self.assertEqual(lights.table(), {})


# ================================================================================
# Props
# ================================================================================
class PropSettingTests(unittest.IsolatedAsyncioTestCase):
    # A prop starts in use with cues and only shown without them, and a chat type whose avatar has none starts at `none`
    def test_it_starts_at_the_level_its_condition_names(self) -> None:
        self.assertEqual([PropSetting(make_prop_harness(condition)).level for condition in ("cues", "no_cues")], ["used", "shown"])
        self.assertEqual([PropSetting(make_prop_harness(condition, PROP_LEVELS_NO_PROP)).level for condition in ("cues", "no_cues")], ["none", "none"])
        self.assertEqual([PropSetting(make_prop_harness(condition)).used for condition in ("cues", "no_cues")], [True, False])

    # Set once the chat has started, a held prop goes at once to where its level leaves it: lowered with the eyes off it
    # out of use, put away for none, and brought back out from none. A level set before the chat starts (a study
    # step's) sends nothing, and neither does the level it is at already, or going from shown into use
    async def test_a_level_set_after_the_start_moves_the_prop_at_once(self) -> None:
        harness     = make_prop_harness("cues")
        props       = PropSetting(harness, held="map")
        props.level = "none"
        props.level = "used"
        await asyncio.sleep(0)
        harness.consumer.send_json.assert_not_awaited()

        props.live = True
        for level in ("used", "shown", "shown", "used", "none", "shown", "none", "used"): props.level = level
        await asyncio.sleep(0)
        self.assertEqual(sent_plans(harness.consumer), [
            {"id": "t1-prop-shown", "turn": 1, "steps": [{"prop": {"raise": 0},   "gaze": "release"}]},
            {"id": "t1-prop-none",  "turn": 1, "steps": [{"prop": {"hold": None}, "gaze": "release"}]},
            {"id": "t1-prop-shown", "turn": 1, "steps": [{"prop": {"hold": "map"}}]},
            {"id": "t1-prop-none",  "turn": 1, "steps": [{"prop": {"hold": None}}]},
            {"id": "t1-prop-used",  "turn": 1, "steps": [{"prop": {"hold": "map"}}]},
        ])

    # A prop that isn't held through the chat is put away or lowered the same way, and has nothing to bring back out
    async def test_a_prop_that_is_not_held_has_nothing_to_bring_out(self) -> None:
        harness    = make_prop_harness("cues")
        props      = PropSetting(harness)
        props.live = True
        for level in ("shown", "none", "used"): props.level = level
        await asyncio.sleep(0)
        self.assertEqual([plan["steps"] for plan in sent_plans(harness.consumer)], [[{"prop": {"raise": 0}, "gaze": "release"}], [{"prop": {"hold": None}}]])

    # A held prop that rests raised (a laptop with its lid open while shown, and half shut between turns
    # in use) goes to where its new level rests: brought out that far from none, and moved there from
    # one level it is out at to the other
    async def test_a_prop_that_rests_raised_goes_to_where_its_level_rests(self) -> None:
        harness    = make_prop_harness("cues")
        props      = PropSetting(harness, held="laptop", rests={"shown": 1, "used": 0.5})
        props.live = True
        for level in ("shown", "used", "none", "shown", "none", "used"): props.level = level
        await asyncio.sleep(0)
        self.assertEqual([plan["steps"] for plan in sent_plans(harness.consumer)], [
            [{"prop": {"raise": 1},   "gaze": "release"}],
            [{"prop": {"raise": 0.5}}],
            [{"prop": {"hold": None}, "gaze": "release"}],
            [{"prop": {"hold": "laptop", "raise": 1}}],
            [{"prop": {"hold": None}}],
            [{"prop": {"hold": "laptop", "raise": 0.5}}],
        ])

    # With cues and the prop in use a plan goes out as it was built, and without cues or the prop's use only the state it sets does
    def test_a_plan_goes_out_whole_with_both_and_as_its_state_with_neither(self) -> None:
        self.assertIs(prop_plan(MIXED_PLAN, True, "used"), MIXED_PLAN)
        for level in ("shown", "none"):
            self.assertEqual(prop_plan(MIXED_PLAN, False, level), {"id": "t1-reply", "turn": 1, "steps": [{"start_on": "reply_audio", "state": "idle"}]}, level)

    # With cues and the prop out of use nothing raises, lowers, or looks at the prop: a step left with nothing is
    # dropped, and one that only waits for a moment stays, so the steps after it keep their place
    def test_with_cues_and_the_prop_out_of_use_nothing_touches_the_prop(self) -> None:
        for level in ("shown", "none"):
            shown = prop_plan(MIXED_PLAN, True, level)
            self.assertEqual(shown["steps"], [
                {"start_on": "reply_audio", "state": "idle", "gaze": {"on": "user", "hold_ms": 1_500}, "face": {"name": "Smiling Face"}},
                {"move": {"name": "Nod"}},
                {"start_on": "reply_end", "ms": 400},
                {"gaze": "release"},
            ], level)
            self.assertEqual((shown["id"], shown["feedback"]), ("t1-reply", "end"))

    # With the prop in use and no cues only the prop acts: its own action and the looks at it, with the eyes let go
    # wherever the whole step looks elsewhere, and no face or movement
    def test_with_the_prop_in_use_and_no_cues_only_the_prop_acts(self) -> None:
        self.assertEqual(prop_plan(MIXED_PLAN, False, "used")["steps"], [
            {"start_on": "reply_audio", "state": "idle", "prop": {"raise": 0}, "gaze": "release"},
            {"gaze": {"on": "card", "at": [0.6, 0.7], "hold_ms": 700}},
            {"start_on": "reply_end", "gaze": {"on": "map", "at": [0.5, 0.5]}, "ms": 400},
            {"gaze": "release"},
        ])

    # Shown, a prop still comes and goes (with the time each takes), and is never raised or looked at; with none, it
    # never comes out, so a plan with nothing else is cut down to its state
    def test_a_shown_prop_still_comes_and_goes_and_none_never_comes_out(self) -> None:
        out, away = {"prop": {"hold": "hologram", "screens": "right", "move_ms": 500}}, {"prop": {"hold": None}}
        self.assertEqual(prop_plan(OUT_PLAN, False, "shown")["steps"], [{"state": "thinking", **out}, {"start_on": "reply_audio", "wait_ms": 1_600, **away}])
        self.assertEqual(prop_plan(OUT_PLAN, True,  "shown")["steps"], [{"state": "thinking", **out}, {"start_on": "reply_audio", "wait_ms": 1_600, **away, "gaze": {"on": "user"}}])
        self.assertEqual(prop_plan(OUT_PLAN, True,  "none" )["steps"], [{"state": "thinking"},        {"start_on": "reply_audio", "wait_ms": 1_600,         "gaze": {"on": "user"}}])
        self.assertEqual(prop_plan(OUT_PLAN, False, "none" ), {"id": "t1-think", "turn": 1, "steps": [{"state": "thinking"}]})

    # Shown, a prop keeps how far it is raised as it comes out (a laptop that comes out open stays
    # open), and no other raise: not one by itself, and not one beside its going away
    def test_a_shown_prop_keeps_the_raise_it_comes_out_at_and_no_other(self) -> None:
        plan = {"id": "start", "steps": [{"prop": {"hold": "laptop", "raise": 1}, "state": "idle"}, {"prop": {"raise": 0.5}}, {"prop": {"hold": None, "raise": 0}}]}
        self.assertEqual(prop_plan(plan, False, "shown")["steps"], [{"prop": {"hold": "laptop", "raise": 1}, "state": "idle"}, {"prop": {"hold": None}}])
        self.assertEqual(prop_plan(plan, False, "none"), {"id": "start", "steps": [{"state": "idle"}]})


# ================================================================================
# Reply Gate
# ================================================================================
class ReplyGateTests(unittest.IsolatedAsyncioTestCase):
    # A gate with both checks for a chat in one condition, and the check client it reaches
    def make(
        self,
        verdict   : dict[str, object] | None,  # What the check answers (None when it fails)
        condition : str = "cues",              # The chat's condition (its switches decide which checks run)
        *,

        hold_sec  : float = 0.0,               # How long a held reply waits
        fails     : bool  = False,             # The check's call fails
        check_sec : float = 0.01,              # How long the check takes to answer
    ) -> tuple[ReplyGate, SimpleNamespace]:
        client  = check_client(verdict, fails=fails, delay_sec=check_sec)
        started = patch(f"{GATE}.get_reply_check_api", Mock(return_value=client))
        started.start()
        self.addCleanup(started.stop)

        harness = make_harness(condition)
        signs   = StubBackchannels(harness, make_lights(harness, False))
        self.addCleanup(signs.stop)
        return ReplyGate(harness, checks=(TurnEndCheck(harness), MisheardCheck(harness)), backchannels=signs, hold_sec=hold_sec), client

    # The user is done: the reply goes out with its plans, and the reply worked on an attempt of its own
    async def test_a_finished_turn_gets_the_reply(self) -> None:
        gate, client   = self.make(DONE)
        attempt, reply = make_attempt(), StubReply()
        with self.assertLogs(GATE, level="INFO"): self.assertIs(await gate.run(attempt, reply, clarify), REPLY)
        attempt.publish_plan.assert_awaited_once_with(THINKING)
        self.assertIsNot(reply.attempts[0].publish_plan, attempt.publish_plan)
        client.check.assert_awaited_once()

    # Mid-thought: the avatar goes back to listening with the check's sign, and the reply's own plans wait for the hold to end
    async def test_a_mid_thought_turn_gets_a_sign_then_the_reply_after_the_hold(self) -> None:
        gate, _ = self.make(MID_SOUND, hold_sec=0.05)
        attempt = make_attempt()
        with self.assertLogs(GATE, level="INFO"), collect_steps() as steps: self.assertIs(await gate.run(attempt, StubReply(), clarify), REPLY)
        plans = [call.args[0]["steps"] for call in attempt.publish_plan.await_args_list]
        self.assertEqual(plans, [[{"state": "listening"}], [{"move": BACKCHANNEL_NOD, "sound": listening_sound("mm_hm")}], THINKING["steps"]])

        # The hold is a step of the reply's timing
        self.assertEqual([(step.label, step.kind) for step in steps], [("hold", "hold")])
        self.assertGreaterEqual(steps[0].ended - steps[0].started, 0.05)

    # Newer speech during the hold cancels the attempt, and the reply working beside it, before its plans go out
    async def test_newer_speech_during_the_hold_cancels_the_reply(self) -> None:
        gate, _        = self.make(MID_QUIET, hold_sec=60)
        attempt, reply = make_attempt(), StubReply(forever=True)
        with self.assertLogs(GATE, level="INFO"):
            running = asyncio.create_task(gate.run(attempt, reply, clarify))
            async with asyncio.timeout(2):
                while not attempt.publish_plan.await_count: await asyncio.sleep(0.01)

        running.cancel()
        with self.assertRaises(asyncio.CancelledError): await running
        self.assertTrue(reply.cancelled)
        self.assertEqual([call.args[0]["steps"] for call in attempt.publish_plan.await_args_list], [[{"state": "listening"}], [{"move": BACKCHANNEL_NOD}]])

    # A likely misheard word: the reply is dropped (with its plans), and the check's question goes out instead
    async def test_a_misheard_word_gets_a_question_instead(self) -> None:
        gate, _        = self.make(MISHEARD)
        attempt, reply = make_attempt(), StubReply(forever=True)
        with self.assertLogs(GATE, level="INFO"): outcome = await gate.run(attempt, reply, clarify)
        self.assertEqual(outcome.message, QUESTION)
        self.assertTrue(reply.cancelled)
        attempt.publish_plan.assert_not_awaited()

    # Only replies to finished speech are checked: a `reply_now` reply and the harness's own turns go straight out
    async def test_only_replies_to_finished_speech_are_checked(self) -> None:
        for trigger in ("reply_now", "harness"):
            with self.subTest(trigger):
                gate, client   = self.make(MISHEARD)
                attempt, reply = make_attempt(trigger), StubReply()
                self.assertIs(await gate.run(attempt, reply, clarify), REPLY)
                self.assertIs(reply.attempts[0], attempt)
                client.check.assert_not_awaited()

    # With every check switched off (no cues), the reply goes straight out
    async def test_with_every_check_off_the_reply_goes_straight_out(self) -> None:
        gate, client = self.make(MISHEARD, condition="no_cues")
        self.assertIs(await gate.run(make_attempt(), StubReply(), clarify), REPLY)
        client.check.assert_not_awaited()

    # A study step can switch the checks on in a chat without cues: they run then, as they do with cues
    async def test_a_check_switched_on_runs_without_cues(self) -> None:
        gate, client = self.make(MISHEARD, condition="no_cues")
        for check in gate.checks: check.on = True
        with self.assertLogs(GATE, level="INFO"): outcome = await gate.run(make_attempt(), StubReply(forever=True), clarify)
        self.assertEqual(outcome.message, QUESTION)
        client.check.assert_awaited_once()

    # A check that fails lets the reply go out as usual
    async def test_a_failed_check_lets_the_reply_out(self) -> None:
        gate, _ = self.make(None, fails=True)
        with self.assertLogs(GATE, level="ERROR"): outcome = await gate.run(make_attempt(), StubReply(), clarify)
        self.assertIs(outcome, REPLY)

    # A check still running the grace after the reply is ready is dropped, and the reply goes out
    async def test_a_slow_check_lets_a_ready_reply_out_after_the_grace(self) -> None:
        gate, _ = self.make(MISHEARD, check_sec=60)
        with patch(f"{GATE}.REPLY_CHECK_GRACE_SEC", 0.05), self.assertLogs(GATE, level="INFO") as logs:
            async with asyncio.timeout(2): outcome = await gate.run(make_attempt(), StubReply(), clarify)
        self.assertIs(outcome, REPLY)
        self.assertIn("goes out unchecked", logs.output[-1])

    # A verdict within the grace still counts, though the reply was ready first (its plans never go out)
    async def test_a_verdict_within_the_grace_still_counts(self) -> None:
        gate, _        = self.make(MISHEARD, check_sec=0.05)
        attempt, reply = make_attempt(), StubReply()
        with self.assertLogs(GATE, level="INFO"): outcome = await gate.run(attempt, reply, clarify)
        self.assertEqual(outcome.message, QUESTION)
        self.assertFalse(reply.cancelled)
        attempt.publish_plan.assert_not_awaited()


# ================================================================================
# The Check's Prompt and Response
# ================================================================================
class CheckPromptTests(unittest.TestCase):
    # The response offers only the steps of the checks switched on, and a held reply only the chat's own sounds
    def test_the_response_offers_only_the_steps_switched_on(self) -> None:
        for turn_end, misheard, steps in ((True, False, ["Reply", "Wait"]), (False, True, ["ReplyHeard", "Clarify"]), (True, True, ["ReplyHeard", "Wait", "Clarify"])):
            with self.subTest(turn_end=turn_end, misheard=misheard):
                schema = check_model(tuple(SOUNDS), GESTURES, turn_end=turn_end, misheard=misheard).model_json_schema()
                self.assertEqual(list(schema["properties"]), ["basis", "verdict"])
                self.assertEqual([branch["$ref"].rsplit("/", 1)[-1] for branch in schema["properties"]["verdict"]["oneOf"]], steps)
        wait = check_model(tuple(SOUNDS), GESTURES, turn_end=True, misheard=False).model_json_schema()["$defs"]["Wait"]
        self.assertEqual(wait["properties"]["sound"]["enum"], ["none", *SOUNDS])

    # A chat type's own gestures limit what the check may pair with a sound, in the response and in the prompt
    def test_a_chat_types_gestures_limit_the_checks_sign(self) -> None:
        neutral = ("nod", "tilt", "none")
        wait    = check_model(tuple(SOUNDS), neutral, turn_end=True, misheard=False).model_json_schema()["$defs"]["Wait"]
        self.assertEqual(wait["properties"]["gesture"]["enum"], list(neutral))
        self.assertIn("gesture: one of nod, tilt, none.", build_check_messages((TurnEndCheck(make_harness()),), SOUNDS, neutral, [], "Well.", SENTENCE_ENDS)[0]["content"])

    # A clarification hands the turn back, so it must be a question
    def test_a_clarification_must_be_a_question(self) -> None:
        with self.assertRaisesRegex(ValidationError, "must end with a question"): Clarify(next_step="clarify", misheard="tad person", message="You said tad person.")

    # The prompt covers only the checks switched on, with the chat's notes and sounds, and reads only the last few messages
    def test_the_prompt_follows_the_checks_switched_on(self) -> None:
        history  = [{"role": ("user" if (index % 2) else "assistant"), "content": f"message {index}"} for index in range(REPLY_CHECK_CONTEXT_MESSAGES + 4)]
        messages = build_check_messages((TurnEndCheck(make_harness(), "- A note of this chat's own."),), SOUNDS, GESTURES, history, "Well, I went.", SENTENCE_ENDS)
        system   = messages[0]["content"]
        for expected in ("IS THE USER DONE?", "- A note of this chat's own.", 'oh_no for "Oh no."'): self.assertIn(expected, system)
        self.assertNotIn("WAS ANYTHING MISHEARD?", system)
        self.assertEqual(messages[1:], history[-REPLY_CHECK_CONTEXT_MESSAGES:])

    # A turn of several sentences has its last one quoted on its own, and with both checks on, waiting comes first
    def test_the_last_sentence_of_a_longer_turn_is_quoted(self) -> None:
        checks = (TurnEndCheck(make_harness()), MisheardCheck(make_harness()))
        longer = build_check_messages(checks, SOUNDS, GESTURES, [], "We went to the lake. It was cold, and then we", SENTENCE_ENDS)[0]["content"]
        self.assertIn('THEIR LAST SENTENCE: "It was cold, and then we"', longer)
        self.assertIn("choose wait over clarify", longer)
        self.assertNotIn("THEIR LAST SENTENCE", build_check_messages(checks, SOUNDS, GESTURES, [], "We went to the lake.", SENTENCE_ENDS)[0]["content"])


# ================================================================================
# The Intro
# ================================================================================
class IntroTests(unittest.IsolatedAsyncioTestCase):
    # The intro for a stand-in chat, whose readings return `readings` in turn (an exception raises)
    def make(self, *readings: IntroReading | Exception) -> tuple[Intro, SimpleNamespace]:
        client  = SimpleNamespace(read=AsyncMock(side_effect=list(readings)))
        started = patch(f"{INTRO}.get_intro_api", Mock(return_value=client))
        started.start()
        self.addCleanup(started.stop)
        return Intro(make_harness(), INTRO_SCRIPT), client

    # The opening: hello, what the task is, and whether they've done one before (no call needed)
    async def test_the_opening_says_what_the_task_is_and_asks(self) -> None:
        intro, client = self.make()
        turn = await intro.take_turn(quiet_turn(), intro.initial_state())
        self.assertEqual((turn.message, turn.move, turn.state.stage), (f"Hi! {INTRO_SCRIPT.about} {INTRO_QUESTION['en']}", "opening", "asked"))
        client.read.assert_not_awaited()

    # Someone who knows the task starts it at once: "Great, let's begin!" and the task's own first line
    async def test_someone_who_knows_it_starts_the_task(self) -> None:
        intro, _ = self.make(reading("start", knows=True))
        with self.assertLogs(INTRO, level="INFO"): turn = await intro.take_turn(intro_answer("Yes, lots of times."), IntroState(stage="asked"))
        self.assertEqual(turn.message, f"Great, let's begin! {INTRO_SCRIPT.start}")
        self.assertEqual(turn.state, IntroState(stage="done", knew_task=True))

    # Someone new to it hears how it works, then starts when ready (what they first said is kept)
    async def test_someone_new_to_it_hears_how_it_works_first(self) -> None:
        intro, _ = self.make(reading("explain", knows=False), reading("start", knows=True))
        with self.assertLogs(INTRO, level="INFO"):
            explained = await intro.take_turn(intro_answer("No, never."), IntroState(stage="asked"))
            started   = await intro.take_turn(intro_answer("Okay, ready."), explained.state)
        self.assertEqual(explained.message, f"{INTRO_SCRIPT.rules} {INTRO_READY['en']}")
        self.assertEqual(explained.state, IntroState(stage="ready_check", knew_task=False, explained=True))
        self.assertEqual(started.state,   IntroState(stage="done",        knew_task=False, explained=True))

    # A question gets the reading's answer, then whether they're ready
    async def test_a_question_gets_its_answer_then_the_ready_check(self) -> None:
        intro, _ = self.make(reading("answer", answer="You tell me where each shape goes."))
        with self.assertLogs(INTRO, level="INFO"): turn = await intro.take_turn(intro_answer("What do I have to do?"), IntroState(stage="asked"))
        self.assertEqual(turn.message, f"You tell me where each shape goes. {INTRO_READY['en']}")
        self.assertEqual((turn.state.stage, turn.state.questions), ("ready_check", 1))

    # An answer that starts the task gets no intro line: the task answers it, and the intro is over
    async def test_an_answer_that_starts_the_task_goes_on_to_it(self) -> None:
        intro, _ = self.make(reading("task", knows=True))
        with self.assertLogs(INTRO, level="INFO"): turn = await intro.take_turn(intro_answer("Yes. The circle goes on the left."), IntroState(stage="asked"))
        self.assertEqual((turn.message, turn.move, turn.state), (None, "task", IntroState(stage="done", knew_task=True)))

    # Someone not ready yet is told to take their time, and the intro waits where it was
    async def test_someone_not_ready_yet_gets_time(self) -> None:
        intro, _ = self.make(reading("wait"))
        with self.assertLogs(INTRO, level="INFO"): turn = await intro.take_turn(intro_answer("Hang on a second."), IntroState(stage="ready_check", explained=True))
        self.assertEqual((turn.message, turn.state), (INTRO_WAIT["en"], IntroState(stage="ready_check", explained=True)))

    # A turn with no words (a nudge after a silence) asks the waiting question again, without a call
    async def test_a_quiet_turn_asks_its_question_again(self) -> None:
        intro, client = self.make()
        for stage, question in (("asked", INTRO_QUESTION["en"]), ("ready_check", INTRO_READY["en"])):
            turn = await intro.take_turn(quiet_turn(), IntroState(stage=stage))
            self.assertEqual((turn.message, turn.state.stage), (question, stage))
        client.read.assert_not_awaited()

    # A failed reading asks them to say that again, and the intro stays where it was
    async def test_a_failed_reading_asks_again_and_stays(self) -> None:
        intro, _ = self.make(IntroAPIError("Intro intro failed after all attempts"))
        with self.assertLogs(INTRO, level="ERROR"): turn = await intro.take_turn(intro_answer("Mm."), IntroState(stage="asked"))
        self.assertEqual((turn.message, turn.state), (INTRO_SAY_AGAIN["en"], IntroState(stage="asked")))

    # Its switch decides whether a chat has an intro at all, and the history keeps what it learned
    def test_the_switch_and_the_record(self) -> None:
        with patch(f"{INTRO}.FEATURE_INTRO_CONDITIONS", ("cues",)):
            self.assertIsNone(Intro(make_harness("no_cues"), INTRO_SCRIPT).initial_state())
            self.assertEqual (Intro(make_harness("cues"),    INTRO_SCRIPT).initial_state(), IntroState())
        self.assertIsNone(intro_record(None))
        self.assertEqual(intro_record(IntroState(stage="done", knew_task=False, explained=True, questions=2)), {"knew_task": False, "explained": True, "questions": 2, "finished": True})

    # The reading gets where the intro is, what the task is, and how it works, then the conversation
    def test_the_reading_gets_the_task_and_where_the_intro_is(self) -> None:
        history  = [{"role": "assistant", "content": "Hi!"}, {"role": "user", "content": "No."}]
        messages = build_intro_messages(INTRO_SCRIPT, "asked", history)
        for text in (INTRO_SCRIPT.about, INTRO_SCRIPT.rules, INTRO_SCRIPT.starts_task, "asked whether they have done one"): self.assertIn(text, messages[0]["content"])
        self.assertEqual(messages[1:], history)

    # A reading that answers a question has to carry the answer
    def test_an_answer_step_needs_its_answer(self) -> None:
        with self.assertRaises(ValidationError): IntroReading(basis="b", knows_task=None, next_step="answer", answer=None)


# ================================================================================
# Reactions
# ================================================================================
class ReactionTests(unittest.TestCase):
    # Every reaction is in the catalog, and the Smiley has every face, movement, and animation named
    def test_every_reaction_uses_names_the_smiley_has(self) -> None:
        self.assertEqual(set(get_args(ReactionName)), set(REACTIONS))
        used = {action["name"] for reaction in REACTIONS.values() for action in reaction.actions.values()}
        self.assertLessEqual(used, smiley_names())

    # A menu's prompt lines come in its order, in a chat type's own words where it has them
    def test_a_menus_prompt_lines_use_a_chat_types_own_words(self) -> None:
        lines = reaction_lines(("none", "smile"), {"smile": "when they say you got it right"})
        self.assertEqual(lines, "  - none: nothing special, when nothing else clearly fits.\n  - smile: a warm smile, when they say you got it right.")

    # A reaction joins the opening step beside the look at the user (Ponder lets go of it first)
    def test_a_reaction_joins_the_opening_step(self) -> None:
        opening, look = {"start_on": "reply_audio", "state": "idle"}, {"on": "user", "hold_ms": 1_500}
        self.assertEqual(reaction_steps("none",   opening, look), [{**opening, "gaze": look}])
        self.assertEqual(reaction_steps("laugh",  opening, look), [{**opening, "gaze": look, **REACTIONS["laugh"].actions}])
        self.assertEqual(reaction_steps("ponder", opening, look), [{**opening, "gaze": "release", **REACTIONS["ponder"].actions}, {"gaze": look}])
