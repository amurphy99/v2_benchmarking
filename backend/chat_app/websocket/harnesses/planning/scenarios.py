"""
Planning scenario files: the items to agree on, and each side's brief and constraints.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.planning.scenarios`

Each planning chat type keeps its scenarios in its own folder
(`harnesses/<chat type>/scenarios/`). Each variant is one file there,
`<variant>.json`:

    description     Where the scenario comes from
    title           The heading on the participant's card ("Plan a dinner party")
    event           What the two of them are working out, in a few words ("a dinner party"), for the history
    opening_line    The avatar's first words, in a chat without the intro
    intro           What the task is, in plain words, for the intro (`features/intro/`):
                    "Today we're going to plan a dinner party together."
    start_line      The avatar's first words of the task itself, once the intro is over
    closing_line    Its last words, once the participant approves the whole plan
    items           The things to agree on, in order: {id, label, also_called?}
    participant     {brief, constraints: [{id, text}, ...]}: printed on the participant's card
    avatar          {brief, constraints: [{id, text}, ...]}: the avatar's own, in its prompts

Each side's `brief` says who that side is, who the other is, and the situation,
worded to that side. The two need not be friends planning something: in
`hotel_room` the participant is a guest and the avatar the receptionist. The
avatar's brief opens every prompt, so it calls the participant "the user".

A brief can also give its side a favorite ("You like Maple Street best"). A
favorite that one of the other side's constraints rules out makes the two sides
run into each other, where constraints alone often never meet.

The participant's brief and constraints are never put in a prompt: the avatar
learns them only when the participant says them. `also_called` lists other names the
participant might use for an item ("entree" for "Main course"), for the cues.

The intro speaks out of character, so a role-play scenario's `intro` names both
roles ("Today I'll play a hotel receptionist, and you're a guest..."), and its
`start_line` is the avatar's first words in character. A scenario between two
friends starts with what they need to pick, without a second hello.
Every id is lowercase letters, digits, and underscores, and differs from the
others of its kind.

The files in a `scenarios/` folder are the English ones. A translation is a whole
copy of its scenario in `scenarios/<content language>/<variant>.json` (`de/`,
`el/`), with every text translated, and the same item and constraint ids in the
same order. Its `also_called` lists the forms of each item's name a speaker of that
language might say. Names of people and places in a scenario are ones a speaker
of the language would say. A file's `description` says which of its texts a
co-researcher translated.

TODO: The avatar's own lines address the user formally (Sie, εσείς), and so do
      most participant cards. The three cards a co-researcher translated
      (`dinner_party`, `day_trip`, `birthday_party`) address the participant
      informally (du, εσύ), as do the card's own words
      (`cooperative_planning/prompts.py`). Settle on one.

"""
from __future__ import annotations
from pathlib    import Path
from typing     import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError, model_validator

# From this project
from ..languages import SOURCE_CONTENT, content_languages

# An id the plan, the prompts, and the cues use
ScenarioId = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]*$")]

# Text from the file, trimmed and never empty
ScenarioText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


# --------------------------------------------------------------------------------
# Scenario Types
# --------------------------------------------------------------------------------
# Every part of a scenario is fixed once loaded, and refuses keys it doesn't know
class _ScenarioPart(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

# One thing the two sides have to agree on
class PlanItem(_ScenarioPart):
    id          : ScenarioId
    label       : ScenarioText                  # How the card and the avatar name it ("Main course")
    also_called : tuple[ScenarioText, ...] = ()  # Other names the participant might use ("entree")

    # Every name to listen for, lowercase, the label first
    @property
    def names(self) -> tuple[str, ...]:
        return (self.label.lower(), *(name.lower() for name in self.also_called))

# One private constraint, worded to the side that has it ("Your oven is broken.")
class Constraint(_ScenarioPart):
    id   : ScenarioId
    text : ScenarioText

# One side's materials: who it is and the situation, and its private constraints
class PlanSide(_ScenarioPart):
    brief       : ScenarioText
    constraints : tuple[Constraint, ...] = Field(min_length=1)

# One whole scenario file
class Scenario(_ScenarioPart):
    description    : ScenarioText
    title          : ScenarioText
    event          : ScenarioText
    opening_line   : ScenarioText
    intro          : ScenarioText
    start_line     : ScenarioText
    closing_line   : ScenarioText
    items          : tuple[PlanItem, ...] = Field(min_length=1)
    participant    : PlanSide
    avatar         : PlanSide

    # Item ids differ from each other, and constraint ids differ across both sides
    @model_validator(mode="after")
    def ids_are_unique(self) -> Self:
        item_ids       = [item.id for item in self.items]
        constraint_ids = [constraint.id for constraint in (*self.participant.constraints, *self.avatar.constraints)]
        if len(set(item_ids)) != len(item_ids):             raise ValueError("every item id must be different")
        if len(set(constraint_ids)) != len(constraint_ids): raise ValueError("every constraint id must be different, on both sides")
        return self

    # The item ids, in order
    @property
    def item_ids(self) -> tuple[str, ...]:
        return tuple(item.id for item in self.items)

    # The avatar's own constraint ids, in order
    @property
    def avatar_constraint_ids(self) -> tuple[str, ...]:
        return tuple(constraint.id for constraint in self.avatar.constraints)

    # Every id the plan, prompts, and cues use, in order (a translation's must match the English file's)
    @property
    def ids(self) -> tuple[tuple[str, ...], ...]:
        return (self.item_ids, tuple(constraint.id for constraint in self.participant.constraints), self.avatar_constraint_ids)


# ================================================================================
# Load Scenario Files
# ================================================================================
# Read one variant's scenario file in one content language, refusing anything a chat couldn't use
def load_scenario(folder: Path, variant: str, content: str) -> Scenario:
    """
    A chat type loads every variant in every language at import (`load_scenarios`),
    so a broken scenario file stops the backend at startup, naming the file and the
    field at fault, instead of failing partway through a session.
    """
    path = (folder if (content == SOURCE_CONTENT) else (folder / content)) / f"{variant}.json"
    try:                             scenario = Scenario.model_validate_json(path.read_text(encoding="utf-8"))
    except ValidationError as error: raise ValueError(f"{path.name}: {error}") from error

    # A translation plans the same items under the same constraints (the plan goes by their ids)
    if (content != SOURCE_CONTENT) and (scenario.ids != load_scenario(folder, variant, SOURCE_CONTENT).ids):
        raise ValueError(f"{content}/{path.name}: its item and constraint ids must match the English file's, in the same order")
    return scenario

# Every variant in a chat type's `scenarios/` folder, by content language and then by variant
def load_scenarios(
    folder    : Path,             # The chat type's `scenarios/` folder
    variants  : tuple[str, ...],  # Its variants, each one a file there
    languages : tuple[str, ...],  # The languages it runs in, by their tags (each one's content language is loaded)
) -> dict[str, dict[str, Scenario]]:
    return {content: {variant: load_scenario(folder, variant, content) for variant in variants} for content in content_languages(languages)}
