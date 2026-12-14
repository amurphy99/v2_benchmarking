"""Shared contracts for authored activity states and safe variable substitution."""
import re
from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, StrictStr, model_validator

SPEC_VERSION = 1
COMPILER_VERSION = "activity-state-v1"
START_SCENARIO = "start_conversation"
CLOSE_SESSION_STATE = "close_session"
GoalActor = Literal["user", "assistant"]
PLACEHOLDER = re.compile(r"\{\{\s*([a-z][a-z0-9_]*)\s*\}\}")
VariableValue = StrictStr | list[StrictStr] | StrictInt | StrictBool | None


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


class VariableDefinition(BaseModel):
    """Declare one researcher-controlled value without supporting executable expressions."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(pattern=r"^[a-z][a-z0-9_]*$", max_length=64)
    label: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=1000)
    type: Literal["text", "text_list", "integer", "boolean"]
    required: StrictBool = True
    default: VariableValue = None

    @model_validator(mode="after")
    def check_default(self):
        """Reject a default whose actual JSON type differs from the declared type."""
        if self.default is not None:
            validate_variable_value(self, self.default)
        return self


def validate_variable_value(variable: VariableDefinition, value) -> None:
    """Check bounded JSON values without coercing booleans into numbers or text."""
    valid = {
        "text": lambda: type(value) is str and len(value) <= 8000,
        "text_list": lambda: type(value) is list and len(value) <= 30 and all(type(item) is str and len(item) <= 2000 for item in value),
        "integer": lambda: type(value) is int and abs(value) <= 1_000_000,
        "boolean": lambda: type(value) is bool,
    }[variable.type]()
    if not valid:
        raise ValueError(f"{variable.name}: enter a valid {variable.type} value within the supported size limits.")
    if variable.required and ((type(value) is str and not value.strip()) or value == []):
        raise ValueError(f"{variable.name}: a value is required.")


class StateDefinition(BaseModel):
    """The editable compiler output and publication contract, shared with the runtime."""

    model_config = ConfigDict(extra="forbid")
    schema_version: Literal[1] = SPEC_VERSION
    goals: list[GoalDefinition] = Field(min_length=1, max_length=20)
    variables: list[VariableDefinition] = Field(default_factory=list, max_length=20)
    # Keep reply limits explicit until duration-based progression ships in Stage 4.4.
    min_turns: StrictInt = Field(default=1, ge=1, le=100)
    max_turns: StrictInt = Field(default=5, ge=1, le=100)
    min_duration_seconds: StrictInt = Field(default=0, ge=0, le=3600)
    target_duration_seconds: StrictInt = Field(default=120, ge=0, le=3600)
    max_duration_seconds: StrictInt = Field(default=300, ge=1, le=3600)

    @model_validator(mode="after")
    def check_consistency(self):
        """Keep identifiers unique and minimum/target/maximum settings ordered."""
        for label, values in (("goal", [item.id for item in self.goals]), ("variable", [item.name for item in self.variables])):
            if len(values) != len(set(values)):
                raise ValueError(f"Each {label} must have a unique identifier.")
        if self.min_turns > self.max_turns:
            raise ValueError("Minimum replies cannot exceed maximum replies.")
        if not self.min_duration_seconds <= self.target_duration_seconds <= self.max_duration_seconds:
            raise ValueError("Durations must follow minimum <= target <= maximum.")
        return self


def validate_placeholders(instructions: str, spec: StateDefinition) -> None:
    """Require declarations for every placeholder in instructions and goal descriptions."""
    texts = [instructions, *(goal.description for goal in spec.goals)]
    used = set()
    for text in texts:
        used.update(PLACEHOLDER.findall(text))
        remaining = PLACEHOLDER.sub("", text)
        if "{{" in remaining or "}}" in remaining:
            raise ValueError("Use named placeholders such as {{topic}}; expressions are not supported.")
    declared = {variable.name for variable in spec.variables}
    if used != declared:
        raise ValueError(f"Variable declarations must match placeholders. Undeclared: {sorted(used - declared)}; unused: {sorted(declared - used)}.")


def validate_variable_overrides(spec: StateDefinition, values: dict) -> None:
    """Validate provided overrides while allowing required values to be supplied by an activity."""
    declared = {variable.name: variable for variable in spec.variables}
    if not isinstance(values, dict) or set(values) - declared.keys():
        raise ValueError("Values must be an object containing only declared variable names.")
    for name, value in values.items():
        if value is None:
            if declared[name].required:
                raise ValueError(f"{name}: a required override cannot be null. Omit it to use the default.")
        else:
            validate_variable_value(declared[name], value)


def render_definition(instructions: str, spec_data: dict, values: dict) -> dict:
    """Render one preview/publication with a single pass of literal substitution.

    Values are never evaluated as templates themselves. Both prompt text and goal
    descriptions use the same resolved values so their topic cannot diverge.
    """
    spec = StateDefinition.model_validate(spec_data)
    validate_placeholders(instructions, spec)
    validate_variable_overrides(spec, values)
    resolved = {}
    for variable in spec.variables:
        value = values.get(variable.name, variable.default)
        if value is None:
            if variable.required:
                raise ValueError(f"{variable.name}: a value is required before preview or publication.")
            resolved[variable.name] = ""
            continue
        validate_variable_value(variable, value)
        resolved[variable.name] = ("\n".join(f"- {item}" for item in value) if isinstance(value, list)
                                   else str(value).lower() if type(value) is bool else str(value))

    def substitute(text):
        """Replace declared placeholders literally, without interpreting replacement text."""
        return PLACEHOLDER.sub(lambda match: resolved[match.group(1)], text)

    rendered_spec = spec.model_dump()
    for goal in rendered_spec["goals"]:
        goal["description"] = substitute(goal["description"])
    # Values can lengthen a short placeholder goal; validate the rendered result too.
    StateDefinition.model_validate(rendered_spec)
    rendered_instructions = substitute(instructions)
    if len(rendered_instructions) + sum(len(goal["description"]) for goal in rendered_spec["goals"]) > 60000:
        raise ValueError("The rendered instructions and goals exceed 60,000 characters. Shorten the template or its values.")
    return {"instructions": rendered_instructions, "spec": rendered_spec}
