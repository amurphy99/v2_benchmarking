"""Pure composition of published state templates with independent activity values."""
import hashlib
import json
import re

from .schema import (CLOSE_SESSION_STATE, MAX_VARIABLES, StateDefinition, render_definition,
                     validate_variable_values, normalize_saved_publication)

BINDING_KEY = re.compile(r"^[a-z][a-z0-9_]{0,99}$")
MAX_ACTIVITY_STATES = 30


def binding_context(binding: dict, values: dict) -> dict:
    """Resolve the template and actual values that a custom specification must match."""
    publication = normalize_saved_publication(binding.get("publication") or {})
    if not binding.get("published_revision") or not publication:
        raise ValueError("Publish these state instructions before customizing their goals.")
    names = set(publication["variable_values"])
    merged = {**publication["variable_values"], **{key: value for key, value in values.items() if key in names},
              **binding.get("variable_values", {})}
    rendered = render_definition(publication["source_instructions"], publication["source_spec"], merged)
    return {"instruction_id": binding["instruction_id"], "source_revision": binding["published_revision"],
            "template_instructions": publication["source_instructions"], "template_spec": publication["source_spec"],
            "resolved_instructions": rendered["instructions"], "resolved_spec": rendered["spec"], "variable_values": merged}


def specification_fingerprint(context: dict) -> str:
    """Identify exact specification inputs without storing another copy on the binding."""
    return hashlib.sha256(json.dumps(context, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def compose_activity(bindings: list[dict], values: dict) -> list[dict]:
    """Resolve an ordered activity without consulting draft state instructions.

    Precedence is published state values, activity values, then binding overrides.
    Returned snapshots contain all content needed for live use;
    later edits to a shared state cannot mutate these resolved definitions.
    """
    validate_variable_values(values, max_variables=MAX_ACTIVITY_STATES * MAX_VARIABLES)
    if not bindings or len(bindings) > MAX_ACTIVITY_STATES:
        raise ValueError(f"Choose between 1 and {MAX_ACTIVITY_STATES} states.")
    keys = [item["key"] for item in bindings]
    if len(keys) != len(set(keys)) or any(not BINDING_KEY.fullmatch(key) or key == CLOSE_SESSION_STATE for key in keys):
        raise ValueError("Each state needs a unique lowercase key; close_session is reserved.")

    # Detect unused activity values so a misspelled topic cannot silently be ignored.
    declared = set()
    parsed = {}
    for item in bindings:
        publication = normalize_saved_publication(item.get("publication") or {})
        if not item.get("published_revision") or not publication:
            if item.get("enabled", True):
                raise ValueError(f"{item['key']}: publish the shared state before previewing this activity.")
            continue
        spec = StateDefinition.model_validate(publication["source_spec"])
        parsed[item["key"]] = (spec, publication)
        declared.update(publication["variable_values"])
    if set(values) - declared:
        raise ValueError(f"Remove undeclared activity values: {sorted(set(values) - declared)}.")

    rows = []
    for item in bindings:
        if not item.get("enabled", True):
            continue
        _, publication = parsed[item["key"]]
        try:
            if item.get("compilation_status") in {"queued", "running"}:
                raise ValueError("Wait for goal generation to finish before previewing or publishing.")
            context = binding_context(item, values)
            custom = item.get("draft_spec") or {}
            if custom and item.get("spec_fingerprint") != specification_fingerprint(context):
                raise ValueError("The values or instructions changed. Update the custom goals or use the shared goals before publishing.")
            rendered = render_definition(publication["source_instructions"], custom or publication["source_spec"], context["variable_values"])
        except ValueError as error:
            raise ValueError(f"{item['key']}: {error}") from error
        rows.append({"name": item["key"], "description": publication["description"],
                     "instruction_order": len(rows) + 1, "instruction_id": item["instruction_id"],
                     "revision": item["published_revision"], "template_name": publication["name"],
                     "variable_values": context["variable_values"], "customized": bool(custom), **rendered})
    if not rows:
        raise ValueError("Include at least one state in this activity.")
    if sum(len(row["instructions"]) + sum(len(goal["description"]) for goal in row["spec"]["goals"]) for row in rows) > 180000:
        raise ValueError("The resolved activity exceeds 180,000 characters. Shorten its states or values.")
    return rows
