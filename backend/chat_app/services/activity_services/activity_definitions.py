"""Transactional authoring, publication, and leased activity compiler jobs."""
import logging
from datetime import timedelta
from uuid import uuid4

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from . import activity_chat_settings as settings
from .schema import (START_SCENARIO, CLOSE_SESSION_STATE, StateDefinition, render_definition,
                     validate_placeholders, normalize_saved_definition)
from ...models import Activity, InstructionCompilationJob, RAGInstructions
from .. import logging_utils as lu

logger = logging.getLogger(__name__)


class DefinitionConflict(ValueError):
    """An editor or compiler tried to replace a newer draft."""


def check_revision(instruction, expected_revision):
    """Require the version the researcher actually reviewed before changing a draft."""
    if expected_revision != instruction.revision:
        raise DefinitionConflict("This instruction changed in another editor. Reload it before saving.")


def queue_compilation(instruction):
    """Snapshot compiler input inside the caller's transaction; publication is untouched."""
    InstructionCompilationJob.objects.create(
        instruction=instruction,
        source_revision=instruction.revision,
        source={"name": instruction.name, "description": instruction.description,
                "instructions": instruction.instructions, "previous_spec": instruction.draft_spec,
                "variable_names": list(instruction.variable_values)},
    )
    instruction.spec_revision = 0
    instruction.compilation_status = "queued"
    instruction.compilation_error = ""
    logger.info(f"{lu.CYAN}[ActivityCompiler] Queued instruction=%s revision=%s.{lu.RESET}", instruction.pk, instruction.revision)


@transaction.atomic
def create_instruction(data):
    """Validate name/text pairs before creating a shared state and compiler job."""
    data = {**data, "variable_values": data.get("variable_values", {})}
    validate_placeholders(data["instructions"], data["variable_values"])
    if RAGInstructions.objects.filter(activity__isnull=True, name=data["name"]).exists():
        raise ValueError("A shared state with this identifier already exists.")
    instruction = RAGInstructions.objects.create(**data)
    queue_compilation(instruction)
    instruction.save()
    return instruction


@transaction.atomic
def update_instruction(instruction_id, data, expected_revision):
    """Save source/specification edits, invalidating compiler work for older revisions."""
    instruction = RAGInstructions.objects.select_for_update().get(pk=instruction_id)
    check_revision(instruction, expected_revision)
    instruction.draft_spec, instruction.variable_values = normalize_saved_definition(instruction.draft_spec, instruction.variable_values)
    source_changed = any(data.get(key, getattr(instruction, key)) != getattr(instruction, key) for key in ("instructions", "description"))
    spec_was_current = instruction.spec_revision == instruction.revision
    instruction.revision += 1
    for key, value in data.items():
        setattr(instruction, key, value)

    # Source edits can make old generated goals stale. Check the new source now;
    # check generated/manual goals as well whenever they belong to this revision.
    reviewed_spec = None
    if "draft_spec" in data or (spec_was_current and not source_changed):
        reviewed_spec = StateDefinition.model_validate(instruction.draft_spec)
    validate_placeholders(instruction.instructions, instruction.variable_values, reviewed_spec)

    # A researcher-supplied spec is a deliberate replacement, never compiler output.
    # Saving source text alone automatically requests a fresh high-reasoning draft.
    if "draft_spec" in data:
        instruction.draft_spec = reviewed_spec.model_dump()
        instruction.spec_revision = instruction.revision
        instruction.compilation_status = "ready"
        instruction.compilation_error = ""
    elif source_changed:
        queue_compilation(instruction)
    elif spec_was_current:
        instruction.spec_revision = instruction.revision
    elif instruction.compilation_status in {"queued", "running"}:
        queue_compilation(instruction)
    instruction.save()
    return instruction


@transaction.atomic
def request_compilation(instruction_id, expected_revision):
    """Explicitly regenerate a draft without overwriting a published definition."""
    instruction = RAGInstructions.objects.select_for_update().get(pk=instruction_id)
    check_revision(instruction, expected_revision)
    instruction.draft_spec, instruction.variable_values = normalize_saved_definition(instruction.draft_spec, instruction.variable_values)
    validate_placeholders(instruction.instructions, instruction.variable_values)
    instruction.revision += 1
    queue_compilation(instruction)
    instruction.save()
    return instruction


def preview_instruction(instruction, expected_revision):
    """Validate the exact reviewed draft and render its instructions and goals."""
    check_revision(instruction, expected_revision)
    if instruction.spec_revision != instruction.revision:
        raise ValueError("Generate or save a specification for the current instructions before previewing or publishing.")
    spec, values = normalize_saved_definition(instruction.draft_spec, instruction.variable_values)
    return render_definition(instruction.instructions, spec, values)


@transaction.atomic
def publish_instruction(instruction_id, expected_revision, user):
    """Publish name/text pairs with a reusable template or an activity-owned state."""
    owner_id = RAGInstructions.objects.values_list("activity_id", flat=True).get(pk=instruction_id)
    if owner_id is not None:
        # Match the composer's activity-before-state lock order when old owned
        # states are reused, avoiding a publication/save deadlock on foreign keys.
        Activity.objects.select_for_update().get(pk=owner_id)
    instruction = RAGInstructions.objects.select_for_update().get(pk=instruction_id)
    check_revision(instruction, expected_revision)
    if instruction.spec_revision != instruction.revision:
        raise ValueError("Generate or save a specification for the current instructions before publishing.")
    if instruction.name == CLOSE_SESSION_STATE:
        raise ValueError("close_session is reserved for the closing workflow.")
    instruction.draft_spec, instruction.variable_values = normalize_saved_definition(instruction.draft_spec, instruction.variable_values)
    spec = StateDefinition.model_validate(instruction.draft_spec)
    validate_placeholders(instruction.instructions, instruction.variable_values, spec)
    if instruction.activity_id is None:
        rendered = {"instructions": instruction.instructions, "spec": spec.model_dump()}
    else:
        rendered = preview_instruction(instruction, expected_revision)
        # Preserve existing activity-owned publications until their activity is composed.
        sequence = list(RAGInstructions.objects.filter(activity_id=instruction.activity_id).exclude(pk=instruction.pk)
                        .exclude(published_revision=0).values_list("published_definition", flat=True))
        sequence.append({"name": instruction.name, "instruction_order": instruction.instruction_order})
        sequence.sort(key=lambda item: (item["instruction_order"], item["name"]))
        if sequence[0]["name"] != START_SCENARIO:
            raise ValueError("The published activity must begin with start_conversation. Adjust its order before publishing.")
    instruction.published_definition = {
        "name": instruction.name, "description": instruction.description,
        "instruction_order": instruction.instruction_order,
        "source_instructions": instruction.instructions, "source_spec": instruction.draft_spec,
        "variable_values": instruction.variable_values, **rendered,
    }
    instruction.published_revision = instruction.revision
    instruction.published_at = timezone.now()
    instruction.published_by = user
    instruction.save(update_fields=["draft_spec", "variable_values", "published_definition", "published_revision", "published_at", "published_by"])
    logger.info(f"{lu.CYAN}[ActivityCompiler] Published instruction=%s revision=%s goals=%s.{lu.RESET}", instruction.pk, instruction.revision, len(instruction.draft_spec["goals"]))
    return instruction


@transaction.atomic
def claim_compilation():
    """Lease ready/abandoned work, with bounded attempts and stale-source rejection."""
    now = timezone.now()
    job = (InstructionCompilationJob.objects.select_for_update(skip_locked=True)
           .filter(binding__isnull=True)
           .filter(Q(status="queued", available_at__lte=now) | Q(status="running", lease_expires_at__lte=now))
           .order_by("available_at", "id").first())
    if job is None:
        return None
    instruction = RAGInstructions.objects.select_for_update().get(pk=job.instruction_id)
    if instruction.revision != job.source_revision:
        job.status = "superseded"
        job.finished_at = now
        job.save()
        return None
    return lease_compilation_job(job, instruction, now)


def lease_compilation_job(job, target, now):
    """Apply the same bounded lease policy to shared states and activity placements."""
    if job.attempt_count >= settings.ACTIVITY_COMPILER_MAX_ATTEMPTS:
        job.status = target.compilation_status = "failed"
        job.error = target.compilation_error = "Compilation exhausted its attempts. Generate again to retry."
        job.finished_at = now
        job.save()
        target.save(update_fields=["compilation_status", "compilation_error"])
        return None
    job.status = target.compilation_status = "running"
    job.attempt_count += 1
    job.lease_token = str(uuid4())
    job.lease_expires_at = now + timedelta(seconds=settings.ACTIVITY_COMPILER_LEASE_SEC)
    job.model_name = settings.ACTIVITY_COMPILER_MODEL
    job.save()
    target.save(update_fields=["compilation_status"])
    return job.pk, job.lease_token, job.source


def record_compilation_failure(job, target, error):
    """Persist retry intent without logging authored instructions or variable values."""
    job.error = target.compilation_error = error
    job.status = "queued" if job.attempt_count < settings.ACTIVITY_COMPILER_MAX_ATTEMPTS else "failed"
    job.available_at = timezone.now() + timedelta(seconds=settings.ACTIVITY_COMPILER_RETRY_SEC)
    target.compilation_status = job.status


@transaction.atomic
def finish_compilation(job_id, token, *, spec=None, error=""):
    """Save a valid draft only if this lease and the reviewed source are still current."""
    job = InstructionCompilationJob.objects.select_for_update().filter(pk=job_id, binding__isnull=True).first()
    if job is None or job.status != "running" or job.lease_token != token or job.lease_expires_at <= timezone.now():
        return False
    instruction = RAGInstructions.objects.select_for_update().get(pk=job.instruction_id)
    if instruction.revision != job.source_revision:
        job.status = "superseded"
    elif error:
        # Keep a concise error category, not a provider response or authored prompt.
        record_compilation_failure(job, instruction, error)
    else:
        parsed = StateDefinition.model_validate(spec)
        _, values = normalize_saved_definition(instruction.draft_spec, instruction.variable_values)
        validate_placeholders(job.source["instructions"], values, parsed)
        instruction.draft_spec = parsed.model_dump()
        instruction.variable_values = values
        instruction.spec_revision = instruction.revision
        instruction.compilation_status = job.status = "ready"
        instruction.compilation_error = ""
    instruction.save(update_fields=["draft_spec", "spec_revision", "variable_values", "compilation_status", "compilation_error"])
    if job.status != "queued":
        job.finished_at = timezone.now()
    job.lease_token = ""
    job.lease_expires_at = None
    job.save()
    return job.status == "ready"
