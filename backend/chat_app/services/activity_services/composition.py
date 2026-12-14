"""Pure composition of published state templates with independent activity values."""
import re

from .schema import CLOSE_SESSION_STATE, StateDefinition, render_definition, validate_variable_overrides

BINDING_KEY = re.compile(r"^[a-z][a-z0-9_]{0,99}$")
MAX_ACTIVITY_STATES = 30


def compose_activity(bindings: list[dict], values: dict) -> list[dict]:
    """Resolve an ordered activity without consulting draft state instructions.

    Precedence is state defaults, published state values, activity values, then
    binding overrides. Returned snapshots contain all content needed for live use;
    later edits to a shared state cannot mutate these resolved definitions.
    """
    if not isinstance(values, dict):
        raise ValueError("Activity values must be an object.")
    if not bindings or len(bindings) > MAX_ACTIVITY_STATES:
        raise ValueError(f"Choose between 1 and {MAX_ACTIVITY_STATES} states.")
    keys = [item["key"] for item in bindings]
    if len(keys) != len(set(keys)) or any(not BINDING_KEY.fullmatch(key) or key == CLOSE_SESSION_STATE for key in keys):
        raise ValueError("Each state needs a unique lowercase key; close_session is reserved.")

    # Detect unused activity values so a misspelled topic cannot silently be ignored.
    declared = set()
    parsed = {}
    for item in bindings:
        publication = item.get("publication") or {}
        if not item.get("published_revision") or not publication:
            if item.get("enabled", True):
                raise ValueError(f"{item['key']}: publish the shared state before previewing this activity.")
            continue
        spec = StateDefinition.model_validate(publication["source_spec"])
        parsed[item["key"]] = spec
        declared.update(variable.name for variable in spec.variables)
    if set(values) - declared:
        raise ValueError(f"Remove undeclared activity values: {sorted(set(values) - declared)}.")

    rows = []
    for item in bindings:
        if not item.get("enabled", True):
            continue
        publication = item["publication"]
        spec = parsed[item["key"]]
        names = {variable.name for variable in spec.variables}
        activity_values = {key: value for key, value in values.items() if key in names}
        validate_variable_overrides(spec, activity_values)
        merged = {**publication.get("variable_values", {}), **activity_values, **item.get("variable_values", {})}
        try:
            rendered = render_definition(publication["source_instructions"], spec.model_dump(), merged)
        except ValueError as error:
            raise ValueError(f"{item['key']}: {error}") from error
        rows.append({"name": item["key"], "description": publication["description"],
                     "instruction_order": len(rows) + 1, "instruction_id": item["instruction_id"],
                     "revision": item["published_revision"], "template_name": publication["name"],
                     "variable_values": merged, **rendered})
    if not rows:
        raise ValueError("Include at least one state in this activity.")
    if sum(len(row["instructions"]) + sum(len(goal["description"]) for goal in row["spec"]["goals"]) for row in rows) > 180000:
        raise ValueError("The resolved activity exceeds 180,000 characters. Shorten its states or values.")
    return rows
