"""
A study protocol's steps: each kind's shape, and the checks before one is saved.
--------------------------------------------------------------------------------
`backend.chat_app.services.study.protocols`

A protocol's steps are one JSON list (`StudyProtocol.steps`). Each step has a
`kind`: a questionnaire or a text page from the library (`library.py`), or a
chat with everything it runs with: its chat type, task content, cue set, the
shared features switched on, the level of its avatar's prop, and how the
participant's page shows it. This folder's README has every key.

`check_steps` is the one way steps get in. It refuses a key it doesn't know, a
value of the wrong type, a chat type, condition, variant, feature, prop level,
or avatar that doesn't exist, and a questionnaire or text page the library
doesn't have. A chat step names its condition, its variant, every one of its
chat type's features, and its prop's level outright, so a saved step never
depends on a default that could change under it. What it returns is each step
whole, as it is saved.

"""
from __future__ import annotations
from typing     import Annotated, Literal, Self, Union

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError, model_validator

# From this project
from ...models                       import ChatRun
from ...websocket.harnesses.registry import CHAT_TYPES
from   .library                      import QUESTIONNAIRES, TEXT_PAGES

# The kinds of step, as each step's `kind` names them
STUDY_STEP_KINDS = ("chat", "questionnaire", "text_page")

# The avatars a chat step can fix ("" leaves it to the account's own setting)
STUDY_STEP_AVATARS = frozenset({""} | {avatar for avatar, _label in ChatRun.AVATAR_CHOICES})


# Why a protocol's steps were refused: one sentence for each problem, naming its step
class StepsRejected(ValueError):
    def __init__(self, problems: list[str]) -> None:
        super().__init__(" ".join(problems))
        self.problems = problems


# --------------------------------------------------------------------------------
# Step Shapes
# --------------------------------------------------------------------------------
# What every step has (a step refuses keys it doesn't know, and values of another type)
class _Step(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    gate : bool = False  # The participant waits before this step until the researcher releases it

# A questionnaire from the library, by its id
class QuestionnaireStep(_Step):
    kind          : Literal["questionnaire"]
    questionnaire : str

    # A protocol can only ask a questionnaire the library has
    @model_validator(mode="after")
    def the_library_has_it(self) -> Self:
        if self.questionnaire not in QUESTIONNAIRES: raise ValueError(f"the study materials have no questionnaire `{self.questionnaire}`")
        return self

# A text page from the library (instructions, or a break), by its id
class TextPageStep(_Step):
    kind      : Literal["text_page"]
    text_page : str

    # A protocol can only show a text page the library has
    @model_validator(mode="after")
    def the_library_has_it(self) -> Self:
        if self.text_page not in TEXT_PAGES: raise ValueError(f"the study materials have no text page `{self.text_page}`")
        return self

# One chat, with everything it runs with
class ChatStep(_Step):
    kind      : Literal["chat"]
    chat_type : str                    # The chat type that runs (`harnesses/registry.py`)
    condition : str             = ""   # Its cue set ("" only for a chat type without conditions)
    variant   : str             = ""   # Its task content ("" only for a chat type without variants)
    features  : dict[str, bool] = {}   # Each of the chat type's shared features, on or off as the chat starts
    prop      : str             = ""   # The level its avatar's prop starts at ("" only for a chat type without the setting)

    # How the participant's page shows it
    subtitles   : bool = False  # The caption with their last words and the reply
    avatar      : str  = ""     # The avatar shown ("" for the account's own)
    show_reveal : bool = False  # After the chat, what the task kept from them (the avatar's map or card, the threads)

    # Everything it names exists for its chat type, and each of that chat type's features is switched
    @model_validator(mode="after")
    def it_fits_its_chat_type(self) -> Self:
        harness = CHAT_TYPES.get(self.chat_type)
        if harness is None: raise ValueError(f"there is no chat type `{self.chat_type}`")

        # A chat type with conditions or variants needs one of them named; one without takes ""
        if self.condition not in (harness.CONDITIONS or ("",)): raise ValueError(f"`condition` must be one of: {_listed(harness.CONDITIONS)}")
        if self.variant   not in (harness.VARIANTS   or ("",)): raise ValueError(f"`variant` must be one of: {_listed(harness.VARIANTS)}")
        if set(self.features) != set(harness.FEATURES):         raise ValueError(f"`features` must switch each of: {_listed(harness.FEATURES)}")
        if self.prop not in (harness.PROP_LEVELS or ("",)):     raise ValueError(f"`prop` must be one of: {_listed(harness.PROP_LEVELS)}")
        if self.avatar not in STUDY_STEP_AVATARS:               raise ValueError(f"`avatar` must be one of: {_listed(tuple(sorted(STUDY_STEP_AVATARS - {''})))}, or left empty")
        return self

# Any step, told apart by its `kind`
Step = Annotated[Union[ChatStep, QuestionnaireStep, TextPageStep], Field(discriminator="kind")]

# Reads a whole list of steps
_STEPS = TypeAdapter(list[Step])


# ================================================================================
# Check Steps
# ================================================================================
# Check a protocol's steps as a client sent them, and return each one whole, as it is saved
def check_steps(steps: object) -> list[dict[str, object]]:
    """
    Raises `StepsRejected` with one sentence for each problem, naming its step ("Step 3:
    the study materials have no text page `old_break`."), which the designer page shows
    as they are.
    """
    try:                             checked = _STEPS.validate_python(steps)
    except ValidationError as error: raise StepsRejected([_problem(found) for found in error.errors()]) from error
    return [step.model_dump() for step in checked]

# The names a value could have been, for a message ("none" when there are none)
def _listed(names: tuple[str, ...]) -> str:
    return ", ".join(names) or "none (leave it empty)"

# One problem as the designer page shows it: which step, which key, and what is wrong
def _problem(found: dict[str, object]) -> str:
    """
    A problem's location is its step's place in the list, its kind, then any key inside
    it (the list itself has none). Each ends as a sentence, so several read apart.
    """
    location = found["loc"]
    message  = str(found["msg"]).removeprefix("Value error, ")
    if (len(location) == 0) or (not isinstance(location[0], int)): return f"Steps: {message}."

    # Only the kind right after the place is left out: a key inside the step can share its name
    inside = location[2:] if ((len(location) > 1) and (location[1] in STUDY_STEP_KINDS)) else location[1:]
    keys   = [str(part) for part in inside]
    where  = f"Step {location[0] + 1}" if (len(keys) == 0) else f"Step {location[0] + 1}, `{'.'.join(keys)}`"
    return f"{where}: {message}."
