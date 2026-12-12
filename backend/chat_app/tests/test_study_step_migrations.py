"""
Data migrations that rewrite saved study steps, run on rows built the usual way.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_study_step_migrations`

A protocol's steps, and each session's own copy of them, are saved as written:
each chat step names its chat type and its variant. When a scenario moves to
another chat type, a migration renames it in every saved step, so a protocol
that is already designed still runs. These tests run that migration's two
functions on a protocol and a session built the way the study pages build them.

"""
from importlib import import_module

from django.apps import apps

# From this project
from chat_app.models                    import StudyProtocol, StudyStep
from chat_app.tests.test_study_sessions import ALL_OFF, QUESTIONNAIRE, StudySessionTestCase, chat_step

# The migration that moved two scenarios to `negotiation` (imported by name, which starts with a digit)
NEGOTIATION_MIGRATION = import_module("chat_app.migrations.0016_negotiation_chat_steps")


# A planning chat step of one chat type and scenario, with some of its other keys replaced
def planning_step(chat_type: str, variant: str, **changes: object) -> dict[str, object]:
    return chat_step(chat_type=chat_type, variant=variant, **changes)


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
