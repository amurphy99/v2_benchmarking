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
carries them. The LLM client is replaced with a stand-in.

"""
from types         import SimpleNamespace
from typing        import get_args
from unittest.mock import AsyncMock, Mock, patch

import unittest

from pydantic import ValidationError

# From this project
from chat_app.websocket.harnesses.base                         import TurnAttempt
from chat_app.websocket.harnesses.cooperative_planning.harness import COOPERATIVE_VARIANTS, CooperativePlanningHarness
from chat_app.websocket.harnesses.languages                    import CHAT_LANGUAGES
from chat_app.websocket.harnesses.negotiation.harness          import NEGOTIATION_SCENARIOS, NEGOTIATION_VARIANTS, NegotiationHarness
from chat_app.websocket.harnesses.negotiation.prompts          import MSG_SAY_AGAIN, NEGOTIATION_REACTION_WHEN, NEGOTIATION_REACTIONS, NEGOTIATION_STYLE
from chat_app.websocket.harnesses.planning.plan_state          import PlanningState, apply_changes, card_frame, initial_state, planning_history, planning_reveal
from chat_app.websocket.harnesses.planning.planning_api        import PlanningAPIError
from chat_app.websocket.harnesses.planning.response_models     import CardBehavior, models_for_scenario
from chat_app.websocket.harnesses.reactions                    import REACTIONS
from chat_app.websocket.harnesses.registry                     import ChatTypeRejected, build_harness
from chat_app.websocket.tests.test_cooperative_planning        import PlanningScenarioChecks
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
