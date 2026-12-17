"""
Data migrations that rewrite saved study steps, run on rows built the usual way.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_study_step_migrations`

A protocol's steps, and each session's own copy of them, are saved as written:
each chat step names its chat type, its variant, and everything else its chat
runs with. When a scenario moves to another chat type, or every chat step gains
a setting, a migration rewrites every saved step, so a protocol that is already
designed still runs. These tests run each such migration's two functions on a
protocol and a session built the way the study pages build them.

"""
from importlib import import_module

from django.apps import apps

# From this project
from chat_app.models                    import StudyProtocol, StudyStep
from chat_app.tests.test_study_sessions import ALL_OFF, QUESTIONNAIRE, StudySessionTestCase, chat_step

# The migration that moved two scenarios to `negotiation`, and the one that gave every chat step the level of
# its avatar's prop (imported by name, which starts with a digit)
NEGOTIATION_MIGRATION = import_module("chat_app.migrations.0016_negotiation_chat_steps")
PROP_MIGRATION        = import_module("chat_app.migrations.0018_prop_step_setting")


# A chat step of one chat type whose avatar has a prop, with some of its other keys replaced
# (its prop is at the level its condition starts it at: in use with cues, and only shown without them)
def planning_step(chat_type: str, variant: str, **changes: object) -> dict[str, object]:
    step = chat_step(chat_type=chat_type, variant=variant, **changes)
    return {**step, "prop": "used" if (step["condition"] == "cues") else "shown"}

# A step as it was saved before the setting existed
def without_prop(step: dict[str, object]) -> dict[str, object]:
    return {key: value for key, value in step.items() if key != "prop"}


# ================================================================================
# The Scenarios That Moved to Negotiation
# ================================================================================
class NegotiationStepMigrationTests(StudySessionTestCase):
    # A protocol, and a session started from it: each moved scenario, a planning scenario that stayed, and a questionnaire
    def setUp(self) -> None:
        super().setUp()
        self.steps = [
            QUESTIONNAIRE,
            planning_step("negotiation",          "hotel_room"),
            planning_step("cooperative_planning", "dinner_party"),
            planning_step("negotiation",          "flight_rebooking", condition="no_cues", features=ALL_OFF, show_reveal=True),
        ]
        self.start(self.steps)

    # Every saved copy of the steps: the protocol's, and the session's own
    def saved_steps(self) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
        return StudyProtocol.objects.get().steps, [step.config for step in StudyStep.objects.order_by("position")]

    # Going back gives what was saved before the scenarios moved; going forward renames those steps, and only those
    def test_the_moved_scenarios_steps_name_their_new_chat_type(self) -> None:
        before = [QUESTIONNAIRE, {**self.steps[1], "chat_type": "cooperative_planning"}, self.steps[2], {**self.steps[3], "chat_type": "cooperative_planning"}]

        NEGOTIATION_MIGRATION.move_back(apps, None)
        self.assertEqual(self.saved_steps(), (before, before))

        NEGOTIATION_MIGRATION.move_to_negotiation(apps, None)
        self.assertEqual(self.saved_steps(), (self.steps, self.steps))

    # Run again, it changes nothing: a step that already names `negotiation` is left alone
    def test_running_it_twice_changes_nothing_more(self) -> None:
        NEGOTIATION_MIGRATION.move_to_negotiation(apps, None)
        self.assertEqual(self.saved_steps(), (self.steps, self.steps))


# ================================================================================
# The Prop's Level
# ================================================================================
class PropStepMigrationTests(StudySessionTestCase):
    # A protocol, and a session started from it: a step of each chat type with a prop (with cues and without), the
    # task whose avatar has none, and a questionnaire
    def setUp(self) -> None:
        super().setUp()
        self.steps = [
            QUESTIONNAIRE,
            planning_step("cooperative_planning", "dinner_party"),
            planning_step("map_task",             "demo",       condition="no_cues", features=ALL_OFF),
            planning_step("negotiation",          "hotel_room", condition="no_cues", features={**ALL_OFF, "state_lights": True}),
            chat_step(),
        ]
        self.start(self.steps)

    # Every saved copy of the steps: the protocol's, and the session's own
    def saved_steps(self) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
        return StudyProtocol.objects.get().steps, [step.config for step in StudyStep.objects.order_by("position")]

    # Going back takes the level out of every chat step, and only out of those; going forward gives each one the level
    # its condition starts it at (in use with cues, shown without), and `none` to the task whose avatar has no prop
    def test_each_chat_step_gets_the_level_its_condition_starts_at(self) -> None:
        before = [QUESTIONNAIRE, *(without_prop(step) for step in self.steps[1:])]

        PROP_MIGRATION.remove_setting(apps, None)
        self.assertEqual(self.saved_steps(), (before, before))

        PROP_MIGRATION.add_setting(apps, None)
        self.assertEqual(self.saved_steps(), (self.steps, self.steps))
        self.assertEqual([step["prop"] for step in self.saved_steps()[0][1:]], ["used", "shown", "shown", "none"])

    # Run again, it changes nothing
    def test_running_it_twice_changes_nothing_more(self) -> None:
        PROP_MIGRATION.add_setting(apps, None)
        self.assertEqual(self.saved_steps(), (self.steps, self.steps))
