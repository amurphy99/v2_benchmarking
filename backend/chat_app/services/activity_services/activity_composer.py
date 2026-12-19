"""Save activity drafts and publish reviewed, resolved state snapshots."""
import logging

from django.db import transaction
from django.utils import timezone

from .composition import BINDING_KEY, MAX_ACTIVITY_STATES, compose_activity
from .schema import CLOSE_SESSION_STATE, MAX_VARIABLES, validate_variable_values, normalize_saved_values
from ...models import Activity, ActivityStateBinding, InstructionCompilationJob, RAGInstructions
from .activity_definitions import DefinitionConflict, check_revision
from .activity_state_specs import set_custom_spec, spec_is_current
from .. import logging_utils as lu

logger = logging.getLogger(__name__)


def _save_bindings(activity, bindings, *, activity_values_changed=False):
    """Keep placement IDs and custom goals stable through saves, reordering, and renaming."""
    previous = list(activity.state_bindings.select_for_update().all())
    by_id, by_key = {row.pk: row for row in previous}, {row.key: row for row in previous}
    sources = {row.pk: row for row in RAGInstructions.objects.filter(pk__in={item["instruction_id"] for item in bindings})}
    if len(sources) != len({item["instruction_id"] for item in bindings}):
        raise ValueError("One of the selected shared states no longer exists. Reload the library.")

    # Temporarily move existing keys/orders out of the valid input range so swaps
    # cannot violate uniqueness. The transaction restores them or rolls back fully.
    for index, binding in enumerate(previous):
        binding.key, binding.instruction_order = f"_draft_{binding.pk}", MAX_ACTIVITY_STATES + index + 1
        binding.save(update_fields=["key", "instruction_order"])
    kept = set()
    for index, item in enumerate(bindings):
        binding = by_id.get(item["id"]) if item.get("id") else by_key.get(item["key"])
        if item.get("id") and binding is None:
            raise ValueError("A state placement does not belong to this activity. Reload it before saving.")
        if binding is not None and binding.pk in kept:
            raise ValueError("Each state placement can appear only once. Add another state to reuse its instructions.")
        is_new = binding is None
        binding = binding or ActivityStateBinding(activity=activity)
        values = item.get("variable_values", {})
        validate_variable_values(values)
        source_changed = not is_new and binding.instruction_id != item["instruction_id"]
        inputs_changed = not is_new and (source_changed or normalize_saved_values(binding.variable_values) != values or activity_values_changed)
        binding.activity, binding.instruction = activity, sources[item["instruction_id"]]
        binding.key, binding.instruction_order = item["key"], index + 1
        binding.enabled, binding.variable_values = item.get("enabled", True), values
        if is_new and item.get("copy_from"):
            original = ActivityStateBinding.objects.filter(pk=item["copy_from"], instruction_id=binding.instruction_id).first()
            if original is None:
                raise ValueError("The state being copied is no longer available.")
            binding.draft_spec, binding.spec_fingerprint = original.draft_spec, original.spec_fingerprint
            binding.compilation_status = "ready" if binding.draft_spec else "not_requested"
        if source_changed:
            set_custom_spec(binding, None)
        if inputs_changed and not source_changed and (binding.draft_spec or binding.compilation_status in {"queued", "running"}):
            current = binding.draft_spec and spec_is_current(binding)
            binding.compilation_status = "ready" if current else "superseded"
            binding.compilation_error = "" if current else "The values changed. Update the custom goals before publishing."
        if "custom_spec" in item:
            set_custom_spec(binding, item["custom_spec"])
        if not is_new and (inputs_changed or "custom_spec" in item):
            binding.revision += 1
            binding.compilation_jobs.filter(status__in=["queued", "running"]).update(status="superseded", finished_at=timezone.now())
        binding.save()
        kept.add(binding.pk)
    activity.state_bindings.exclude(pk__in=kept).delete()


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
    previous_values = dict(activity.variable_values)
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
        _save_bindings(activity, bindings, activity_values_changed=previous_values != activity.variable_values)
    activity.save()
    return activity


@transaction.atomic
def preview_activity(activity, expected_revision):
    """Resolve published templates for a saved activity draft and return review guards."""
    # Read draft values and bindings under the same activity lock used by saves;
    # a concurrent editor must not produce a preview mixing two draft revisions.
    activity = Activity.objects.select_for_update().get(pk=activity.pk)
    check_revision(activity, expected_revision)
    bindings = list(activity.state_bindings.all().values("instruction_id", "key", "enabled", "variable_values",
                                                     "draft_spec", "spec_fingerprint", "compilation_status"))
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


@transaction.atomic
def delete_activity(activity_id, expected_revision):
    """Delete the activity's placements and jobs while preserving reusable source states."""
    activity = Activity.objects.select_for_update().get(pk=activity_id)
    check_revision(activity, expected_revision)
    binding_count = activity.state_bindings.count()
    job_count = InstructionCompilationJob.objects.filter(binding__activity=activity).count()
    # Remove placements first so an activity can also delete its own old instruction
    # rows. References from other activities still protect those rows and roll back.
    activity.state_bindings.all().delete()
    activity.delete()
    logger.info(f"{lu.CYAN}[ActivityComposer] Deleted activity=%s states=%s jobs=%s.{lu.RESET}", activity_id, binding_count, job_count)
