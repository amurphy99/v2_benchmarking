"""
The study library: its files, their checks, answer checking, and who reads it.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_study_library`

Questionnaires and text pages are JSON files, each with a translation per
content language (a file may still be waiting for one). These tests check that
no shipped translation is left in English, that the loader refuses a file a
session couldn't use (a translation that changes anything but wording, an item
without a scale, a condition that reads no earlier choice, an unknown key), that
a participant's answers are checked against the questionnaire they answer,
including which of its questions they were asked, and that only staff and
researchers read the library.

"""
from pathlib import Path

import json, tempfile, unittest

from django.contrib.auth import get_user_model
from django.test         import TestCase
from django.urls         import reverse

from rest_framework.test import APIClient

# From this project
from chat_app.models                 import Account
from chat_app.services.study.library import QUESTIONNAIRES, STUDY_ANSWER_MAX_CHARS, STUDY_CONTENTS, TEXT_PAGES, Questionnaire, TextPage, answer_errors, load_library, questionnaire_view

# A scale written each of the two ways a file can write one
AGREEMENT = {"points": 5, "low": "Disagree", "high": "Agree"}
FREQUENCY = {"labels": ["Never", "Sometimes", "Often"]}


# One questionnaire file with every kind of item (`changes` replace its top-level keys)
def questionnaire_file(**changes: object) -> dict[str, object]:
    return {
        "description" : "A questionnaire for the tests.",
        "kind"        : "mid_session",
        "version"     : 1,
        "title"       : "About the chat",
        "sections"    : [
            {
                "title" : "The avatar",
                "scale" : AGREEMENT,
                "items" : [
                    {"id": "listened", "type": "rating", "text": "The avatar listened."},
                    {"id": "cold_warm", "type": "rating", "scale": {"points": 7, "low": "Cold", "high": "Warm"}},
                    {"id": "effort",   "type": "rating", "text": "How much effort was it?", "scale": {"points": 11, "start": 0, "low": "None", "high": "A lot"}},
                ],
            },
            {
                "items" : [
                    {"id": "again",    "type": "choice",       "text": "Would you chat again?", "options": [{"id": "yes", "label": "Yes"}, {"id": "no", "label": "No"}]},
                    {"id": "devices",  "type": "multi_choice", "text": "What have you used?",   "options": [{"id": "phone", "label": "A phone"}, {"id": "speaker", "label": "A speaker"}], "required": False},
                    {"id": "age",      "type": "number",       "text": "How old are you?", "min": 18, "max": 120},
                    {"id": "hours",    "type": "number",       "text": "Hours a day?", "min": 0, "max": 24, "whole": False, "required": False},
                    {"id": "comments", "type": "text",         "text": "Anything else?", "required": False},
                ],
            },
        ],
        **changes,
    }

# A scale with one answer that is not a point
NOTICED = {"labels": ["Distracting", "Neither", "Helpful"], "apart": {"id": "didnt_notice", "label": "Didn't notice"}}

# One questionnaire file with questions that wait on earlier answers (`changes` as above)
def conditional_file(**changes: object) -> dict[str, object]:
    return {
        "description" : "A questionnaire with conditions, for the tests.",
        "kind"        : "post_session",
        "version"     : 1,
        "title"       : "About the session",
        "sections"    : [
            {
                "items" : [
                    {"id": "problems",   "type": "choice",       "text": "Any problems?",   "options": [{"id": "yes", "label": "Yes"}, {"id": "no", "label": "No"}, {"id": "not_sure", "label": "Not sure"}]},
                    {"id": "what",       "type": "text",         "text": "What happened?",  "show_if": {"item": "problems", "any_of": ["yes", "not_sure"]}},
                    {"id": "uses",       "type": "multi_choice", "text": "What for?",       "options": [{"id": "work", "label": "Work"}, {"id": "other", "label": "Other"}], "required": False},
                    {"id": "uses_other", "type": "text",         "text": "Please specify.", "show_if": {"item": "uses", "any_of": ["other"]}},
                ],
            },
            {"scale": NOTICED, "items": [{"id": "voice", "type": "rating", "text": "The avatar's voice"}]},
        ],
        **changes,
    }

# One text page file (`changes` replace its top-level keys)
def text_page_file(**changes: object) -> dict[str, object]:
    return {
        "description" : "A text page for the tests.",
        "kind"        : "break",
        "title"       : "A short break",
        "blocks"      : [{"type": "heading", "text": "Rest"}, {"type": "text", "text": "Take a moment."}, {"type": "list", "items": ["Stretch", "Drink"]}],
        **changes,
    }

# The same file with one section's item replaced (a copy: the original is left as it was)
def with_item(file: dict[str, object], section: int, item: int, **changes: object) -> dict[str, object]:
    copy = json.loads(json.dumps(file))
    copy["sections"][section]["items"][item].update(changes)
    return copy

# Every required item of `questionnaire_file`, answered
def full_answers(**changes: object) -> dict[str, object]:
    return {"listened": 4, "cold_warm": 7, "effort": 0, "again": "yes", "age": 67, **changes}


# ================================================================================
# The Shipped Files
# ================================================================================
class ShippedLibraryTests(unittest.TestCase):
    # No translation's heading is left in English (a file may still be waiting for a translation)
    def test_no_translated_heading_is_left_in_english(self) -> None:
        for library in (QUESTIONNAIRES, TEXT_PAGES):
            for file_id, files in library.items():
                for content in (set(files) - {"en"}): self.assertNotEqual(files[content].title, files["en"].title, f"{content}/{file_id}")


# ================================================================================
# Loading Files
# ================================================================================
class LibraryLoadingTests(unittest.TestCase):
    # A folder for one test's files, removed afterwards
    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory()
        self.folder    = Path(self.directory.name)
        self.addCleanup(self.directory.cleanup)

    # Write one file: the English one, or a translation in its content language's folder
    def write(self, name: str, data: dict[str, object], content: str | None = None) -> None:
        folder = self.folder if (content is None) else (self.folder / content)
        folder.mkdir(exist_ok=True)
        (folder / name).write_text(json.dumps(data), encoding="utf-8")

    # A file is loaded in each language it has, by its file name
    def test_a_file_loads_in_each_language_it_has(self) -> None:
        self.write("after_chat.json", questionnaire_file())
        self.write("after_chat.json", questionnaire_file(title="Zum Gespräch"), content="de")

        library = load_library(self.folder, Questionnaire)
        self.assertEqual(list(library), ["after_chat"])
        self.assertEqual(set(library["after_chat"]), {"en", "de"})
        self.assertEqual(library["after_chat"]["de"].title, "Zum Gespräch")

    # A scale written with a label for every point takes its size and end words from them
    def test_a_named_scale_sets_its_points_and_ends(self) -> None:
        self.write("named.json", questionnaire_file(sections=[{"scale": FREQUENCY, "items": [{"id": "often", "type": "rating", "text": "I chat."}]}]))
        scale = load_library(self.folder, Questionnaire)["named"]["en"].sections[0].scale
        self.assertEqual((scale.points, scale.low, scale.high, scale.labels), (3, "Never", "Often", ("Never", "Sometimes", "Often")))

    # A translation may reword everything a participant reads
    def test_a_translation_may_change_every_wording(self) -> None:
        german = with_item(questionnaire_file(title="Zum Gespräch"), 1, 0, text="Würden Sie wieder chatten?", options=[{"id": "yes", "label": "Ja"}, {"id": "no", "label": "Nein"}])
        german["sections"][0].update({"title": "Der Avatar", "scale": {"points": 5, "low": "Stimme nicht zu", "high": "Stimme zu"}})
        self.write("after_chat.json", questionnaire_file())
        self.write("after_chat.json", german, content="de")
        self.assertEqual(load_library(self.folder, Questionnaire)["after_chat"]["de"].sections[0].scale.low, "Stimme nicht zu")

    # A translation that changes an id, an option, a scale, a limit, or its version is refused
    def test_a_translation_that_changes_more_than_wording_is_refused(self) -> None:
        english = questionnaire_file()
        changed = {
            "an item id"      : with_item(english, 0, 0, id="heard"),
            "an option id"    : with_item(english, 1, 0, options=[{"id": "ja", "label": "Ja"}, {"id": "no", "label": "Nein"}]),
            "a scale's size"  : with_item(english, 0, 1, scale={"points": 5, "low": "Kalt", "high": "Warm"}),
            "a scale's start" : with_item(english, 0, 2, scale={"points": 11, "start": 1, "low": "Keine", "high": "Viel"}),
            "a limit"         : with_item(english, 1, 2, min=16),
            "what is needed"  : with_item(english, 1, 4, required=True),
            "a missing text"  : with_item(english, 0, 0, text="", scale=AGREEMENT),
            "its version"     : questionnaire_file(version=2),
        }
        self.write("after_chat.json", english)
        for what, german in changed.items():
            self.write("after_chat.json", german, content="de")
            with self.assertRaisesRegex(ValueError, "de/after_chat.json", msg=what): load_library(self.folder, Questionnaire)

    # A translation whose English file is gone is refused, naming it
    def test_a_translation_without_its_english_file_is_refused(self) -> None:
        self.write("after_chat.json", questionnaire_file())
        self.write("renamed.json",    questionnaire_file(), content="el")
        with self.assertRaisesRegex(ValueError, "el/renamed.json"): load_library(self.folder, Questionnaire)

    # A file's name is its id, so a name that can't be one is refused
    def test_a_file_name_that_is_not_an_id_is_refused(self) -> None:
        self.write("After-Chat.json", questionnaire_file())
        with self.assertRaisesRegex(ValueError, "After-Chat.json"): load_library(self.folder, Questionnaire)

    # A file a session couldn't use is refused, naming the file
    def test_a_broken_questionnaire_is_refused(self) -> None:
        english = questionnaire_file()
        broken  = {
            "an unknown key"        : questionnaire_file(colour="blue"),
            "an unknown kind"       : questionnaire_file(kind="whenever"),
            "an unknown item type"  : with_item(english, 1, 0, type="dropdown"),
            "a repeated item id"    : with_item(english, 1, 0, id="listened"),
            "a repeated option id"  : with_item(english, 1, 0, options=[{"id": "yes", "label": "Yes"}, {"id": "yes", "label": "No"}]),
            "one option only"       : with_item(english, 1, 0, options=[{"id": "yes", "label": "Yes"}]),
            "a rating with nothing" : with_item(english, 0, 0, text=""),
            "a scale written twice" : with_item(english, 0, 1, scale={"points": 3, "low": "Cold", "high": "Warm", "labels": ["Cold", "Mild", "Warm"]}),
            "a scale of one point"  : with_item(english, 0, 1, scale={"labels": ["Warm"]}),
            "a range nothing fits"  : with_item(english, 1, 2, min=120, max=18),
            "no sections"           : questionnaire_file(sections=[]),
        }
        for what, data in broken.items():
            self.write("after_chat.json", data)
            with self.assertRaisesRegex(ValueError, "after_chat.json", msg=what): load_library(self.folder, Questionnaire)

    # A condition names options of an earlier choice item, and a section always has a question
    def test_a_condition_must_read_an_earlier_choice(self) -> None:
        english = conditional_file()
        self.write("after_session.json", english)
        loaded = load_library(self.folder, Questionnaire)["after_session"]["en"]
        self.assertEqual((loaded.items[1].show_if.item, loaded.items[1].show_if.any_of), ("problems", ("yes", "not_sure")))

        broken = {
            "an item that isn't there"   : with_item(english, 0, 1, show_if={"item": "trouble", "any_of": ["yes"]}),
            "an item that comes later"   : with_item(english, 0, 1, show_if={"item": "uses", "any_of": ["other"]}),
            "itself"                     : with_item(english, 0, 1, show_if={"item": "what", "any_of": ["yes"]}),
            "an item that is no choice"  : with_item(english, 1, 0, show_if={"item": "what", "any_of": ["yes"]}),
            "an option it doesn't have"  : with_item(english, 0, 1, show_if={"item": "problems", "any_of": ["yes", "maybe"]}),
            "no options at all"          : with_item(english, 0, 1, show_if={"item": "problems", "any_of": []}),
            "a section of nothing else"  : with_item(english, 1, 0, show_if={"item": "problems", "any_of": ["yes"]}),
        }
        for what, data in broken.items():
            self.write("after_session.json", data)
            with self.assertRaisesRegex(ValueError, "after_session.json", msg=what): load_library(self.folder, Questionnaire)

    # A translation rewords a scale's answer apart, and keeps its id and every condition as they are
    def test_a_translation_keeps_conditions_and_the_answer_apart(self) -> None:
        english = conditional_file()
        german  = conditional_file(title="Zur Sitzung")
        german["sections"][1]["scale"] = {"labels": ["Störend", "Weder noch", "Hilfreich"], "apart": {"id": "didnt_notice", "label": "Nicht bemerkt"}}
        self.write("after_session.json", english)
        self.write("after_session.json", german, content="de")
        self.assertEqual(load_library(self.folder, Questionnaire)["after_session"]["de"].sections[1].scale.apart.label, "Nicht bemerkt")

        changed = {
            "a condition's options" : with_item(english, 0, 1, show_if={"item": "problems", "any_of": ["yes", "no"]}),
            "a condition's item"    : with_item(english, 0, 3, show_if={"item": "problems", "any_of": ["yes"]}),
            "a condition dropped"   : with_item(english, 0, 1, show_if=None),
            "the answer's id"       : conditional_file(sections=[english["sections"][0], {**english["sections"][1], "scale": {**NOTICED, "apart": {"id": "unseen", "label": "Nicht bemerkt"}}}]),
            "the answer dropped"    : conditional_file(sections=[english["sections"][0], {**english["sections"][1], "scale": {"labels": NOTICED["labels"]}}]),
        }
        for what, translation in changed.items():
            self.write("after_session.json", translation, content="de")
            with self.assertRaisesRegex(ValueError, "de/after_session.json", msg=what): load_library(self.folder, Questionnaire)

    # A rating whose section has no scale needs one of its own
    def test_a_rating_without_any_scale_is_refused(self) -> None:
        self.write("after_chat.json", questionnaire_file(sections=[{"items": [{"id": "listened", "type": "rating", "text": "The avatar listened."}]}]))
        with self.assertRaisesRegex(ValueError, "listened"): load_library(self.folder, Questionnaire)

    # A text page's translation keeps its blocks: their kinds, their order, and each list's length
    def test_a_text_page_translation_keeps_its_blocks(self) -> None:
        german = [{"type": "heading", "text": "Pause"}, {"type": "text", "text": "Einen Moment."}, {"type": "list", "items": ["Strecken", "Trinken"]}]
        self.write("rest.json", text_page_file())
        self.write("rest.json", text_page_file(title="Kurze Pause", blocks=german), content="de")
        self.assertEqual(load_library(self.folder, TextPage)["rest"]["de"].blocks[2].items, ("Strecken", "Trinken"))

        for blocks in (german[:2], [german[1], german[0], german[2]], [*german[:2], {"type": "list", "items": ["Strecken"]}]):
            self.write("rest.json", text_page_file(blocks=blocks), content="de")
            with self.assertRaisesRegex(ValueError, "de/rest.json"): load_library(self.folder, TextPage)

    # A text page says what it is, instructions or a break, and its translation says the same
    def test_a_text_page_has_a_kind_its_translation_keeps(self) -> None:
        self.write("rest.json", text_page_file())
        self.assertEqual(load_library(self.folder, TextPage)["rest"]["en"].kind, "break")

        # A translation of another kind, then an English file with no kind, or one that isn't a kind
        self.write("rest.json", text_page_file(kind="instructions"), content="de")
        with self.assertRaisesRegex(ValueError, "de/rest.json"): load_library(self.folder, TextPage)
        for broken in ({key: value for key, value in text_page_file().items() if key != "kind"}, text_page_file(kind="nap")):
            self.write("rest.json", broken)
            with self.assertRaisesRegex(ValueError, "rest.json"): load_library(self.folder, TextPage)


# ================================================================================
# What a Client Draws
# ================================================================================
class QuestionnaireViewTests(unittest.TestCase):
    # Every rating carries the scale it is rated on, and says whether that is its section's
    def test_each_rating_carries_its_scale(self) -> None:
        view    = questionnaire_view(Questionnaire.model_validate(questionnaire_file()))
        ratings = {item["id"]: item for item in view["sections"][0]["items"]}
        self.assertEqual(ratings["listened"],  {"id": "listened",  "required": True, "show_if": None, "type": "rating", "text": "The avatar listened.", "shared": True,  "scale": {"points": 5, "start": 1, "low": "Disagree", "high": "Agree", "labels": None, "apart": None}})
        self.assertEqual(ratings["cold_warm"], {"id": "cold_warm", "required": True, "show_if": None, "type": "rating", "text": "",                     "shared": False, "scale": {"points": 7, "start": 1, "low": "Cold",     "high": "Warm",  "labels": None, "apart": None}})
        self.assertEqual(ratings["effort"]["scale"]["start"], 0)

    # An item carries its condition, and a rating its scale's answer apart from the points
    def test_a_condition_and_an_answer_apart_are_sent(self) -> None:
        view = questionnaire_view(Questionnaire.model_validate(conditional_file()))
        self.assertEqual(view["sections"][0]["items"][1]["show_if"], {"item": "problems", "any_of": ["yes", "not_sure"]})
        self.assertEqual(view["sections"][1]["items"][0]["scale"]["apart"], {"id": "didnt_notice", "label": "Didn't notice"})

    # A section keeps its heading and items, and its scale goes with the ratings that use it
    def test_a_section_has_no_scale_of_its_own(self) -> None:
        view = questionnaire_view(Questionnaire.model_validate(questionnaire_file()))
        self.assertEqual(set(view["sections"][0]), {"title", "text", "items"})
        self.assertEqual(view["sections"][1]["items"][2], {"id": "age", "required": True, "show_if": None, "type": "number", "text": "How old are you?", "min": 18.0, "max": 120.0, "whole": True})


# ================================================================================
# Checking Answers
# ================================================================================
class AnswerCheckingTests(unittest.TestCase):
    # The test questionnaire, loaded as a file would be
    def setUp(self) -> None:
        self.questionnaire = Questionnaire.model_validate(questionnaire_file())

    # What is wrong with one set of answers
    def errors(self, answers: dict[str, object]) -> dict[str, str]:
        return answer_errors(self.questionnaire, answers)

    # Every required item answered is enough, and every optional answer may be given too
    def test_real_answers_pass(self) -> None:
        self.assertEqual(self.errors(full_answers()), {})
        self.assertEqual(self.errors(full_answers(devices=["phone", "speaker"], hours=1.5, comments="It was fun.")), {})

    # A required item with no entry is missing; an optional one is not
    def test_a_required_item_needs_an_answer(self) -> None:
        answers = full_answers()
        del answers["again"]
        self.assertEqual(self.errors(answers), {"again": "required"})
        self.assertEqual(self.errors({}), {"listened": "required", "cold_warm": "required", "effort": "required", "again": "required", "age": "required"})

    # A rating is a whole point on its item's scale, which may start at zero
    def test_a_rating_must_be_a_point_on_its_scale(self) -> None:
        for good in ({"listened": 1}, {"listened": 5}, {"cold_warm": 7}, {"effort": 0}, {"effort": 10}):
            self.assertEqual(self.errors(full_answers(**good)), {}, good)
        for bad in ({"listened": 0}, {"listened": 6}, {"listened": True}, {"listened": 3.0}, {"listened": "3"}, {"effort": 11}, {"cold_warm": None}):
            self.assertEqual(self.errors(full_answers(**bad)), {key: "invalid" for key in bad}, bad)

    # A choice is one of its options' ids
    def test_a_choice_must_be_one_of_its_options(self) -> None:
        for bad in ("maybe", "Yes", "", ["yes"], 1, None):
            self.assertEqual(self.errors(full_answers(again=bad)), {"again": "invalid"}, bad)

    # A multiple choice is a list of one or more of its options' ids, none repeated
    def test_a_multiple_choice_must_be_some_of_its_options(self) -> None:
        self.assertEqual(self.errors(full_answers(devices=["speaker"])), {})
        for bad in ([], ["phone", "phone"], ["phone", "car"], "phone", [1], [["phone"]], None):
            self.assertEqual(self.errors(full_answers(devices=bad)), {"devices": "invalid"}, bad)

    # A number is of the kind asked for and inside the item's limits
    def test_a_number_must_fit_its_item(self) -> None:
        for good in ({"age": 18}, {"age": 120}, {"hours": 0}, {"hours": 7.5}, {"hours": 24}):
            self.assertEqual(self.errors(full_answers(**good)), {}, good)
        for bad in ({"age": 17}, {"age": 121}, {"age": 67.5}, {"age": True}, {"age": "67"}, {"hours": 24.5}, {"hours": -1}, {"hours": None}):
            self.assertEqual(self.errors(full_answers(**bad)), {key: "invalid" for key in bad}, bad)

    # Typed words can't be blank or longer than the limit
    def test_typed_words_must_be_there_and_fit(self) -> None:
        self.assertEqual(self.errors(full_answers(comments="x" * STUDY_ANSWER_MAX_CHARS)), {})
        for bad in ("", "   ", "x" * (STUDY_ANSWER_MAX_CHARS + 1), 12, ["words"]):
            self.assertEqual(self.errors(full_answers(comments=bad)), {"comments": "invalid"}, str(bad)[:20])

    # An answer to a question the questionnaire doesn't ask is refused
    def test_an_answer_to_no_question_is_refused(self) -> None:
        self.assertEqual(self.errors(full_answers(favourite_colour="blue")), {"favourite_colour": "unknown_item"})

    # A question that waits on an earlier answer is asked, and needed, only after one it names
    def test_a_question_is_asked_only_after_the_answer_it_waits_on(self) -> None:
        check = lambda answers: answer_errors(Questionnaire.model_validate(conditional_file()), {"voice": 2, **answers})

        # Not asked: nothing is needed, and an entry for it is refused
        self.assertEqual(check({"problems": "no"}), {})
        self.assertEqual(check({"problems": "no", "what": "Nothing."}), {"what": "invalid"})
        self.assertEqual(check({}), {"problems": "required"})

        # Asked: it needs its answer like any other question
        for answer in ("yes", "not_sure"):
            self.assertEqual(check({"problems": answer}), {"what": "required"}, answer)
            self.assertEqual(check({"problems": answer, "what": "The sound cut out."}), {}, answer)

        # One of several options picked is enough to ask
        self.assertEqual(check({"problems": "no", "uses": ["work"]}), {})
        self.assertEqual(check({"problems": "no", "uses": ["work", "other"]}), {"uses_other": "required"})
        self.assertEqual(check({"problems": "no", "uses": ["other"], "uses_other": "Cooking."}), {})
        self.assertEqual(check({"problems": "no", "uses": ["work"], "uses_other": "Cooking."}), {"uses_other": "invalid"})

    # A scale's answer apart from its points is given by its id, and only where the scale has one
    def test_a_rating_may_be_its_scales_answer_apart(self) -> None:
        check = lambda voice: answer_errors(Questionnaire.model_validate(conditional_file()), {"problems": "no", "voice": voice})
        for good in (1, 3, "didnt_notice"): self.assertEqual(check(good), {}, good)
        for bad in (0, 4, "didnt", "Didn't notice", ["didnt_notice"], None): self.assertEqual(check(bad), {"voice": "invalid"}, bad)
        self.assertEqual(self.errors(full_answers(listened="didnt_notice")), {"listened": "invalid"})


# ================================================================================
# Reading the Library
# ================================================================================
# Staff and researchers read the library; nobody else does
class LibraryEndpointTests(TestCase):
    # One login of each kind
    def setUp(self) -> None:
        User = get_user_model()
        self.staff      = User.objects.create_user(username="library_staff", is_staff=True)
        self.researcher = User.objects.create_user(username="library_researcher")
        self.caregiver  = User.objects.create_user(username="library_caregiver")
        self.patient    = User.objects.create_user(username="library_patient")
        for user, role in ((self.researcher, "researcher"), (self.caregiver, "caregiver"), (self.patient, "patient")): Account.objects.create(user=user, role=role)

        self.api = APIClient()
        self.url = reverse("study_library")

    # The response lists the languages, and every file whole in each language it has
    def test_staff_and_researchers_read_every_file(self) -> None:
        for user in (self.staff, self.researcher):
            self.api.force_authenticate(user=user)
            response = self.api.get(self.url)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.data["languages"], list(STUDY_CONTENTS))
            self.assertEqual([file["id"] for file in response.data["questionnaires"]], list(QUESTIONNAIRES))
            self.assertEqual([file["id"] for file in response.data["text_pages"]],     list(TEXT_PAGES))

        # One questionnaire, as the pages get it: its kind and version, and each language's sections
        sample  = next(file for file in response.data["questionnaires"] if file["id"] == "sample_mid_session")
        english = sample["translations"]["en"]
        self.assertEqual((sample["kind"], sample["version"]), ("mid_session", 1))
        self.assertEqual(set(sample["translations"]), set(STUDY_CONTENTS))
        self.assertEqual(english["sections"][0]["items"][0]["scale"], {"points": 5, "start": 1, "low": "Strongly disagree", "high": "Strongly agree", "labels": None, "apart": None})
        self.assertEqual(sample["translations"]["de"]["sections"][0]["items"][0]["text"], "Der Avatar hat verstanden, was ich gesagt habe.")

        # One text page: its kind beside its id, and each language's blocks as its file writes them
        pages = {file["id"]: file for file in response.data["text_pages"]}
        self.assertEqual((pages["sample_break"]["kind"], pages["sample_instructions"]["kind"]), ("break", "instructions"))
        self.assertEqual(set(pages["sample_break"]["translations"]["el"]), {"description", "kind", "title", "blocks"})

    # A caregiver, a participant, and a logged-out visitor are refused
    def test_everyone_else_is_refused(self) -> None:
        for user in (self.caregiver, self.patient):
            self.api.force_authenticate(user=user)
            self.assertEqual(self.api.get(self.url).status_code, 403)

        self.api.force_authenticate(user=None)
        self.assertEqual(self.api.get(self.url).status_code, 401)
