"""
The negotiation chat type: its scenarios, its own words, and what it shares.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_negotiation`

Negotiation runs the code every planning chat type shares (`harnesses/planning/`,
tested in `test_cooperative_planning.py`) with its own scenarios and words.
These tests check what is its own: that it is a chat type with the two scenarios
that left `cooperative_planning`, that its scenario files pass every planning
chat type's checks, that its words, and never a friend's, reach the prompts, the
card, and the lines said from code, and that a chat run through the harness
carries them. They also check its avatar's prop: an avatar drawn with a laptop
and hologram screens works at the one the chat type's setting names, at each
level of the chat's prop setting, and any other avatar keeps the card. The LLM
client is replaced with a stand-in.

"""
from dataclasses   import replace
from types         import SimpleNamespace
from typing        import get_args
from unittest.mock import AsyncMock, Mock, patch

import asyncio, unittest

from pydantic import ValidationError

# From this project
from chat_app.websocket.harnesses.base                         import TurnAttempt
from chat_app.websocket.harnesses.cooperative_planning.harness import COOPERATIVE_VARIANTS, CooperativePlanningHarness
from chat_app.websocket.harnesses.features.intro.flow          import IntroState
from chat_app.websocket.harnesses.features.intro.intro_api     import IntroReading
from chat_app.websocket.harnesses.languages                    import CHAT_LANGUAGES
from chat_app.websocket.harnesses.negotiation.behaviors        import NEGOTIATION_LAPTOP_REST_RAISE, NEGOTIATION_SCREEN_STAYS_MS, NEGOTIATION_THINKING_LOOK
from chat_app.websocket.harnesses.negotiation.behaviors        import LaptopPlans, ScreenPlans
from chat_app.websocket.harnesses.negotiation.harness          import NEGOTIATION_SCENARIOS, NEGOTIATION_VARIANTS, NegotiationHarness
from chat_app.websocket.harnesses.negotiation.prompts          import MSG_SAY_AGAIN, NEGOTIATION_REACTION_WHEN, NEGOTIATION_REACTIONS, NEGOTIATION_STYLE
from chat_app.websocket.harnesses.planning.behaviors           import CardPlans
from chat_app.websocket.harnesses.planning.cues                import ItemGlance
from chat_app.websocket.harnesses.planning.plan_state          import PlanningState, apply_changes, card_frame, initial_state, planning_history, planning_reveal
from chat_app.websocket.harnesses.planning.planning_api        import PlanningAPIError
from chat_app.websocket.harnesses.planning.response_models     import CardBehavior, models_for_scenario
from chat_app.websocket.harnesses.reactions                    import REACTIONS
from chat_app.websocket.harnesses.registry                     import ChatTypeRejected, build_harness
from chat_app.websocket.tests.test_cooperative_planning        import CHECK_DONE, GET_INTRO, GET_REPLY_CHECK, PlanningScenarioChecks
from chat_app.websocket.harnesses.planning.prompts             import behavior_field, behavior_names, build_messages, combined_task, directive_for, intro_script, misheard_notes, recap_line

# This chat type's own words, the scenario most tests settle (the hotel guest's room), and its responses
STYLE    = NEGOTIATION_STYLE
SCENARIO = NEGOTIATION_SCENARIOS["en"]["hotel_room"]
MODELS   = models_for_scenario(SCENARIO.item_ids, SCENARIO.avatar_constraint_ids, behavior_names(STYLE))

# Where the shared planning harness looks its client up (patched there), and where it logs
HARNESS = "chat_app.websocket.harnesses.planning.harness"

# Where the signs of listening synthesize their sound, and the clip the stand-in returns
SYNTHESIZE_SOUNDS = "chat_app.websocket.harnesses.features.backchannels.cue.synthesize_sounds"
SOUNDS            = {"mm_hm": {"audio": "AAA=", "sample_rate": 24_000}}

# The intro's switch (patched to `()`, so each chat here starts at the task itself)
INTRO_SWITCH = "chat_app.websocket.harnesses.features.intro.flow.FEATURE_INTRO_CONDITIONS"

# A choice for each of the hotel room's items, in the card's order
SETTLED_CHOICES = (("new_room", "the room by the elevator"), ("move_time", "4 p.m."), ("compensation", "a free breakfast"))


# The plan with every item agreed: each one the avatar's idea, and the user's yes to it
def every_item_settled() -> PlanningState:
    state = initial_state(SCENARIO)
    for item, choice in SETTLED_CHOICES:
        suggest  = MODELS.spoken_turn.model_validate({"basis": "b", "avatar_changes": [{"op": "suggest", "item": item, "choice": choice}], "behavior": "none", "about": None, "message": "m"}).avatar_changes[0]
        agree    = MODELS.plan_update.model_validate({"basis": "b", "user_changes": [{"op": "agree", "item": item, "choice": choice}]}).user_changes[0]
        state, _ = apply_changes(state, [("avatar", suggest), ("user", agree)])
    return state


# ================================================================================
# The Chat Type
# ================================================================================
class ChatTypeTests(unittest.TestCase):
    # It is a chat type of its own, with the conditions and shared features every planning chat type has
    def test_it_is_a_chat_type_with_its_own_scenarios(self) -> None:
        harness = build_harness(SimpleNamespace(), "negotiation", None, None, "en-US")
        self.assertIsInstance(harness, NegotiationHarness)
        self.assertEqual((harness.variant, harness.condition, harness.scenario), ("hotel_room", "cues", SCENARIO))
        self.assertEqual((NegotiationHarness.CONDITIONS, NegotiationHarness.FEATURES), (CooperativePlanningHarness.CONDITIONS, CooperativePlanningHarness.FEATURES))
        self.assertEqual(list(harness.features), list(NegotiationHarness.FEATURES))

    # The two scenarios belong to it alone: a client that asks for one under the old chat type is refused
    def test_the_two_scenarios_left_cooperative_planning(self) -> None:
        self.assertEqual(NEGOTIATION_VARIANTS, ("hotel_room", "flight_rebooking"))
        self.assertFalse(set(NEGOTIATION_VARIANTS) & set(COOPERATIVE_VARIANTS))
        for variant in NEGOTIATION_VARIANTS:
            with self.subTest(variant), self.assertRaises(ChatTypeRejected): build_harness(SimpleNamespace(), "cooperative_planning", None, variant, "en-US")
        with self.assertRaises(ChatTypeRejected): build_harness(SimpleNamespace(), "negotiation", None, "dinner_party", "en-US")


# Its scenario files pass every planning chat type's checks, with its own words
class ScenarioFileTests(PlanningScenarioChecks, unittest.TestCase):
    SCENARIOS = NEGOTIATION_SCENARIOS
    STYLE     = NEGOTIATION_STYLE


# ================================================================================
# Its Own Words
# ================================================================================
class WordsTests(unittest.TestCase):
    # The instructions keep the plan's rules and word the rest for someone at work, not a friend
    def test_its_instructions_are_a_professionals(self) -> None:
        system = build_messages(combined_task(STYLE), STYLE, SCENARIO, initial_state(SCENARIO), [], None)[0]["content"]
        for kept in ("it goes on the card right away, so never ask them to confirm it", "words that sound like one of those ideas", "the whole\n  plan is read back to them"): self.assertIn(kept, system)
        self.assertIn("Talk like a polite, patient professional", system)
        for friendly in ("awesome", "Awesome", "friendly person"): self.assertNotIn(friendly, system)

    # Its reactions are shared ones with no hand (the card hides it) and none only a friend would show,
    # each in the prompt in its own words where it has them, and a reply can pick no other
    def test_its_reactions_leave_out_a_friends(self) -> None:
        reactions = NEGOTIATION_REACTIONS
        self.assertLessEqual(set(reactions), set(REACTIONS))
        self.assertLessEqual(set(NEGOTIATION_REACTION_WHEN), set(reactions))
        self.assertFalse({"giggle", "gasp", "love_it", "dreamy", "delighted", "laugh"} & set(reactions))
        self.assertEqual(behavior_names(STYLE), (*reactions, *get_args(CardBehavior)))
        for name in behavior_names(STYLE): self.assertIn(f"  - {name}: ", behavior_field(STYLE))
        self.assertIn(f"  - sympathetic: a soft, sad look, {NEGOTIATION_REACTION_WHEN['sympathetic']}.", behavior_field(STYLE))

        reply = {"basis": "b", "avatar_changes": [], "about": None, "message": "I see."}
        self.assertEqual(MODELS.spoken_turn.model_validate({**reply, "behavior": "sympathetic"}).behavior, "sympathetic")
        with self.assertRaises(ValidationError): MODELS.spoken_turn.model_validate({**reply, "behavior": "love_it"})

    # The card, the reveal, and the history carry this chat type's name, and the card's words address the user formally
    def test_the_card_the_reveal_and_the_history_carry_its_name(self) -> None:
        cards = {code: card_frame(STYLE, NEGOTIATION_SCENARIOS[language.content]["hotel_room"], initial_state(SCENARIO), language)["data"] for code, language in CHAT_LANGUAGES.items()}
        self.assertEqual({card["kind"] for card in cards.values()}, {"negotiation"})
        self.assertEqual(cards["en-US"]["labels"], {"card": "Your card", "constraints": "Only you know these:", "complete": "All settled"})
        self.assertEqual(cards["en-GB"]["labels"], cards["en-US"]["labels"])
        self.assertEqual((cards["de-DE"]["labels"]["card"], cards["de-DE"]["labels"]["constraints"]), ("Ihre Karte", "Nur Sie wissen Folgendes:"))
        self.assertEqual((cards["el-GR"]["labels"]["card"], cards["el-GR"]["labels"]["constraints"]), ("Η κάρτα σας", "Μόνο εσείς ξέρετε τα εξής:"))

        self.assertEqual(planning_reveal(STYLE, SCENARIO, initial_state(SCENARIO))["kind"], "negotiation")
        self.assertEqual(planning_history(STYLE, SCENARIO, initial_state(SCENARIO))["kind"], "negotiation")

    # The read-back confirms the plan and asks what they would change, so a "no" approves it, as in every planning chat
    def test_the_read_back_confirms_the_plan(self) -> None:
        settled = every_item_settled()
        self.assertEqual(recap_line(STYLE, SCENARIO, settled, "en"), "So, to confirm: the room by the elevator, 4 p.m., and a free breakfast. Is there anything you would like to change?")
        self.assertEqual(recap_line(STYLE, SCENARIO, settled, "de"), "Ich fasse zusammen: the room by the elevator, 4 p.m. und a free breakfast. Möchten Sie noch etwas ändern?")
        self.assertEqual(recap_line(STYLE, SCENARIO, settled, "el"), "Συνοψίζω: the room by the elevator, 4 p.m. και a free breakfast. Θα θέλατε να αλλάξετε κάτι;")

    # The intro says how this task works, a quiet user is asked about the first open item, and the reply
    # check's notes say what is being worked out
    def test_the_intro_the_nudge_and_the_checks_notes_are_its_own(self) -> None:
        script = intro_script(STYLE, SCENARIO, "en")
        self.assertEqual((script.about, script.start), (SCENARIO.intro, SCENARIO.start_line))
        self.assertIn("Tell me what you need, and I'll tell you what I can do.", script.rules)

        state  = initial_state(SCENARIO)
        system = build_messages(combined_task(STYLE), STYLE, SCENARIO, state, [], directive_for(state, nudge=True))[0]["content"]
        self.assertIn("ask what they would like to do about this item: new room.", system)

        self.assertIn("They are working out a fix for a hotel guest's room complaints, choosing: new room, move time, compensation.", misheard_notes(STYLE, SCENARIO, state))
        self.assertIn("The user is a customer sorting out a problem", STYLE.turn_end_notes)


# ================================================================================
# A Chat Through the Harness
# ================================================================================
class HarnessTests(unittest.IsolatedAsyncioTestCase):
    # A negotiation chat without cues or the intro, the connection it sends to, and the stand-in its one call reaches
    def make(self, combined: object) -> tuple[NegotiationHarness, SimpleNamespace, SimpleNamespace]:
        consumer = SimpleNamespace(send_json=AsyncMock(), request_harness_turn=Mock(return_value=Mock()), streaming_active=True, use_backend_TTS=False)
        api      = SimpleNamespace(combined=AsyncMock(side_effect=combined) if isinstance(combined, Exception) else AsyncMock(return_value=combined))
        for target, value in ((f"{HARNESS}.get_planning_api", Mock(return_value=api)), (f"{HARNESS}.PLANNING_PIPELINE", "single_call"), (SYNTHESIZE_SOUNDS, AsyncMock(return_value=SOUNDS)), (INTRO_SWITCH, ())):
            started = patch(target, value)
            started.start()
            self.addCleanup(started.stop)
        return build_harness(consumer, "negotiation", "no_cues", None, "en-US"), consumer, api

    # One reply attempt after the avatar's opening line
    def attempt(self, text: str) -> TurnAttempt:
        return TurnAttempt(context=[("assistant", SCENARIO.opening_line, 0.0), ("user", text, 0.0)], user_text=text, trigger="automatic", publish_mood=AsyncMock(), publish_plan=AsyncMock())

    # The participant's card goes out under this chat type's name, and each call gets its words
    async def test_a_chat_shows_its_card_and_hands_its_words_to_each_call(self) -> None:
        reply = MODELS.combined_turn.model_validate({
            "basis": "b", "behavior": "sympathetic", "about": "new_room", "message": "I'm sorry to hear that. I can offer you another room.",
            "user_changes"   : [{"op": "note_preference", "kind": "avoid", "text": "street noise"}],
            "avatar_changes" : [{"op": "suggest", "item": "new_room", "choice": "the room by the elevator"}],
        })
        harness, consumer, api = self.make(reply)
        await harness.start()
        card = consumer.send_json.await_args.args[0]
        self.assertEqual((card["type"], card["data"]["kind"], card["data"]["title"]), ("task_card", "negotiation", SCENARIO.title))

        with self.assertLogs(HARNESS, level="INFO"): outcome = await harness.generate(self.attempt("My room is far too noisy."))
        self.assertIs(api.combined.await_args.args[0].style, STYLE)
        self.assertEqual((outcome.message, outcome.behavior, outcome.task_snapshot["kind"]), (reply.message, "sympathetic", "negotiation"))
        self.assertEqual(harness.reveal_view()["kind"], "negotiation")

    # A call that fails every attempt gets this chat type's own scripted line, and the plan stays as it was
    async def test_a_failed_call_says_its_own_line(self) -> None:
        harness, _, _ = self.make(PlanningAPIError("down"))
        with self.assertLogs(HARNESS, level="ERROR"): outcome = await harness.generate(self.attempt("My room is far too noisy."))
        self.assertEqual((outcome.message, outcome.state), (MSG_SAY_AGAIN["en"], initial_state(SCENARIO)))
        self.assertEqual(MSG_SAY_AGAIN["en"], "I'm sorry, could you say that again?")


# ================================================================================
# The Avatar's Props
# ================================================================================
# Where the harness looks up which prop an avatar drawn with both works at (patched there, so no test
# here depends on the one it names)
PROP = "chat_app.websocket.harnesses.negotiation.harness.NEGOTIATION_PROP"

# Parts of either prop's plans: the look back at the user, and the small nod as a choice is entered
AT_USER = {"on": "user", "hold_ms": 1_500}
NOD     = {"name": "Nod", "strength": 0.3}

# The laptop's: its lid open and the avatar turned to it, half shut, and half shut into a reply
AT_WORK   = {"prop": {"raise": 1}, "gaze": {"on": "laptop"}}
HALF      = {"raise": NEGOTIATION_LAPTOP_REST_RAISE}
HALF_SHUT = {"start_on": "reply_audio", "wait_ms": 1_600, "prop": HALF}

# The screens': closing a moment into a reply, and the right one opening as a reply is worked out
CLOSE      = {"start_on": "reply_audio", "wait_ms": 1_600, "prop": {"hold": None}}
OPEN_RIGHT = {"hold": "hologram", "screens": "right"}

# A reply that offers another room, with one behavior
def offer(behavior: str) -> object:
    return MODELS.combined_turn.model_validate({"basis": "b", "behavior": behavior, "about": "new_room", "message": "I can offer you another room.", "user_changes": [], "avatar_changes": []})

# The plan with the avatar's room on the table, and the reply to the user's yes to it
def room_offered() -> PlanningState:
    suggest  = MODELS.spoken_turn.model_validate({"basis": "b", "avatar_changes": [{"op": "suggest", "item": "new_room", "choice": "the room by the elevator"}], "behavior": "none", "about": None, "message": "m"}).avatar_changes[0]
    state, _ = apply_changes(initial_state(SCENARIO), [("avatar", suggest)])
    return state

def room_agreed(behavior: str) -> object:
    agree = [{"op": "agree", "item": "new_room", "choice": "the room by the elevator"}]
    return MODELS.combined_turn.model_validate({"basis": "b", "behavior": behavior, "about": "new_room", "message": "Wonderful, I'll move you there.", "user_changes": agree, "avatar_changes": []})

# Whether a plan step moves the prop, or looks at it (a plan here looks nowhere else but the user)
def uses_prop(step: dict[str, object]) -> bool:
    gaze = step.get("gaze")
    return ("prop" in step) or (isinstance(gaze, dict) and (gaze["on"] != "user"))


# A negotiation chat with one of the avatar's props, as each prop's tests below build and run it
class PropChat:
    PROP_NAME : str  # The prop the chat type's setting names for these tests

    # A negotiation chat for one avatar, the connection it sends to, and the reply its one call gives
    def make(
        self,
        avatar    : str,                  # The avatar the client shows
        condition : str        = "cues",  # The chat's condition
        reply     : object     = None,    # What the one planning call returns
        intro     : bool       = False,   # The chat opens with the intro
        prop      : str | None = None,    # The prop the setting names (None: these tests' own)
    ) -> tuple[NegotiationHarness, SimpleNamespace]:
        consumer = SimpleNamespace(send_json=AsyncMock(), request_harness_turn=Mock(return_value=Mock()), streaming_active=True, use_backend_TTS=False)
        api      = SimpleNamespace(combined=AsyncMock(return_value=reply))
        check    = SimpleNamespace(check=AsyncMock(return_value=CHECK_DONE))
        for target, value in ((f"{HARNESS}.get_planning_api", Mock(return_value=api)), (f"{HARNESS}.PLANNING_PIPELINE", "single_call"), (SYNTHESIZE_SOUNDS, AsyncMock(return_value=SOUNDS)),
                              (GET_REPLY_CHECK, Mock(return_value=check)), (INTRO_SWITCH, ("cues", "no_cues") if intro else ()), (PROP, prop or self.PROP_NAME)):
            started = patch(target, value)
            started.start()
            self.addCleanup(started.stop)
        harness = build_harness(consumer, "negotiation", condition, None, "en-US", avatar=avatar)
        self.addCleanup(harness.stop)
        return harness, consumer

    # One turn: the steps of the plan published while the reply is worked out, and of the reply's own plan
    async def turn(self, harness: NegotiationHarness) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
        attempt = TurnAttempt(context=[("assistant", SCENARIO.opening_line, 0.0), ("user", "My room is far too noisy.", 0.0)], user_text="My room is far too noisy.", trigger="automatic", publish_mood=AsyncMock(), publish_plan=AsyncMock())
        with self.assertLogs(HARNESS, level="INFO"): outcome = await harness.generate(attempt)
        return attempt.publish_plan.await_args.args[0]["steps"], outcome.avatar_plan["steps"]

    # The plans a connection was sent, by their ids
    def sent_plans(self, consumer: SimpleNamespace) -> dict[str, list[dict[str, object]]]:
        return {call.args[0]["data"]["id"]: call.args[0]["data"]["steps"] for call in consumer.send_json.await_args_list if call.args[0]["type"] == "avatar_plan"}


# --------------------------------------------------------------------------------
# The Laptop
# --------------------------------------------------------------------------------
class LaptopTests(PropChat, unittest.IsolatedAsyncioTestCase):
    PROP_NAME = "laptop"

    # An avatar drawn with the laptop and the screens works at the one the setting names, and any other
    # avatar holds the card every planning chat type has (both are this chat type's alone, so the same
    # avatar holds a card in cooperative planning)
    def test_the_setting_and_the_avatar_shown_decide_the_prop(self) -> None:
        for prop, plans, held in (("laptop", LaptopPlans, "laptop"), ("hologram", ScreenPlans, None)):
            with_prop, _ = self.make("robot", prop=prop)
            self.assertIsInstance(with_prop.plans, plans)
            self.assertEqual((with_prop.props.held, any(isinstance(cue, ItemGlance) for cue in with_prop.cues)), (held, False))

            for avatar in ("smiley", "smiley-brows", "qt", ""):
                with_card, _ = self.make(avatar, prop=prop)
                self.assertIsInstance(with_card.plans, CardPlans, avatar)
                self.assertEqual((with_card.props.held, any(isinstance(cue, ItemGlance) for cue in with_card.cues)), ("card", True))
        self.assertIsInstance(build_harness(SimpleNamespace(), "cooperative_planning", None, None, "en-US", avatar="robot").plans, CardPlans)

    # In use: the laptop comes out as the chat starts, its lid half shut. While the reply is worked out
    # the lid opens as the avatar turns to it (in one step, so the reply's plan can't drop the look). As
    # its voice starts it looks back at the user with the reply's reaction, and the lid goes back to half
    # a moment in
    async def test_the_lid_opens_while_it_thinks_and_half_shuts_into_its_reply(self) -> None:
        harness, consumer = self.make("robot", reply=offer("sympathetic"))
        await harness.start()
        self.assertEqual(self.sent_plans(consumer)["start"], [{"prop": {"hold": "laptop", **HALF}, "state": "idle"}])

        thinking, reply = await self.turn(harness)
        self.assertEqual(thinking, [{"state": "thinking", **AT_WORK}])
        self.assertEqual(reply,    [{"start_on": "reply_audio", "state": "idle", "gaze": AT_USER, **REACTIONS["sympathetic"].actions, "ms": 0}, HALF_SHUT])
        self.assertTrue(0 < NEGOTIATION_LAPTOP_REST_RAISE < 1)

    # The exchange settled an item: the avatar is still at its open laptop as the voice starts and nods,
    # then looks up with the reply's reaction, and the lid goes back to half later than in other replies
    async def test_a_settled_item_is_typed_in(self) -> None:
        harness, _    = self.make("robot", reply=room_agreed("smile"))
        harness.state = room_offered()
        _, reply      = await self.turn(harness)
        self.assertEqual(reply, [
            {"start_on": "reply_audio", "state": "idle", **AT_WORK, "ms": 0},
            {"start_on": "reply_audio", "wait_ms":   500, "move": NOD, "ms": 0},
            {"start_on": "reply_audio", "wait_ms": 1_300, "gaze": AT_USER, **REACTIONS["smile"].actions, "ms": 0},
            {"start_on": "reply_audio", "wait_ms": 2_000, "prop": HALF},
        ])

    # The reply brings up one of the avatar's limits: it keeps reading its laptop as it starts to speak,
    # then looks up. A reply says so by its behavior, or by mentioning a constraint of the avatar's (then
    # with its own reaction)
    async def test_a_limit_is_read_off_the_laptop_first(self) -> None:
        harness, _ = self.make("robot", reply=offer("check_card"))
        _, reply   = await self.turn(harness)
        self.assertEqual(reply, [{"start_on": "reply_audio", "state": "idle", "ms": 0}, {"start_on": "reply_audio", "wait_ms": 900, "gaze": AT_USER, "ms": 0}, HALF_SHUT])

        reveal     = [{"op": "reveal", "constraint": SCENARIO.avatar_constraint_ids[0]}]
        mentioned  = MODELS.combined_turn.model_validate({"basis": "b", "behavior": "sorry", "about": None, "message": "I'm afraid I can't do that.", "user_changes": [], "avatar_changes": reveal})
        harness, _ = self.make("robot", reply=mentioned)
        _, reply   = await self.turn(harness)
        self.assertEqual(reply, [{"start_on": "reply_audio", "state": "idle", "ms": 0}, {"start_on": "reply_audio", "wait_ms": 900, "gaze": AT_USER, **REACTIONS["sorry"].actions, "ms": 0}, HALF_SHUT])

    # Shown and never used (where a chat without cues starts): the laptop comes out open as the chat
    # starts and stays that way. Nothing opens it, shuts it, or looks at it: a settled item is not typed
    # in, and a limit is not read
    async def test_a_shown_laptop_stays_open_and_is_never_looked_at(self) -> None:
        for reply, state in ((offer("check_card"), initial_state(SCENARIO)), (room_agreed("smile"), room_offered())):
            harness, consumer = self.make("robot", "no_cues", reply=reply)
            harness.state     = replace(state, intro=None)
            self.assertEqual(harness.prop_level, "shown")
            await harness.start()
            thinking, spoken = await self.turn(harness)
            self.assertEqual(self.sent_plans(consumer)["start"], [{"prop": {"hold": "laptop", "raise": 1}, "state": "idle"}])
            self.assertEqual((thinking, spoken), ([{"state": "thinking"}], [{"start_on": "reply_audio", "state": "idle"}]))

        # With cues, its eyes go up and aside while it thinks, away from the laptop, and no step is left empty
        harness, _ = self.make("robot", reply=room_agreed("smile"))
        harness.state, harness.props.level = room_offered(), "shown"
        thinking, spoken = await self.turn(harness)
        self.assertEqual(thinking, [{"state": "thinking", "gaze": NEGOTIATION_THINKING_LOOK}])
        self.assertEqual(spoken,   [{"start_on": "reply_audio", "state": "idle", "gaze": AT_USER, **REACTIONS["smile"].actions, "ms": 0}])

    # With no prop, no laptop ever comes out: with cues the avatar still looks aside and reacts, and
    # without them each plan is cut down to its state
    async def test_with_no_prop_no_laptop_comes_out(self) -> None:
        for condition, thought, spoken in (
            ("cues",    [{"state": "thinking", "gaze": NEGOTIATION_THINKING_LOOK}], [{"start_on": "reply_audio", "state": "idle", "gaze": AT_USER, **REACTIONS["smile"].actions, "ms": 0}]),
            ("no_cues", [{"state": "thinking"}],                                    [{"start_on": "reply_audio", "state": "idle"}]),
        ):
            with self.subTest(condition):
                harness, consumer = self.make("robot", condition, reply=room_agreed("smile"))
                harness.state, harness.props.level = room_offered(), "none"
                await harness.start()
                thinking, reply = await self.turn(harness)
                self.assertEqual((self.sent_plans(consumer)["start"], thinking, reply), ([{"state": "idle"}], thought, spoken))
                self.assertFalse(any(uses_prop(step) for steps in (*self.sent_plans(consumer).values(), thinking, reply) for step in steps))

    # A cancelled reply half shuts the lid at once, with the eyes let go, while the laptop is in use. Out
    # of use the laptop stays as it is: only the eyes are let go, with cues, and nothing at all is sent
    # without them
    async def test_a_cancelled_reply_half_shuts_the_lid(self) -> None:
        sent = {}
        for condition, level in (("cues", "used"), ("cues", "shown"), ("cues", "none"), ("no_cues", "used"), ("no_cues", "shown"), ("no_cues", "none")):
            harness, consumer   = self.make("robot", condition)
            harness.props.level = level
            harness.on_reply_cancelled(TurnAttempt(context=[], user_text="Soup?", trigger="automatic", publish_mood=AsyncMock(), publish_plan=AsyncMock()), saved=False)
            await asyncio.sleep(0)
            sent[(condition, level)] = self.sent_plans(consumer).get("t0-listen")
        self.assertEqual(sent, {
            ("cues",    "used")  : [{"prop": HALF, "gaze": "release"}],
            ("cues",    "shown") : [{"gaze": "release"}],
            ("cues",    "none")  : [{"gaze": "release"}],
            ("no_cues", "used")  : [{"prop": HALF, "gaze": "release"}],
            ("no_cues", "shown") : None,
            ("no_cues", "none")  : None,
        })

    # A level set partway through a chat takes the laptop to where that level rests: open while it is only
    # shown, its lid half shut in use, and away for none (the eyes come off a laptop that was in use)
    async def test_a_level_set_partway_moves_the_lid_to_where_it_rests(self) -> None:
        harness, consumer = self.make("robot")
        await harness.start()
        for level in ("shown", "used", "none", "shown", "none", "used"): harness.props.level = level
        await asyncio.sleep(0)
        changes = [call.args[0]["data"]["steps"] for call in consumer.send_json.await_args_list if call.args[0]["data"].get("id", "").startswith("t0-prop-")]
        self.assertEqual(changes, [
            [{"prop": {"raise": 1}, "gaze": "release"}],
            [{"prop": HALF}],
            [{"prop": {"hold": None}, "gaze": "release"}],
            [{"prop": {"hold": "laptop", "raise": 1}}],
            [{"prop": {"hold": None}}],
            [{"prop": {"hold": "laptop", **HALF}}],
        ])

    # The intro's "how it works" line opens the lid as it says the avatar has things of its own, with one
    # look at the laptop, and half shuts it as the line ends. With the laptop out of use, the line is said
    # like any other
    async def test_the_intros_how_it_works_line_opens_the_laptop(self) -> None:
        explained = {}
        for level in ("used", "shown"):
            harness, _          = self.make("robot", intro=True)
            harness.props.level = level
            reading             = SimpleNamespace(read=AsyncMock(return_value=IntroReading(basis="New to it.", knows_task=False, next_step="explain", answer=None)))
            with patch(GET_INTRO, Mock(return_value=reading)):
                opening = await harness.generate(TurnAttempt(context=[], user_text="", trigger="harness", publish_mood=AsyncMock(), publish_plan=AsyncMock()))
                harness.on_reply_saved(opening)
                line = await harness.generate(TurnAttempt(context=[("assistant", opening.message, 0.0), ("user", "No, never.", 0.0)], user_text="No, never.", trigger="automatic", publish_mood=AsyncMock(), publish_plan=AsyncMock()))
            self.assertEqual(line.state.intro, IntroState(stage="ready_check", knew_task=False, explained=True))
            explained[level] = line.avatar_plan["steps"]

        self.assertEqual(explained["used"], [
            {"start_on": "reply_audio", "state": "idle", "gaze": {"on": "user"}, "ms": 0},
            {"start_on": "reply_audio", "wait_ms":   700, "prop": {"raise": 1}, "gaze": {"on": "laptop", "hold_ms": 900}, "ms": 0},
            {"start_on": "reply_audio", "wait_ms": 1_900, "gaze": AT_USER, "ms": 0},
            {"start_on": "reply_end",   "wait_ms":  -300, "prop": HALF},
        ])
        self.assertEqual(explained["shown"], [{"start_on": "reply_audio", "state": "idle", "gaze": AT_USER, "ms": 0}])

    # Choices settled after their reply went out are typed in right away, with the same nod and look up
    def test_a_choice_settled_later_is_typed_in_right_away(self) -> None:
        self.assertEqual(LaptopPlans().writing(4, ["new_room"]), {"id": "t4-write", "turn": 4, "steps": [
            {**AT_WORK, "ms": 500},
            {"move": NOD, "ms": 800},
            {"gaze": AT_USER, "ms": 700},
            {"prop": HALF},
        ]})


# --------------------------------------------------------------------------------
# The Hologram Screens
# --------------------------------------------------------------------------------
class ScreenTests(PropChat, unittest.IsolatedAsyncioTestCase):
    PROP_NAME = "hologram"

    # In use: nothing is picked up as the chat starts. While the reply is worked out the right screen
    # opens as the avatar turns to it, then the left one too, and it goes from one to the other. As its
    # voice starts it looks back at the user with the reply's reaction, and the screens close a moment in
    async def test_the_screens_open_while_it_thinks_and_close_into_its_reply(self) -> None:
        harness, consumer = self.make("robot", reply=offer("sympathetic"))
        await harness.start()
        self.assertEqual(self.sent_plans(consumer)["start"], [{"state": "idle"}])

        thinking, reply = await self.turn(harness)
        self.assertEqual(thinking[0], {"state": "thinking", "prop": OPEN_RIGHT, "gaze": {"on": "hologram_right"}, "ms": NEGOTIATION_SCREEN_STAYS_MS[0]})
        self.assertEqual(thinking[1], {"prop": {"hold": "hologram", "screens": "both"}, "gaze": {"on": "hologram_left"}, "ms": NEGOTIATION_SCREEN_STAYS_MS[1]})
        self.assertEqual([(step["gaze"]["on"], step["ms"]) for step in thinking[2:]], list(zip(("hologram_right", "hologram_left") * 2, NEGOTIATION_SCREEN_STAYS_MS[2:])))
        self.assertEqual(reply, [{"start_on": "reply_audio", "state": "idle", "gaze": AT_USER, **REACTIONS["sympathetic"].actions, "ms": 0}, CLOSE])

    # A reaction that moves the eyes itself keeps its own length, and the look back and the close come
    # after it
    async def test_a_reaction_that_looks_away_comes_before_the_look_back(self) -> None:
        harness, _ = self.make("robot", reply=offer("ponder"))
        _, reply   = await self.turn(harness)
        self.assertEqual(reply, [{"start_on": "reply_audio", "state": "idle", "gaze": "release", **REACTIONS["ponder"].actions}, {"gaze": AT_USER, "ms": 0}, CLOSE])

    # The exchange settled an item: as the voice starts the booking opens and the avatar turns to it and
    # nods, then looks up with the reply's reaction, and the screens close later than in other replies
    async def test_a_settled_item_is_entered_on_the_booking(self) -> None:
        harness, _    = self.make("robot", reply=room_agreed("smile"))
        harness.state = room_offered()
        _, reply      = await self.turn(harness)
        self.assertEqual(reply, [
            {"start_on": "reply_audio", "state": "idle", "prop": {"hold": "hologram", "screens": "both"}, "gaze": {"on": "hologram_left"}, "ms": 0},
            {"start_on": "reply_audio", "wait_ms":   500, "move": NOD, "ms": 0},
            {"start_on": "reply_audio", "wait_ms": 1_300, "gaze": AT_USER, **REACTIONS["smile"].actions, "ms": 0},
            {"start_on": "reply_audio", "wait_ms": 2_000, "prop": {"hold": None}},
        ])

    # The reply brings up one of the avatar's limits: it keeps reading its screen as it starts to speak,
    # then looks up. A reply says so by its behavior, or by mentioning a constraint of the avatar's (then
    # with its own reaction)
    async def test_a_limit_is_read_off_the_screen_first(self) -> None:
        harness, _ = self.make("robot", reply=offer("check_card"))
        _, reply   = await self.turn(harness)
        self.assertEqual(reply, [{"start_on": "reply_audio", "state": "idle", "ms": 0}, {"start_on": "reply_audio", "wait_ms": 900, "gaze": AT_USER, "ms": 0}, CLOSE])

        reveal     = [{"op": "reveal", "constraint": SCENARIO.avatar_constraint_ids[0]}]
        mentioned  = MODELS.combined_turn.model_validate({"basis": "b", "behavior": "sorry", "about": None, "message": "I'm afraid I can't do that.", "user_changes": [], "avatar_changes": reveal})
        harness, _ = self.make("robot", reply=mentioned)
        _, reply   = await self.turn(harness)
        self.assertEqual(reply, [{"start_on": "reply_audio", "state": "idle", "ms": 0}, {"start_on": "reply_audio", "wait_ms": 900, "gaze": AT_USER, **REACTIONS["sorry"].actions, "ms": 0}, CLOSE])

        # An avatar with the card reads it only when its behavior says so: the same reply looks up at once
        harness, _ = self.make("smiley", reply=mentioned)
        _, reply   = await self.turn(harness)
        self.assertEqual((reply[0]["start_on"], reply[0]["prop"], reply[0]["gaze"]["on"]), ("reply_audio", {"raise": 0}, "user"))

    # Shown and never used (where a chat without cues starts): the right screen still opens while it
    # thinks and closes into the reply, and nothing looks at it. A settled item is not entered, and a
    # limit is not read
    async def test_a_shown_screen_opens_and_is_never_looked_at(self) -> None:
        for reply, state in ((offer("check_card"), initial_state(SCENARIO)), (room_agreed("smile"), room_offered())):
            harness, consumer = self.make("robot", "no_cues", reply=reply)
            harness.state     = replace(state, intro=None)
            self.assertEqual(harness.prop_level, "shown")
            await harness.start()
            thinking, spoken = await self.turn(harness)
            self.assertEqual(self.sent_plans(consumer)["start"], [{"state": "idle"}])
            self.assertEqual(thinking, [{"state": "thinking", "prop": OPEN_RIGHT}])
            self.assertEqual(spoken,   [{"start_on": "reply_audio", "state": "idle", "ms": 0}, CLOSE])

        # With cues, its eyes go up and aside while it thinks, away from the screen that opens
        harness, _ = self.make("robot", reply=room_agreed("smile"))
        harness.state, harness.props.level = room_offered(), "shown"
        thinking, spoken = await self.turn(harness)
        self.assertEqual(thinking, [{"state": "thinking", "prop": OPEN_RIGHT, "gaze": NEGOTIATION_THINKING_LOOK}])
        self.assertEqual(spoken,   [{"start_on": "reply_audio", "state": "idle", "gaze": AT_USER, **REACTIONS["smile"].actions, "ms": 0}, CLOSE])
        self.assertLess(NEGOTIATION_THINKING_LOOK["offset"][0], 0)

    # With no prop, no screen ever comes out: with cues the avatar still looks aside and reacts, and
    # without them each plan is cut down to its state
    async def test_with_no_prop_no_screen_comes_out(self) -> None:
        for condition, thought, spoken in (
            ("cues",    [{"state": "thinking", "gaze": NEGOTIATION_THINKING_LOOK}], {"start_on": "reply_audio", "state": "idle", "gaze": AT_USER, **REACTIONS["smile"].actions, "ms": 0}),
            ("no_cues", [{"state": "thinking"}],                                    {"start_on": "reply_audio", "state": "idle"}),
        ):
            with self.subTest(condition):
                harness, consumer = self.make("robot", condition, reply=room_agreed("smile"))
                harness.state, harness.props.level = room_offered(), "none"
                await harness.start()
                thinking, reply = await self.turn(harness)
                self.assertEqual((thinking, reply[0]), (thought, spoken))
                self.assertFalse(any(uses_prop(step) for steps in (*self.sent_plans(consumer).values(), thinking, reply) for step in steps))

    # A cancelled reply closes the screens at once: with the eyes let go while the cues are on or the
    # screens are in use, the screen alone while it is only shown, and nothing at all with no cues and no
    # prop
    async def test_a_cancelled_reply_closes_the_screens(self) -> None:
        sent = {}
        for condition, level in (("cues", "used"), ("cues", "none"), ("no_cues", "used"), ("no_cues", "shown"), ("no_cues", "none")):
            harness, consumer   = self.make("robot", condition)
            harness.props.level = level
            harness.on_reply_cancelled(TurnAttempt(context=[], user_text="Soup?", trigger="automatic", publish_mood=AsyncMock(), publish_plan=AsyncMock()), saved=False)
            await asyncio.sleep(0)
            sent[(condition, level)] = self.sent_plans(consumer).get("t0-listen")
        self.assertEqual(sent, {
            ("cues",    "used")  : [{"prop": {"hold": None}, "gaze": "release"}],
            ("cues",    "none")  : [{"gaze": "release"}],
            ("no_cues", "used")  : [{"prop": {"hold": None}, "gaze": "release"}],
            ("no_cues", "shown") : [{"prop": {"hold": None}}],
            ("no_cues", "none")  : None,
        })

    # A level set partway through a chat closes an open screen, and has nothing to bring back out
    async def test_a_level_set_partway_closes_the_screens(self) -> None:
        harness, consumer = self.make("robot")
        await harness.start()
        for level in ("shown", "none", "used"): harness.props.level = level
        await asyncio.sleep(0)
        plans = self.sent_plans(consumer)
        self.assertEqual((plans["t0-prop-shown"], plans["t0-prop-none"]), ([{"prop": {"raise": 0}, "gaze": "release"}], [{"prop": {"hold": None}}]))
        self.assertNotIn("t0-prop-used", plans)

    # The intro's "how it works" line shows both screens as it says the avatar has things of its own, with
    # one look at them, and closes them as the line ends. Its other lines only react
    async def test_the_intros_how_it_works_line_shows_both_screens(self) -> None:
        harness, _ = self.make("robot", intro=True)
        reading    = SimpleNamespace(read=AsyncMock(return_value=IntroReading(basis="New to it.", knows_task=False, next_step="explain", answer=None)))
        with patch(GET_INTRO, Mock(return_value=reading)):
            opening = await harness.generate(TurnAttempt(context=[], user_text="", trigger="harness", publish_mood=AsyncMock(), publish_plan=AsyncMock()))
            harness.on_reply_saved(opening)
            explained = await harness.generate(TurnAttempt(context=[("assistant", opening.message, 0.0), ("user", "No, never.", 0.0)], user_text="No, never.", trigger="automatic", publish_mood=AsyncMock(), publish_plan=AsyncMock()))

        self.assertEqual(opening.avatar_plan["steps"], [{"start_on": "reply_audio", "state": "idle", "gaze": AT_USER, **REACTIONS["smile"].actions, "ms": 0}])
        self.assertEqual(explained.state.intro, IntroState(stage="ready_check", knew_task=False, explained=True))
        self.assertEqual(explained.avatar_plan["steps"], [
            {"start_on": "reply_audio", "state": "idle", "gaze": {"on": "user"}, "ms": 0},
            {"start_on": "reply_audio", "wait_ms":   700, "prop": {"hold": "hologram"}, "gaze": {"on": "hologram_right", "hold_ms": 900}, "ms": 0},
            {"start_on": "reply_audio", "wait_ms": 1_900, "gaze": AT_USER, "ms": 0},
            {"start_on": "reply_end",   "wait_ms":  -300, "prop": {"hold": None}},
        ])

    # Choices settled after their reply went out are entered right away, with the same nod and look up
    def test_a_choice_settled_later_is_entered_right_away(self) -> None:
        self.assertEqual(ScreenPlans().writing(4, ["new_room"]), {"id": "t4-write", "turn": 4, "steps": [
            {"prop": {"hold": "hologram", "screens": "both"}, "gaze": {"on": "hologram_left"}, "ms": 500},
            {"move": NOD, "ms": 800},
            {"gaze": AT_USER, "ms": 700},
            {"prop": {"hold": None}},
        ]})
