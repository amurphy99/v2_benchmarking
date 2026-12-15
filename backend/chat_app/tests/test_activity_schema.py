"""Pure contract/rendering/compiler checks; no database or hosted-model calls."""
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

from chat_app.services.activity_services.schema import (StateDefinition, render_definition, validate_placeholders,
    normalize_saved_definition, normalize_saved_publication, MAX_VARIABLE_VALUE_LENGTH)
from chat_app.websocket.agents.activity_compiler import ActivityCompilerAgent
from chat_app.websocket.harnesses.activity.runtime import choose_transition
from chat_app.websocket.harnesses.activity.state_specs import state_spec


def definition(**changes):
    """Return a small topic template for validation and rendering regressions."""
    values = {"goals": [{"id": "detail", "description": "Shares a detail about {{topic}}", "actor": "user"}]}
    values.update(changes)
    return StateDefinition.model_validate(values)


class ActivitySchemaTests(unittest.TestCase):
    def test_same_value_renders_instructions_and_goals(self):
        result = render_definition("Discuss {{ topic }}.", definition().model_dump(), {"topic": "gardening"})
        self.assertEqual(result["instructions"], "Discuss gardening.")
        self.assertEqual(result["spec"]["goals"][0]["description"], "Shares a detail about gardening")

    def test_values_are_literal_and_never_rendered_recursively(self):
        result = render_definition("Discuss {{topic}}.", definition().model_dump(), {"topic": "{{other}}"})
        self.assertEqual(result["instructions"], "Discuss {{other}}.")

    def test_missing_variable_is_rejected_without_a_default(self):
        with self.assertRaisesRegex(ValueError, "Missing.*topic"):
            render_definition("{{topic}}", definition().model_dump(), {})

    def test_unknown_values_and_undeclared_placeholders_are_rejected(self):
        with self.assertRaises(ValueError):
            render_definition("{{topic}}", definition().model_dump(), {"unknown": "value"})
        with self.assertRaises(ValueError):
            validate_placeholders("{{unknown}}", {"topic": "places"}, definition())

    def test_expressions_and_attribute_access_are_rejected(self):
        for text in ("{{topic.upper()}}", "{{topic.value}}", "{{topic", "topic}}"):
            with self.subTest(text=text), self.assertRaises(ValueError):
                validate_placeholders(text, {"topic": "places"}, definition())

    def test_empty_text_and_multiline_values_are_used_literally(self):
        for value in ("", "  ", "3", "false", "gardening\ncooking"):
            with self.subTest(value=value):
                self.assertEqual(render_definition("{{topic}}", definition().model_dump(), {"topic": value})["instructions"], value)

    def test_new_writes_accept_only_text_values(self):
        for value in (None, True, 3, ["gardening"], {"value": "gardening"}, "x" * (MAX_VARIABLE_VALUE_LENGTH + 1)):
            with self.subTest(value_type=type(value).__name__), self.assertRaises(ValueError):
                render_definition("{{topic}}", definition().model_dump(), {"topic": value})

    def test_duplicate_goal_ids_are_rejected(self):
        spec = definition().model_dump()
        with self.assertRaises(ValueError):
            StateDefinition.model_validate({**spec, "goals": spec["goals"] * 2})

    def test_invalid_bounds_and_unknown_fields_are_rejected(self):
        for changes in ({"min_turns": 6, "max_turns": 5}, {"min_turns": True}, {"target_duration_seconds": 500, "max_duration_seconds": 300}, {"python_code": "print('no')"}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                definition(**changes)

    def test_removed_variable_metadata_is_not_part_of_new_specifications(self):
        self.assertNotIn("variables", StateDefinition.model_json_schema()["properties"])
        with self.assertRaises(ValueError):
            definition(variables=[{"name": "topic", "label": "Topic", "type": "text", "required": False}])

    def test_names_and_unused_definitions_are_validated_before_saving(self):
        for values in ({"Topic": "places"}, {"topic": "places", "extra": "unused"}, {"t" * 65: "places"}):
            with self.subTest(values=values), self.assertRaises(ValueError):
                validate_placeholders("{{topic}}", values)

    def test_old_metadata_is_removed_and_existing_values_are_preserved_as_text(self):
        old = {**definition().model_dump(), "schema_version": 1, "variables": [
            {"name": "topic", "label": "Topic", "description": "A theme", "type": "text", "required": True, "default": "places"},
            {"name": "examples", "type": "text_list", "default": ["one", "two"]}]}
        cleaned, values = normalize_saved_definition(old, {"topic": "music", "count": 3, "enabled": False})
        self.assertNotIn("variables", cleaned)
        self.assertEqual(cleaned["schema_version"], 2)
        self.assertEqual(values, {"topic": "music", "examples": "- one\n- two", "count": "3", "enabled": "false"})
        self.assertIn("variables", old)

    def test_old_publications_keep_their_pinned_rendered_text(self):
        old_spec = {**definition().model_dump(), "schema_version": 1,
                    "variables": [{"name": "topic", "default": "places"}]}
        publication = {"instructions": "Discuss places.", "source_instructions": "Discuss {{topic}}.",
                       "source_spec": old_spec, "spec": old_spec, "variable_values": {}}
        normalized = normalize_saved_publication(publication)
        self.assertEqual(normalized["instructions"], "Discuss places.")
        self.assertEqual(normalized["variable_values"], {"topic": "places"})
        self.assertNotIn("variables", normalized["source_spec"])
        self.assertNotIn("variables", normalized["spec"])

    def test_optional_goals_do_not_block_but_remain_skipped(self):
        spec = definition().model_dump()
        spec["goals"].append({"id": "extra", "description": "Optional detail", "actor": "user", "required": False})
        result = choose_transition(current="topic", next_state="close_session", spec=state_spec(spec),
            progress={"detail": {"status": "satisfied"}}, turns=1,
            plan={"next_state": "close_session", "transition_reason": "goals_met"}, user_text="A detail")
        self.assertEqual((result.target, result.reason, result.skipped_goals), ("close_session", "goals_met", ("extra",)))

    def test_oversized_rendered_goal_is_rejected_before_publication(self):
        with self.assertRaises(ValueError):
            render_definition("{{topic}}", definition().model_dump(), {"topic": "x" * 2500})


class CompilerAgentTests(unittest.IsolatedAsyncioTestCase):
    async def test_compiler_receives_schema_and_high_reasoning(self):
        generate = AsyncMock(return_value=definition())
        client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=generate)))
        result = await ActivityCompilerAgent(client, "test-model").compile({"instructions": "Discuss {{topic}}"})
        self.assertEqual(result.goals[0].id, "detail")
        request = generate.call_args.kwargs
        self.assertEqual(request["reasoning_effort"], "high")
        self.assertIn("output_schema", request["messages"][1]["content"])

    async def test_compiler_rejects_inconsistent_placeholders(self):
        generate = AsyncMock(return_value=definition())
        client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=generate)))
        with self.assertRaises(ValueError):
            await ActivityCompilerAgent(client, "test-model").compile({"instructions": "Discuss {{missing}}"})
