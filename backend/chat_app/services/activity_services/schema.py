"""Shared contracts for authored activity states and safe variable substitution."""
import re
from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, model_validator

SPEC_VERSION = 2
COMPILER_VERSION = "activity-state-v1"
START_SCENARIO = "start_conversation"
CLOSE_SESSION_STATE = "close_session"
GoalActor = Literal["user", "assistant"]
VARIABLE_NAME_PATTERN = r"[a-z][a-z0-9_]{0,63}"
PLACEHOLDER = re.compile(r"\{\{\s*(" + VARIABLE_NAME_PATTERN + r")\s*\}\}")
MAX_VARIABLES = 20
MAX_VARIABLE_VALUE_LENGTH = 8000


class CompilationStatus(str, Enum):
    """Use the same compilation states in database records and API metadata."""

    NOT_REQUESTED = "not_requested"
    QUEUED = "queued"
    RUNNING = "running"
    READY = "ready"
    FAILED = "failed"
    SUPERSEDED = "superseded"


COMPILATION_CHOICES = [(item.value, item.value.replace("_", " ").title()) for item in CompilationStatus]


class GoalDefinition(BaseModel):
    """Describe a quoted-evidence goal; optional goals do not block progression."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(pattern=r"^[a-z][a-z0-9_]*$", max_length=64)
    description: str = Field(min_length=1, max_length=2000)
    actor: GoalActor
    required: StrictBool = True


def validate_variable_values(values: dict, *, max_variables: int = MAX_VARIABLES) -> None:
    """Accept only bounded placeholder-name/text pairs, including explicit empty text."""
    if not isinstance(values, dict) or len(values) > max_variables:
        raise ValueError(f"Define at most {max_variables} variables as placeholder-name/text pairs.")
    for name, value in values.items():
        if not isinstance(name, str) or not re.fullmatch(VARIABLE_NAME_PATTERN, name):
            raise ValueError("Placeholder names must start with a lowercase letter and contain only lowercase letters, numbers, or underscores (at most 64 characters).")
        if not isinstance(value, str) or len(value) > MAX_VARIABLE_VALUE_LENGTH:
            raise ValueError(f"{name}: enter text with at most {MAX_VARIABLE_VALUE_LENGTH} characters.")


class StateDefinition(BaseModel):
    """The editable compiler output and publication contract, shared with the runtime."""

    model_config = ConfigDict(extra="forbid")
    schema_version: Literal[2] = SPEC_VERSION
    goals: list[GoalDefinition] = Field(min_length=1, max_length=20)
    # Keep reply limits explicit until duration-based progression ships in Stage 4.4.
    min_turns: StrictInt = Field(default=1, ge=1, le=100)
    max_turns: StrictInt = Field(default=5, ge=1, le=100)
    min_duration_seconds: StrictInt = Field(default=0, ge=0, le=3600)
    target_duration_seconds: StrictInt = Field(default=120, ge=0, le=3600)
    max_duration_seconds: StrictInt = Field(default=300, ge=1, le=3600)

    @model_validator(mode="after")
    def check_consistency(self):
        """Keep identifiers unique and minimum/target/maximum settings ordered."""
        if len({goal.id for goal in self.goals}) != len(self.goals):
            raise ValueError("Each goal must have a unique identifier.")
        if self.min_turns > self.max_turns:
            raise ValueError("Minimum replies cannot exceed maximum replies.")
        if not self.min_duration_seconds <= self.target_duration_seconds <= self.max_duration_seconds:
            raise ValueError("Durations must follow minimum <= target <= maximum.")
        return self


def placeholder_names(*texts: str) -> set[str]:
    """Read literal placeholder names and reject expressions or unmatched braces."""
    used = set()
    for text in texts:
        used.update(PLACEHOLDER.findall(text))
        remaining = PLACEHOLDER.sub("", text)
        if "{{" in remaining or "}}" in remaining:
            raise ValueError("Use named placeholders such as {{topic}}; expressions are not supported.")
    return used


def validate_placeholders(instructions: str, values: dict, spec: StateDefinition | None = None) -> None:
    """Require a text entry for every placeholder before saving or rendering."""
    validate_variable_values(values)
    used = placeholder_names(instructions, *(goal.description for goal in spec.goals)) if spec else placeholder_names(instructions)
    declared = set(values)
    if used != declared:
        raise ValueError(f"Variables must match the placeholders. Missing: {sorted(used - declared)}; unused: {sorted(declared - used)}.")


def render_definition(instructions: str, spec_data: dict, values: dict) -> dict:
    """Render one preview/publication with a single pass of literal substitution.

    Values are never evaluated as templates themselves. Both prompt text and goal
    descriptions use the same resolved values so their topic cannot diverge.
    """
    spec = StateDefinition.model_validate(spec_data)
    validate_placeholders(instructions, values, spec)

    def substitute(text):
        """Replace declared placeholders literally, without interpreting replacement text."""
        return PLACEHOLDER.sub(lambda match: values[match.group(1)], text)

    rendered_spec = spec.model_dump()
    for goal in rendered_spec["goals"]:
        goal["description"] = substitute(goal["description"])
    # Values can lengthen a short placeholder goal; validate the rendered result too.
    StateDefinition.model_validate(rendered_spec)
    rendered_instructions = substitute(instructions)
    if len(rendered_instructions) + sum(len(goal["description"]) for goal in rendered_spec["goals"]) > 60000:
        raise ValueError("The rendered instructions and goals exceed 60,000 characters. Shorten the template or its values.")
    return {"instructions": rendered_instructions, "spec": rendered_spec}


def normalize_saved_values(values: dict) -> dict:
    """Convert previously stored JSON values to their original rendered text on reads.

    New writes use validate_variable_values and never accept non-text values. This
    conversion preserves existing authored content while the old metadata is retired.
    """
    def as_text(value):
        """Preserve the old literal representation without evaluating replacement text."""
        if isinstance(value, str):
            return value
        if value is None:
            return ""
        if type(value) is bool:
            return str(value).lower()
        if type(value) is int:
            return str(value)
        if isinstance(value, list) and all(isinstance(item, str) for item in value):
            return "\n".join(f"- {item}" for item in value)
        raise ValueError("The saved variable value cannot be converted to text.")

    return {name: as_text(value) for name, value in values.items()}


def normalize_saved_definition(spec_data: dict, values: dict) -> tuple[dict, dict]:
    """Retire version-one variable metadata without losing saved instruction values."""
    spec = dict(spec_data)
    normalized = normalize_saved_values(values)
    if spec and spec.get("schema_version", 1) == 1:
        for variable in spec.pop("variables", []):
            name = variable["name"]
            if name not in normalized:
                normalized.update(normalize_saved_values({name: variable.get("default")}))
        spec["schema_version"] = SPEC_VERSION
    return spec, normalized


def normalize_saved_publication(publication: dict) -> dict:
    """Expose old state/activity snapshots through the same text-only read contract."""
    if not publication:
        return {}
    result = dict(publication)
    values = normalize_saved_values(result.get("variable_values", {}))
    if "source_spec" in result:
        result["source_spec"], values = normalize_saved_definition(result["source_spec"], values)
    if "spec" in result:
        result["spec"], values = normalize_saved_definition(result["spec"], values)
    result["variable_values"] = values
    if "states" in result:
        result["states"] = [normalize_saved_publication(state) for state in result["states"]]
    return result
