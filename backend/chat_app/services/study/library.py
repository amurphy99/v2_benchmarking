"""
The study library: questionnaire and text page files, and checking answers.
--------------------------------------------------------------------------------
`backend.chat_app.services.study.library`

A study protocol's questionnaires and its text pages (a page of instructions, or
a break) are JSON files in this folder, written and reviewed like code, so the
repository's history records exactly what participants were shown. A file's name
is its id: `questionnaires/<id>.json` and `text_pages/<id>.json`. This folder's
README has both formats, with an example of each kind of question.

The files in each folder are the English ones. A translation is a whole copy of
its file in `<content language>/<id>.json` (`de/`, `el/`) with only the wording
changed: the same ids, question types, options, scales, conditions, and limits,
in the same order. Answers are saved by item and option id, so they mean the
same in every language.

Every file is loaded and checked as the backend starts, in every language it
has, so a broken file stops the startup, naming the file and the field at
fault, instead of failing in front of a participant.

"""
from __future__ import annotations
from pathlib    import Path
from typing     import Annotated, Literal, Self, TypeVar, Union

import re

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError, model_validator

# From this project
from ...websocket.harnesses.languages import CHAT_LANGUAGES, SOURCE_CONTENT, content_languages

# Where the files live (a translation's sits in its content language's folder)
STUDY_QUESTIONNAIRES_DIR = Path(__file__).parent / "questionnaires"
STUDY_TEXT_PAGES_DIR     = Path(__file__).parent / "text_pages"

# The content languages a file can be written in, English first (`harnesses/languages.py`),
# and the ones that are translations, each with a folder of its own
STUDY_CONTENTS     = content_languages(tuple(CHAT_LANGUAGES))
STUDY_TRANSLATIONS = tuple(content for content in STUDY_CONTENTS if content != SOURCE_CONTENT)

# What an id is made of: a file's name, and every item's and option's id inside it
STUDY_ID_PATTERN = r"^[a-z][a-z0-9_]*$"

# How many points a rating scale may have
STUDY_RATING_MIN_POINTS = 2
STUDY_RATING_MAX_POINTS = 11

# Longest typed answer a text item accepts
STUDY_ANSWER_MAX_CHARS = 2_000

# Keys whose text a translation rewrites (every other value must match the English file's)
STUDY_TRANSLATED_KEYS = frozenset({"description", "title", "intro", "text", "label", "low", "high"})

# Keys whose lists hold ids, which a translation keeps (any other list of plain text is wording)
STUDY_ID_LIST_KEYS = frozenset({"any_of"})

# An id a protocol, an answer, or a translation goes by
StudyId = Annotated[str, StringConstraints(pattern=STUDY_ID_PATTERN)]

# Text from a file, trimmed and never empty
StudyText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]

# Text a file may leave out ("" then)
OptionalText = Annotated[str, StringConstraints(strip_whitespace=True)]

# Why one answer was refused (the participant's page words each one in their language)
AnswerError = Literal["required", "invalid", "unknown_item"]


# Every part of a file is fixed once loaded, and refuses keys it doesn't know
class _FilePart(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


# --------------------------------------------------------------------------------
# Options and Rating Scales
# --------------------------------------------------------------------------------
# One thing a choice item offers, or the one answer a scale has apart from its points
class Option(_FilePart):
    id    : StudyId
    label : StudyText

# The scale a statement is rated on: its points, and the words at its two ends or on every point
class RatingScale(_FilePart):
    """
    A file writes a scale one of two ways: `points` with `low` and `high` (the
    words at its ends), or `labels` alone (the words on every point). Either way
    the loaded scale has its size and its end words, so whatever draws it reads
    one shape.

    `apart` is one more answer that is not a point ("Didn't notice"). It is saved
    by its id, never as a number, so it can't be averaged with the points.
    """
    points : int = Field(ge=STUDY_RATING_MIN_POINTS, le=STUDY_RATING_MAX_POINTS)  # How many points it has
    start  : Literal[0, 1]                = 1     # The number of its first point (an answer is a point's number)
    low    : StudyText                            # The words at its first point ("Strongly disagree")
    high   : StudyText                            # The words at its last point ("Strongly agree")
    labels : tuple[StudyText, ...] | None = None  # The words on every point, when the file names them all
    apart  : Option | None                = None  # An answer apart from the points, saved by its id (None: it has none)

    # A scale that names every point takes its size and its end words from those names
    @model_validator(mode="before")
    @classmethod
    def named_points_set_the_ends(cls, data: object) -> object:
        if (not isinstance(data, dict)) or ("labels" not in data): return data
        if any(key in data for key in ("points", "low", "high")): raise ValueError("write a scale with `labels` for every point, or with `points`, `low`, and `high`, not both")

        labels = data["labels"]
        if (not isinstance(labels, list)) or (len(labels) == 0): return data
        return {**data, "points": len(labels), "low": labels[0], "high": labels[-1]}

    # The numbers an answer can be: one for each point
    @property
    def numbers(self) -> range:
        return range(self.start, self.start + self.points)


# --------------------------------------------------------------------------------
# Questionnaire Items
# --------------------------------------------------------------------------------
# When an item is asked: only once an earlier choice item has one of these answers
class ShowIf(_FilePart):
    item   : StudyId                                    # The choice item it waits on, somewhere before it in the file
    any_of : tuple[StudyId, ...] = Field(min_length=1)  # That item's options: picking any one of them asks this item

# What every item has: its id, whether it needs an answer, and when it is asked
class _Item(_FilePart):
    id       : StudyId               # What its answer is saved under
    required : bool          = True  # It needs an answer whenever it is asked
    show_if  : ShowIf | None = None  # Asked only after a certain answer to an earlier item (None: always asked)

# A statement rated on a scale: its own, or its section's
class RatingItem(_Item):
    type  : Literal["rating"]
    text  : OptionalText       = ""    # The statement ("" for a pair of opposite words, which its own scale's ends carry)
    scale : RatingScale | None = None  # Its own scale (None: the section's)

    # A rating with no statement is a pair of opposite words, which only its own scale can carry
    @model_validator(mode="after")
    def a_bare_rating_has_its_own_scale(self) -> Self:
        if (self.text == "") and (self.scale is None): raise ValueError(f"rating `{self.id}` needs `text`, or a `scale` of its own whose ends are the words rated")
        return self

# One option of several (`choice`), or any number of them (`multi_choice`)
class ChoiceItem(_Item):
    type    : Literal["choice", "multi_choice"]
    text    : StudyText
    options : tuple[Option, ...] = Field(min_length=2)

    # Answers are saved by option id, so the ids differ from each other
    @model_validator(mode="after")
    def option_ids_are_unique(self) -> Self:
        if len(set(self.option_ids)) != len(self.options): raise ValueError(f"every option id of `{self.id}` must be different")
        return self

    # The option ids, in order
    @property
    def option_ids(self) -> tuple[str, ...]:
        return tuple(option.id for option in self.options)

# Words typed in: one line, or a few
class TextItem(_Item):
    type : Literal["text"]
    text : StudyText
    long : bool = False  # A box of several lines, for a few sentences

# A number typed in
class NumberItem(_Item):
    type  : Literal["number"]
    text  : StudyText
    min   : float | None = None  # The least it may be (None: no limit)
    max   : float | None = None  # The most it may be (None: no limit)
    whole : bool         = True  # Only whole numbers (an age, a count)

    # A range nothing fits in would refuse every answer
    @model_validator(mode="after")
    def the_range_holds_a_number(self) -> Self:
        if (self.min is not None) and (self.max is not None) and (self.min > self.max): raise ValueError(f"`min` of `{self.id}` is above its `max`")
        return self

# Any item, told apart by its `type`
Item = Annotated[Union[RatingItem, ChoiceItem, TextItem, NumberItem], Field(discriminator="type")]


# --------------------------------------------------------------------------------
# Questionnaire Files
# --------------------------------------------------------------------------------
# A group of items under one heading, which can share one rating scale
class Section(_FilePart):
    title : OptionalText       = ""    # Its heading ("" for none)
    text  : OptionalText       = ""    # A paragraph under the heading ("" for none)
    scale : RatingScale | None = None  # The scale its rating items share (those without one of their own)
    items : tuple[Item, ...]   = Field(min_length=1)

    # Every rating has a scale to be drawn and checked with
    @model_validator(mode="after")
    def every_rating_has_a_scale(self) -> Self:
        for item in self.items:
            if isinstance(item, RatingItem) and (self.scale_of(item) is None): raise ValueError(f"rating `{item.id}` has no `scale`, and neither does its section")
        return self

    # The participant's page shows one section at a time, so each one always has a question to show
    @model_validator(mode="after")
    def some_item_is_always_asked(self) -> Self:
        if all(item.show_if is not None for item in self.items): raise ValueError("a section needs at least one item without `show_if`, so it always has a question to show")
        return self

    # The scale one of its rating items is rated on
    def scale_of(self, item: RatingItem) -> RatingScale | None:
        return self.scale if (item.scale is None) else item.scale

# One whole questionnaire file
class Questionnaire(_FilePart):
    description : StudyText                                              # What it is for, in a sentence or two, for researchers
    kind        : Literal["pre_session", "mid_session", "post_session"]  # When in a session it is meant for (the pickers group by it)
    version     : int = Field(ge=1)                                      # Raised by one whenever its questions or options change
    title       : StudyText                                              # The heading participants see
    intro       : OptionalText = ""                                      # A paragraph under it ("" for none)
    sections    : tuple[Section, ...] = Field(min_length=1)

    # Every item, in the file's order
    @property
    def items(self) -> tuple[Item, ...]:
        return tuple(item for section in self.sections for item in section.items)

    # Answers are saved by item id, so the ids differ across the whole questionnaire
    @model_validator(mode="after")
    def item_ids_are_unique(self) -> Self:
        item_ids = [item.id for item in self.items]
        if len(set(item_ids)) != len(item_ids): raise ValueError("every item id must be different, across all sections")
        return self

    # A condition reads the answer to a choice item the participant has already come to
    @model_validator(mode="after")
    def every_condition_reads_an_earlier_choice(self) -> Self:
        earlier: dict[str, Item] = {}
        for item in self.items:
            if item.show_if is not None:
                waits_on = earlier.get(item.show_if.item)
                if not isinstance(waits_on, ChoiceItem): raise ValueError(f"`show_if` of `{item.id}` must name a `choice` or `multi_choice` item that comes before it")
                if not set(item.show_if.any_of).issubset(waits_on.option_ids): raise ValueError(f"`show_if` of `{item.id}` names an option that `{waits_on.id}` doesn't have")
            earlier[item.id] = item
        return self


# --------------------------------------------------------------------------------
# Text Page Files
# --------------------------------------------------------------------------------
# A line of heading text, or a paragraph
class TextBlock(_FilePart):
    type : Literal["heading", "text"]
    text : StudyText

# A list of points
class ListBlock(_FilePart):
    type  : Literal["list"]
    items : tuple[StudyText, ...] = Field(min_length=1)

# Any block, told apart by its `type`
Block = Annotated[Union[TextBlock, ListBlock], Field(discriminator="type")]

# One whole text page file: a page of text with a Continue button
class TextPage(_FilePart):
    description : StudyText                         # What it is for, for researchers
    kind        : Literal["instructions", "break"]  # What the page is (the study pages name, draw, and group it by this)
    title       : StudyText                         # The heading participants see
    blocks      : tuple[Block, ...] = Field(min_length=1)

# A questionnaire or a text page: whichever kind of file a folder holds
StudyFile = TypeVar("StudyFile", Questionnaire, TextPage)


# ================================================================================
# Load the Library
# ================================================================================
# Read every file in one folder, in every language it has, refusing any a session couldn't use
def load_library(folder: Path, model: type[StudyFile]) -> dict[str, dict[str, StudyFile]]:
    """
    Returns each file by its id, and then by content language. The English file is
    always there. A translation is there when its file exists, and must keep
    everything but the wording (`_structure`). A language a file isn't translated
    into yet is only left out, so the library can hold a file whose translations
    are still being written. Starting a study session refuses a protocol whose
    files lack the account's language (`sessions.runnable_steps`), so nobody is
    shown another one. Only a pilot session may start, and it is shown the English
    file (`sessions.shown_file`).
    """
    library: dict[str, dict[str, StudyFile]] = {}
    for path in sorted(folder.glob("*.json")):
        if re.fullmatch(STUDY_ID_PATTERN, path.stem) is None: raise ValueError(f"{folder.name}/{path.name}: a file's name is its id, so it must be lowercase letters, digits, and underscores")
        english            = _read_file(path, model)
        library[path.stem] = {SOURCE_CONTENT: english}

        # Each translation that exists, checked against the English file
        for content in STUDY_TRANSLATIONS:
            translated_path = folder / content / path.name
            if not translated_path.is_file(): continue

            translation = _read_file(translated_path, model)
            if _structure(translation.model_dump()) != _structure(english.model_dump()):
                raise ValueError(f"{folder.name}/{content}/{path.name}: everything but its wording must match the English file's (ids, types, options, scales, conditions, and limits, in the same order)")
            library[path.stem][content] = translation

    # A translation left behind by a file that was renamed or removed
    for content in STUDY_TRANSLATIONS:
        for path in sorted((folder / content).glob("*.json")):
            if path.stem not in library: raise ValueError(f"{folder.name}/{content}/{path.name}: there is no English {folder.name}/{path.name} for it to translate")
    return library

# Read and check one file
def _read_file(path: Path, model: type[StudyFile]) -> StudyFile:
    try:                             return model.model_validate_json(path.read_text(encoding="utf-8"))
    except ValidationError as error: raise ValueError(f"{path.parent.name}/{path.name}: {error}") from error

# What a translation must keep of a file: everything but its wording
def _structure(value: object) -> object:
    """
    Text under a translated key becomes whether it is there at all, and a list of
    plain text (a scale's labels, a list block's points) keeps only its length. A
    list of ids (the options a condition names) is kept as it is.
    """
    if isinstance(value, dict):          return {key: _kept(key, item) for key, item in value.items()}
    if isinstance(value, (list, tuple)): return [("" if isinstance(item, str) else _structure(item)) for item in value]
    return value

# What a translation must keep of one key's value
def _kept(key: str, value: object) -> object:
    if key in STUDY_TRANSLATED_KEYS: return bool(value)
    if key in STUDY_ID_LIST_KEYS:    return list(value)
    return _structure(value)


# Every questionnaire and text page, by id and then by content language
QUESTIONNAIRES = load_library(STUDY_QUESTIONNAIRES_DIR, Questionnaire)
TEXT_PAGES     = load_library(STUDY_TEXT_PAGES_DIR,     TextPage)


# --------------------------------------------------------------------------------
# Client Views
# --------------------------------------------------------------------------------
# One questionnaire as a client draws it: every rating carries the scale it is rated on
def questionnaire_view(questionnaire: Questionnaire) -> dict[str, object]:
    """
    A file can give a section one scale for its ratings to share. A client gets each
    rating with its own copy of the scale it uses, and `shared` says that scale is
    its section's, so a client can draw the ratings that share one as a grid. The
    section's own `scale` is left out: nothing is left to read it.
    """
    view = questionnaire.model_dump(mode="json")
    for section, section_view in zip(questionnaire.sections, view["sections"]):
        del section_view["scale"]
        for item, item_view in zip(section.items, section_view["items"]):
            if isinstance(item, RatingItem): item_view.update({"scale": section.scale_of(item).model_dump(mode="json"), "shared": item.scale is None})
    return view

# The whole library as the researcher pages get it: every file, in each language it has
def library_view() -> dict[str, object]:
    return {
        "languages"      : list(STUDY_CONTENTS),
        "questionnaires" : [
            {"id": file_id, "kind": files[SOURCE_CONTENT].kind, "version": files[SOURCE_CONTENT].version, "translations": {content: questionnaire_view(file) for content, file in files.items()}}
            for file_id, files in QUESTIONNAIRES.items()
        ],
        "text_pages"     : [
            {"id": file_id, "kind": files[SOURCE_CONTENT].kind, "translations": {content: file.model_dump(mode="json") for content, file in files.items()}}
            for file_id, files in TEXT_PAGES.items()
        ],
    }


# ================================================================================
# Check Answers
# ================================================================================
# Find what is wrong with a participant's answers to one questionnaire (nothing: an empty result)
def answer_errors(questionnaire: Questionnaire, answers: dict[str, object]) -> dict[str, AnswerError]:
    """
    Answers come by item id. An answer is a point's number or the id of its scale's
    answer apart from the points (rating), an option's id (choice), a list of option
    ids (multi_choice), the words typed (text), or the number typed (number). An item
    left unanswered has no entry at all, so every entry must hold a real answer, and a
    required item must have an entry.

    An item that waits on an earlier answer (`show_if`) is asked only when that answer
    is one it names (`is_asked`). One that isn't asked takes no answer at all, so an
    entry for it is refused, and `required` doesn't apply to it.
    """
    items  = {item.id: (item, section) for section in questionnaire.sections for item in section.items}
    errors : dict[str, AnswerError] = {item_id: "unknown_item" for item_id in answers if item_id not in items}

    for item_id, (item, section) in items.items():
        # A question that wasn't asked takes no answer
        if not is_asked(item, answers):
            if item_id in answers: errors[item_id] = "invalid"

        # One that was is fine with no entry unless it is required; an entry must hold a real answer
        elif item_id not in answers:
            if item.required: errors[item_id] = "required"
        elif not _answers(item, section, answers[item_id]): errors[item_id] = "invalid"
    return errors

# Whether an item is asked, given the answers (one that waits on an earlier answer may not be)
def is_asked(item: Item, answers: dict[str, object]) -> bool:
    if item.show_if is None: return True

    # The earlier item's answer: one option's id, or a list of them (anything else names no option)
    given  = answers.get(item.show_if.item)
    picked = given if isinstance(given, list) else [given]
    return any(option_id in item.show_if.any_of for option_id in picked)

# Whether a value is a real answer to one item
def _answers(item: Item, section: Section, value: object) -> bool:
    # A point on the item's scale (`bool` is an `int` in Python, so the type is checked exactly),
    # or the one answer its scale has apart from the points
    if isinstance(item, RatingItem):
        scale = section.scale_of(item)
        return ((type(value) is int) and (value in scale.numbers)) or ((scale.apart is not None) and (value == scale.apart.id))

    # One of the options, or one or more of them with none repeated
    if isinstance(item, ChoiceItem) and (item.type == "choice"): return isinstance(value, str) and (value in item.option_ids)
    if isinstance(item, ChoiceItem):
        picked = isinstance(value, list) and (len(value) > 0) and all(isinstance(option_id, str) for option_id in value)
        return picked and (len(set(value)) == len(value)) and set(value).issubset(item.option_ids)

    # Some words, within the length limit
    if isinstance(item, TextItem): return isinstance(value, str) and (value.strip() != "") and (len(value) <= STUDY_ANSWER_MAX_CHARS)

    # A number of the kind asked for, within the item's limits
    is_number = (type(value) is int) or ((type(value) is float) and (not item.whole))
    return is_number and ((item.min is None) or (value >= item.min)) and ((item.max is None) or (value <= item.max))
