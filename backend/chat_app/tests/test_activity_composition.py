"""Pure regressions for shared-state reuse, text values, and immutable previews."""
from copy import deepcopy
import unittest

from chat_app.services.activity_services.composition import compose_activity
from chat_app.services.activity_services.schema import StateDefinition


def published_binding(key="main_topic", instruction_id=1, **changes):
    """Build a published topic template, separate from either activity's chosen values."""
    spec = StateDefinition(goals=[{"id": "detail", "description": "Shares a detail about {{topic}}", "actor": "user"}]).model_dump()
    binding = {"key": key, "instruction_id": instruction_id, "enabled": True, "variable_values": {}, "published_revision": 2,
        "publication": {"name": key, "description": "Shared state", "source_instructions": "Ask about {{topic}}.",
                        "source_spec": spec, "variable_values": {"topic": "a favorite place"}}}
    binding.update(changes)
    return binding


class ActivityCompositionTests(unittest.TestCase):
    def test_two_week1_activities_reuse_five_states_with_independent_values(self):
        bindings = [published_binding(key, index + 1) for index, key in enumerate(
            ("start_conversation", "callback", "main_topic", "something_fun", "close_activity"))]
        original = deepcopy(bindings)
        day1 = compose_activity(bindings, {"topic": "where you grew up"})
        day2 = compose_activity(bindings, {"topic": "places you love to visit"})
        self.assertEqual([row["instruction_id"] for row in day1], [row["instruction_id"] for row in day2])
        self.assertTrue(all("where you grew up" in row["instructions"] for row in day1))
        self.assertTrue(all("places you love to visit" in row["instructions"] for row in day2))
        self.assertIn("where you grew up", day1[2]["spec"]["goals"][0]["description"])
        self.assertEqual(bindings, original)

    def test_override_precedence_is_per_activity_and_per_binding(self):
        binding = published_binding(variable_values={"topic": "gardening"})
        binding["publication"]["variable_values"] = {"topic": "music"}
        self.assertEqual(compose_activity([binding], {"topic": "travel"})[0]["instructions"], "Ask about gardening.")
        binding["variable_values"] = {}
        self.assertEqual(compose_activity([binding], {"topic": "travel"})[0]["instructions"], "Ask about travel.")
        self.assertEqual(compose_activity([binding], {})[0]["instructions"], "Ask about music.")

    def test_disabled_callback_is_omitted_without_renumbering_progress_keys(self):
        bindings = [published_binding("greeting"), published_binding("callback", enabled=False, published_revision=0), published_binding("topic")]
        rows = compose_activity(bindings, {})
        self.assertEqual([(row["name"], row["instruction_order"]) for row in rows], [("greeting", 1), ("topic", 2)])

    def test_unpublished_enabled_state_and_empty_activity_are_rejected(self):
        for bindings in ([], [published_binding(published_revision=0)], [published_binding(enabled=False)]):
            with self.subTest(bindings=bindings), self.assertRaises(ValueError):
                compose_activity(bindings, {})

    def test_unique_keys_keep_reused_templates_independent(self):
        first = published_binding("topic_first", variable_values={"topic": "music"})
        second = published_binding("topic_second", variable_values={"topic": "food"})
        rows = compose_activity([first, second], {})
        self.assertEqual([row["instructions"] for row in rows], ["Ask about music.", "Ask about food."])
        self.assertEqual(rows[0]["instruction_id"], rows[1]["instruction_id"])
        with self.assertRaises(ValueError):
            compose_activity([first, first], {})

    def test_unknown_activity_values_and_invalid_types_are_rejected(self):
        for values in ({"unrecognized": "value"}, {"topic": False}, {"topic": None}):
            with self.subTest(values=values), self.assertRaises(ValueError):
                compose_activity([published_binding()], values)

    def test_missing_variable_identifies_its_state(self):
        binding = published_binding()
        binding["publication"]["variable_values"] = {}
        with self.assertRaisesRegex(ValueError, "main_topic"):
            compose_activity([binding], {})

    def test_empty_activity_value_replaces_the_shared_text(self):
        self.assertEqual(compose_activity([published_binding()], {"topic": ""})[0]["instructions"], "Ask about .")

    def test_activity_values_can_span_more_than_one_states_variable_limit(self):
        bindings = []
        values = {}
        for index in range(21):
            name = f"topic_{index}"
            binding = published_binding(name, index + 1)
            binding["publication"]["source_instructions"] = "Ask about {{" + name + "}}."
            binding["publication"]["source_spec"]["goals"][0]["description"] = "Shares a detail"
            binding["publication"]["variable_values"] = {name: "original"}
            bindings.append(binding)
            values[name] = f"theme {index}"
        rows = compose_activity(bindings, values)
        self.assertEqual(len(rows), 21)
        self.assertEqual(rows[-1]["instructions"], "Ask about theme 20.")

    def test_reserved_closing_key_cannot_replace_the_controlled_workflow(self):
        with self.assertRaises(ValueError):
            compose_activity([published_binding("close_session")], {})

    def test_snapshot_does_not_follow_later_template_edits(self):
        binding = published_binding()
        rows = compose_activity([binding], {"topic": "gardening"})
        binding["publication"]["source_instructions"] = "A new prompt"
        binding["publication"]["source_spec"]["goals"][0]["description"] = "A new goal"
        self.assertEqual(rows[0]["instructions"], "Ask about gardening.")
        self.assertEqual(rows[0]["spec"]["goals"][0]["description"], "Shares a detail about gardening")
