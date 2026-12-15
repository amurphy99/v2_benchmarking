"""Save activity drafts and publish reviewed, resolved state snapshots."""
import logging

from django.db import transaction
from django.utils import timezone

from .composition import BINDING_KEY, MAX_ACTIVITY_STATES, compose_activity
from .schema import CLOSE_SESSION_STATE, MAX_VARIABLES, validate_variable_values, normalize_saved_values
from ...models import Activity, ActivityStateBinding, RAGInstructions
from .activity_definitions import DefinitionConflict, check_revision
from .. import logging_utils as lu

logger = logging.getLogger(__name__)


@transaction.atomic
def save_activity(data, *, activity_id=None, expected_revision=None):
    """Replace a draft's ordered bindings without modifying shared state definitions."""
    if activity_id is None:
        activity = Activity.objects.create(name=data["name"])
    else:
        activity = Activity.objects.select_for_update().get(pk=activity_id)
        check_revision(activity, expected_revision)
        activity.variable_values = normalize_saved_values(activity.variable_values)
        if data.get("name", activity.name) != activity.name:
            raise ValueError("The activity identifier cannot be changed.")
        activity.revision += 1
    for key in ("title", "description", "variable_values"):
        if key in data:
            setattr(activity, key, data[key])
    validate_variable_values(activity.variable_values, max_variables=MAX_ACTIVITY_STATES * MAX_VARIABLES)

    if "bindings" in data:
        bindings = data["bindings"]
        if len(bindings) > MAX_ACTIVITY_STATES:
            raise ValueError(f"An activity can contain at most {MAX_ACTIVITY_STATES} states.")
        keys = [item["key"] for item in bindings]
        if len(keys) != len(set(keys)) or any(not BINDING_KEY.fullmatch(key) or key == CLOSE_SESSION_STATE for key in keys):
            raise ValueError("State keys must be unique lowercase identifiers; close_session is reserved.")
        ids = {item["instruction_id"] for item in bindings}
        if RAGInstructions.objects.filter(pk__in=ids).count() != len(ids):
            raise ValueError("One of the selected shared states no longer exists. Reload the library.")
        for item in bindings:
            validate_variable_values(item.get("variable_values", {}))
        # Replacing draft bindings is safe: published activities retain their own
        # resolved snapshots, and state progress is never stored on a shared template.
        activity.state_bindings.all().delete()
        ActivityStateBinding.objects.bulk_create([ActivityStateBinding(
            activity=activity, instruction_id=item["instruction_id"], key=item["key"],
            instruction_order=index + 1, enabled=item.get("enabled", True), variable_values=item.get("variable_values", {}),
        ) for index, item in enumerate(bindings)])
    activity.save()
    return activity


@transaction.atomic
def preview_activity(activity, expected_revision):
    """Resolve published templates for a saved activity draft and return review guards."""
    # Read draft values and bindings under the same activity lock used by saves;
    # a concurrent editor must not produce a preview mixing two draft revisions.
    activity = Activity.objects.select_for_update().get(pk=activity.pk)
    check_revision(activity, expected_revision)
    bindings = list(activity.state_bindings.all().values("instruction_id", "key", "enabled", "variable_values"))
    for item in bindings:
        item["variable_values"] = normalize_saved_values(item["variable_values"])
    sources = {row.pk: row for row in RAGInstructions.objects.filter(pk__in={item["instruction_id"] for item in bindings})}
    for item in bindings:
        source = sources[item["instruction_id"]]
        item["published_revision"] = source.published_revision
        item["publication"] = source.published_definition
    values = normalize_saved_values(activity.variable_values)
    states = compose_activity(bindings, values)
    return {"activity_revision": activity.revision, "name": activity.name, "title": activity.title,
            "description": activity.description, "variable_values": values,
            "source_revisions": {row["name"]: row["revision"] for row in states}, "states": states}


@transaction.atomic
def publish_activity(activity_id, expected_revision, source_revisions, user):
    """Publish exactly the template revisions reviewed in the latest activity preview."""
    activity = Activity.objects.select_for_update().get(pk=activity_id)
    snapshot = preview_activity(activity, expected_revision)
    if snapshot["source_revisions"] != source_revisions:
        raise DefinitionConflict("A shared state was published again. Preview the activity again before publishing.")
    if snapshot == activity.published_definition:
        return activity
    if activity.published_revision == activity.revision:
        # Adopting a newer shared state creates a new activity version even when
        # the researcher did not otherwise edit the activity draft.
        activity.revision += 1
        snapshot["activity_revision"] = activity.revision
    activity.published_definition = snapshot
    activity.published_revision = activity.revision
    activity.published_at = timezone.now()
    activity.published_by = user
    activity.save(update_fields=["revision", "published_definition", "published_revision", "published_at", "published_by"])
    logger.info(f"{lu.CYAN}[ActivityComposer] Published activity=%s revision=%s states=%s.{lu.RESET}",
                activity.pk, activity.revision, len(snapshot["states"]))
    return activity
