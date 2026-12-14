"""Pure contract/rendering/compiler checks; no database or hosted-model calls."""
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

from chat_app.services.activity_services.schema import StateDefinition, render_definition, validate_placeholders
from chat_app.websocket.agents.activity_compiler import ActivityCompilerAgent
from chat_app.websocket.harnesses.activity.runtime import choose_transition
from chat_app.websocket.harnesses.activity.state_specs import state_spec


def definition(**changes):
    """Return a small topic template for validation and rendering regressions."""
    values = {"goals": [{"id": "detail", "description": "Shares a detail about {{topic}}", "actor": "user"}],
              "variables": [{"name": "topic", "label": "Topic", "type": "text", "default": "places"}]}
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

    def test_default_is_used_when_override_is_absent(self):
        self.assertEqual(render_definition("{{topic}}", definition().model_dump(), {})["instructions"], "places")

    def test_unknown_values_and_undeclared_placeholders_are_rejected(self):
        with self.assertRaises(ValueError):
            render_definition("{{topic}}", definition().model_dump(), {"unknown": "value"})
        with self.assertRaises(ValueError):
            validate_placeholders("{{unknown}}", definition())

    def test_expressions_and_attribute_access_are_rejected(self):
        for text in ("{{topic.upper()}}", "{{topic.value}}", "{{topic", "topic}}"):
            with self.subTest(text=text), self.assertRaises(ValueError):
                validate_placeholders(text, definition())

    def test_missing_and_empty_required_values_are_rejected(self):
        spec = definition(variables=[{"name": "topic", "label": "Topic", "type": "text"}])
        for values in ({}, {"topic": ""}, {"topic": "  "}):
            with self.subTest(values=values), self.assertRaises(ValueError):
                render_definition("{{topic}}", spec.model_dump(), values)

    def test_boolean_is_not_an_integer(self):
        spec = definition(variables=[{"name": "topic", "label": "Count", "type": "integer"}])
        with self.assertRaises(ValueError):
            render_definition("{{topic}}", spec.model_dump(), {"topic": True})
        self.assertEqual(render_definition("{{topic}}", spec.model_dump(), {"topic": 3})["instructions"], "3")

    def test_text_lists_and_false_values_render(self):
        for kind, value, expected in (("text_list", ["gardening", "cooking"], "- gardening\n- cooking"), ("boolean", False, "false")):
            with self.subTest(kind=kind):
                spec = definition(variables=[{"name": "topic", "label": "Value", "type": kind}])
                self.assertEqual(render_definition("{{topic}}", spec.model_dump(), {"topic": value})["instructions"], expected)

    def test_wrong_default_type_is_rejected(self):
        with self.assertRaises(ValueError):
            definition(variables=[{"name": "topic", "label": "Count", "type": "integer", "default": "3"}])

    def test_duplicate_goal_and_variable_ids_are_rejected(self):
        spec = definition().model_dump()
        for field in ("goals", "variables"):
            with self.subTest(field=field), self.assertRaises(ValueError):
                StateDefinition.model_validate({**spec, field: spec[field] * 2})

    def test_invalid_bounds_and_unknown_fields_are_rejected(self):
        for changes in ({"min_turns": 6, "max_turns": 5}, {"min_turns": True}, {"target_duration_seconds": 500, "max_duration_seconds": 300}, {"python_code": "print('no')"}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                definition(**changes)

    def test_optional_missing_value_renders_empty_text(self):
        spec = definition(variables=[{"name": "topic", "label": "Topic", "type": "text", "required": False}])
        self.assertEqual(render_definition("{{topic}}", spec.model_dump(), {})["instructions"], "")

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
