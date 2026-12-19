"""Review and compile specifications belonging to one state placement in an activity."""
import logging

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from ...models import Activity, ActivityStateBinding, InstructionCompilationJob
from .. import logging_utils as lu
from .activity_definitions import check_revision, lease_compilation_job, record_compilation_failure
from .composition import binding_context, specification_fingerprint
from .schema import StateDefinition, normalize_saved_values, render_definition

logger = logging.getLogger(__name__)


def state_context(binding):
    """Read the published template and effective values without consulting its draft."""
    source = binding.instruction
    return binding_context({"instruction_id": source.pk, "published_revision": source.published_revision,
                            "publication": source.published_definition,
                            "variable_values": normalize_saved_values(binding.variable_values)},
                           normalize_saved_values(binding.activity.variable_values))


def spec_is_current(binding):
    """Report whether custom goals still match their published instructions and values."""
    if not binding.draft_spec:
        return True
    try:
        return binding.spec_fingerprint == specification_fingerprint(state_context(binding))
    except ValueError:
        return False


def set_custom_spec(binding, spec):
    """Validate a deliberate researcher edit, or reset the placement to shared goals."""
    if spec is None:
        binding.draft_spec = {}
        binding.spec_fingerprint = ""
        binding.compilation_status = "not_requested"
    else:
        context = state_context(binding)
        parsed = StateDefinition.model_validate(spec)
        render_definition(context["template_instructions"], parsed.model_dump(), context["variable_values"])
        binding.draft_spec = parsed.model_dump()
        binding.spec_fingerprint = specification_fingerprint(context)
        binding.compilation_status = "ready"
    binding.compilation_error = ""


@transaction.atomic
def request_binding_compilation(activity_id, binding_id, expected_revision):
    """Queue one activity-specific adaptation after validating the saved activity revision."""
    activity = Activity.objects.select_for_update().get(pk=activity_id)
    check_revision(activity, expected_revision)
    binding = (ActivityStateBinding.objects.select_for_update(of=("self",)).select_related("instruction")
               .filter(activity=activity, pk=binding_id).first())
    if binding is None:
        raise ValueError("This state does not belong to this activity. Reload the activity and try again.")
    if binding.compilation_status in {"queued", "running"}:
        raise ValueError("Goals are already being generated for this state.")
    binding.activity = activity
    context = state_context(binding)
    binding.revision += 1
    binding.compilation_status = "queued"
    binding.compilation_error = ""
    binding.save(update_fields=["revision", "compilation_status", "compilation_error"])
    job = InstructionCompilationJob.objects.create(instruction=binding.instruction, binding=binding,
        source_revision=binding.revision, source={"kind": "activity_state", "name": binding.key,
        "activity_id": activity.pk, "binding_id": binding.pk, "context": context, "fingerprint": specification_fingerprint(context)})
    # A preview made before this request must not publish a result the researcher
    # has not seen. Included states cannot be previewed while generation is pending.
    activity.revision += 1
    activity.save(update_fields=["revision"])
    logger.info(f"{lu.CYAN}[ActivityCompiler] Queued job=%s activity=%s binding=%s revision=%s.{lu.RESET}",
                job.pk, activity.pk, binding.pk, binding.revision)
    return activity


def _inputs_match(job, binding):
    """Discard late results after a value edit, manual review, or source publication."""
    if job.source_revision != binding.revision or job.instruction_id != binding.instruction_id:
        return False
    try:
        return job.source["fingerprint"] == specification_fingerprint(state_context(binding))
    except ValueError:
        return False


@transaction.atomic
def claim_binding_compilation():
    """Recover activity work using the activity-before-binding-before-job lock order."""
    now = timezone.now()
    waiting = Q(status="queued", available_at__lte=now) | Q(status="running", lease_expires_at__lte=now)
    candidates = list(InstructionCompilationJob.objects.filter(waiting, binding__isnull=False)
                      .order_by("available_at", "id").values("id", "binding_id", "binding__activity_id")[:20])
    for candidate in candidates:
        activity = Activity.objects.select_for_update(skip_locked=True).filter(pk=candidate["binding__activity_id"]).first()
        if activity is None:
            continue
        binding = (ActivityStateBinding.objects.select_for_update(of=("self",)).select_related("instruction")
                   .filter(pk=candidate["binding_id"], activity=activity).first())
        job = InstructionCompilationJob.objects.select_for_update(skip_locked=True).filter(waiting, pk=candidate["id"]).first()
        if binding is None or job is None:
            continue
        binding.activity = activity
        if not _inputs_match(job, binding):
            job.status, job.finished_at = "superseded", now
            job.save(update_fields=["status", "finished_at"])
            if job.source_revision == binding.revision:
                binding.compilation_status = "superseded"
                binding.compilation_error = "The instructions or values changed. Generate the goals again."
                binding.save(update_fields=["compilation_status", "compilation_error"])
            continue
        claim = lease_compilation_job(job, binding, now)
        if claim:
            return claim
    return None


@transaction.atomic
def finish_binding_compilation(job_id, token, *, spec=None, error=""):
    """Commit a current leased result without changing shared state instructions or goals."""
    reference = InstructionCompilationJob.objects.filter(pk=job_id, binding__isnull=False).values("binding_id", "binding__activity_id").first()
    if reference is None:
        return False
    activity = Activity.objects.select_for_update().filter(pk=reference["binding__activity_id"]).first()
    if activity is None:
        return False
    binding = (ActivityStateBinding.objects.select_for_update(of=("self",)).select_related("instruction")
               .filter(pk=reference["binding_id"], activity=activity).first())
    job = InstructionCompilationJob.objects.select_for_update().filter(pk=job_id).first()
    if binding is None or job is None or job.status != "running" or job.lease_token != token or job.lease_expires_at <= timezone.now():
        return False
    binding.activity = activity
    if not _inputs_match(job, binding):
        job.status = "superseded"
        if job.source_revision == binding.revision:
            binding.compilation_status = "superseded"
            binding.compilation_error = "The instructions or values changed. Generate the goals again."
    elif error:
        record_compilation_failure(job, binding, error)
    else:
        context = job.source["context"]
        parsed = StateDefinition.model_validate(spec)
        render_definition(context["template_instructions"], parsed.model_dump(), context["variable_values"])
        binding.draft_spec = parsed.model_dump()
        binding.spec_fingerprint = job.source["fingerprint"]
        binding.compilation_status = job.status = "ready"
        binding.compilation_error = job.error = ""
    binding.save(update_fields=["draft_spec", "spec_fingerprint", "compilation_status", "compilation_error"])
    job.finished_at = timezone.now()
    job.lease_token, job.lease_expires_at = "", None
    job.save()
    return job.status == "ready"
