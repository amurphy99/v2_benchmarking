"""Durable activity-session profiling; network calls never run in a DB transaction."""
import asyncio
import hashlib
import json
import logging
import re
import time
import uuid
from datetime import datetime, timedelta
from difflib import SequenceMatcher
from zoneinfo import ZoneInfo

from channels.db import database_sync_to_async
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .. import logging_utils as lu
from . import activity_chat_settings as settings
from ...models import ChatMessage, ChatSession, Profile, ProfileEntry, ProfileEvidence, ProfilingJob
from .profile_schema import ProfileTag, validate_timezone_name
from ...websocket.agents.profiling import ProfileExtraction, ProfilingOutputLimit, SYSTEM_PROMPT, REVIEW_PROMPT, RECONCILIATION_PROMPT
from rag_vectorstore.models import ProfileEntryEmbedding
from rag_vectorstore.services.profile_embeddings import EMBEDDING_CONFIG, INDEX_VERSION, embedding_text

logger = logging.getLogger(__name__)
SCHEMA_VERSION = "1-" + hashlib.sha256(json.dumps(ProfileExtraction.model_json_schema(), sort_keys=True).encode()).hexdigest()[:12]
PROMPT_VERSION = "1-" + hashlib.sha256((SYSTEM_PROMPT + REVIEW_PROMPT + RECONCILIATION_PROMPT).encode()).hexdigest()[:12]
LIVE_SOURCES = {"webapp", "mobile", "qtrobot", "buddyrobot", "reachyrobot"}


class LostProfilingLease(RuntimeError):
    """This worker's claim expired or was replaced by another worker."""
    pass


class StaleProfilingInput(RuntimeError):
    """The queued transcript/configuration no longer matches what we would process."""
    pass

def pipeline_version() -> str:
    """Identify the extraction settings so changed prompts/configuration get a new run."""
    configuration = [SCHEMA_VERSION, PROMPT_VERSION, settings.PROFILING_MODEL, settings.PROFILING_REASONING_EFFORT,
                     settings.PROFILING_CHUNK_CHARS, settings.PROFILING_MAX_TOKENS]
    return "profile-" + hashlib.sha256(json.dumps(configuration).encode()).hexdigest()[:24]


def profile_timezone(profile) -> tuple[str, bool]:
    """Use the participant's timezone, or mark the configured study fallback as assumed."""
    name = profile.timezone_name or settings.PROFILING_DEFAULT_TIMEZONE
    validate_timezone_name(name)
    if not name: raise ValueError("Profiling needs a nonempty default timezone.")
    return name, not bool(profile.timezone_name)


def snapshot_messages(session) -> list[dict]:
    """Read saved messages in order with the best available observation timestamp."""
    messages = []
    for message in session.messages.order_by("ts", "id"):
        # We prefer actual speech timing; typed/untimed messages use creation time.
        observed_at = message.start_ts or message.ts
        messages.append({"id": message.id, "role": message.role, "text": message.content,
                         "observed_at": observed_at.isoformat(),
                         "timestamp_source": "spoken" if message.start_ts else "message_created"})
    return messages


def transcript_hash(messages: list[dict]) -> str:
    """Fingerprint message content/timing so duplicate endings reuse the same job."""
    return hashlib.sha256(json.dumps(messages, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


@transaction.atomic
def enqueue_session_profiling(session: ChatSession) -> ProfilingJob | None:
    """Called in the closure transaction; creating the queue row never contacts IU."""
    if not settings.PROFILING_ENABLED: return None
    # We re-read the locked session so callers cannot queue from a stale active flag.
    session = ChatSession.objects.select_for_update().select_related("profile").get(id=session.id)
    if session.is_active or session.chat_type != "activity" or session.source not in LIVE_SOURCES: return None
    messages = snapshot_messages(session)
    if not any(message["role"] == "user" and message["text"].strip() for message in messages): return None
    # Freeze time context once, then reuse the transcript/configuration uniqueness
    # constraint when disconnect and post-chat analysis both reach this helper.
    if not session.timezone_name:
        session.timezone_name, session.timezone_assumed = profile_timezone(session.profile)
        session.save(update_fields=["timezone_name", "timezone_assumed"])
    job, created = ProfilingJob.objects.get_or_create(
        session=session, transcript_hash=transcript_hash(messages), pipeline_version=pipeline_version(),
        defaults={"schema_version": SCHEMA_VERSION, "prompt_version": PROMPT_VERSION, "model_name": settings.PROFILING_MODEL,
                  "timezone_name": session.timezone_name, "timezone_assumed": session.timezone_assumed},
    )
    if created:
        # Only report queued work once its surrounding session-close transaction commits.
        transaction.on_commit(lambda: logger.info(
            f"{lu.CYAN}[Profiling job=%s session=%s] Queued (%s) for background processing.{lu.RESET}",
            job.id, session.id, session.source,
        ))
    return job


def _lease_duration():
    """Allow a full model call plus a short margin before another worker can reclaim it."""
    # One inference call must finish before another worker can reclaim its job.
    return timedelta(seconds=max(settings.PROFILING_LEASE_SEC, settings.PROFILING_TIMEOUT_SEC + 60))


@transaction.atomic
def claim_job(job_id=None):
    """Claim due/recoverable work while allowing only one live job per participant."""
    now = timezone.now()
    # We can take a queued retry or recover a worker's expired claim. Locked rows
    # are skipped so another worker can continue with unrelated participants.
    eligible = Q(status__in=["queued", "retry"], available_at__lte=now) | Q(status="running", lease_expires_at__lte=now)
    queryset = ProfilingJob.objects.select_for_update(skip_locked=True).filter(eligible).order_by("created_at", "id")
    if job_id is not None: queryset = queryset.filter(id=job_id)
    for job in queryset[:50]:
        profile = Profile.objects.select_for_update(skip_locked=True).filter(chat_sessions__id=job.session_id).first()
        if profile is None: continue
        # Serialize this participant's jobs even after the short claim transaction ends.
        if ProfilingJob.objects.filter(session__profile_id=profile.id, status="running", lease_expires_at__gt=now).exclude(id=job.id).exists(): continue
        if job.attempt_count >= settings.PROFILING_MAX_ATTEMPTS:
            job.status, job.last_error, job.finished_at = "failed", "Maximum profiling attempts reached.", now
            job.save(update_fields=["status", "last_error", "finished_at", "updated_at"])
            continue
        # Issue a new token for this attempt; every later write checks that token.
        job.status, job.lease_token = "running", uuid.uuid4()
        job.lease_expires_at = now + _lease_duration()
        job.started_at = job.started_at or now
        job.finished_at = None
        job.attempt_count += 1
        job.save()
        return job.id, job.lease_token
    return None


def _locked_job(job_id, token):
    """Lock a job and reject writes from an expired or replaced worker claim."""
    job = ProfilingJob.objects.select_for_update().select_related("session").get(id=job_id)
    if job.status != "running" or job.lease_token != token or job.lease_expires_at <= timezone.now():
        raise LostProfilingLease("This worker no longer owns the profiling job.")
    return job


@transaction.atomic
def load_job(job_id, token):
    """Load a claimed job only while its closed transcript and configuration still match."""
    job = _locked_job(job_id, token)
    messages = snapshot_messages(job.session)
    if job.session.is_active or job.session.chat_type != "activity" or job.session.source not in LIVE_SOURCES or job.transcript_hash != transcript_hash(messages):
        raise StaleProfilingInput("The saved transcript changed after this job was queued.")
    if job.pipeline_version != pipeline_version():
        raise StaleProfilingInput("The profiling configuration changed; a new run is required.")
    return job, messages


@transaction.atomic
def checkpoint(job_id, token, *, stage, result):
    """Save resumable progress and renew our claim before the next expensive step."""
    job = _locked_job(job_id, token)
    job.stage, job.reviewed_result = stage, result
    job.lease_expires_at = timezone.now() + _lease_duration()
    job.save(update_fields=["stage", "reviewed_result", "lease_expires_at", "updated_at"])


def message_batches(messages: list[dict]) -> list[list[dict]]:
    """Keep complete messages and one preceding context message; fail on oversize input."""
    limit = settings.PROFILING_CHUNK_CHARS
    if limit < 1000: raise ValueError("PROFILING_CHUNK_CHARS must be at least 1000.")
    batches, current, size = [], [], 0
    for message in messages:
        cost = len(json.dumps(message, ensure_ascii=False))
        if cost > limit: raise ValueError("A single message exceeds the profiling input budget; increase PROFILING_CHUNK_CHARS.")
        if current and size + cost > limit:
            batches.append(current)
            context = current[-1]
            context_cost = len(json.dumps(context, ensure_ascii=False))
            current = [context] if context_cost + cost <= limit else []
            size = context_cost if current else 0
        current.append(message)
        size += cost
    if current: batches.append(current)
    return batches


def agent_payload(job, messages):
    """Give the model readable local times without replacing original observation times."""
    local_zone = ZoneInfo(job.timezone_name)
    def readable(value):
        """Represent one instant in both machine-readable and readable local formats."""
        local = value.astimezone(local_zone)
        return {"iso": local.isoformat(), "readable": local.strftime("%A, %B %d, %Y at %I:%M:%S %p %Z (UTC%z)")}
    formatted = []
    # We keep processing time separate so a delayed worker still resolves dates
    # against the message that contained the participant's original statement.
    for message in messages:
        observed = datetime.fromisoformat(message["observed_at"])
        formatted.append({**message, "local_time": readable(observed)})
    return {"session_id": job.session_id, "timezone": job.timezone_name, "timezone_assumed": job.timezone_assumed,
            "processing_time": readable(timezone.now()), "messages": formatted}


def quote_span(message, evidence):
    """Locate the requested exact quote occurrence using Python character offsets."""
    start = -1
    for _ in range(evidence.occurrence + 1):
        start = message["text"].find(evidence.quote, start + 1)
        if start < 0: raise ValueError("A profiling quote is not present in its source message.")
    return start, start + len(evidence.quote)


def temporal_anchor(evidence, by_id):
    """Use the message containing the date phrase, including a preceding context question."""
    message = by_id[evidence.message_id]
    if evidence.temporal_expression and evidence.temporal_expression not in message["text"]:
        return next(by_id[value] for value in evidence.context_message_ids if evidence.temporal_expression in by_id[value]["text"])
    return message


def validate_extraction(result, messages, timezone_name):
    """Check batch coverage, quoted sources, tags, and date structure before any write."""
    # Require coverage of the whole supplied batch, even when some messages
    # contain no profile information. Assistant messages remain context only.
    expected = {message["id"] for message in messages}
    if len(result.covered_message_ids) != len(expected) or set(result.covered_message_ids) != expected:
        raise ValueError("Profiling did not cover every supplied message exactly once.")
    by_id = {message["id"]: message for message in messages}
    for entry in result.entries:
        # An omitted event timezone inherits the same frozen context used to resolve its date.
        if (entry.event_date_start is not None or entry.event_start_at is not None) and not entry.event_timezone:
            entry.event_timezone = timezone_name
        if len(entry.tags) != len(set(entry.tags)): raise ValueError("Duplicate profile tags.")
        # Check each citation against this batch instead of trusting an ID or
        # date expression merely because it appeared in a structured response.
        for evidence in entry.evidence:
            message = by_id.get(evidence.message_id)
            if message is None or message["role"] != "user": raise ValueError("Profile facts require supplied user messages.")
            quote_span(message, evidence)
            if not set(evidence.context_message_ids).issubset(expected): raise ValueError("Profiling context belongs to another transcript.")
            if evidence.temporal_expression:
                sources = [message] + [by_id[value] for value in evidence.context_message_ids]
                if not any(evidence.temporal_expression in source["text"] for source in sources):
                    raise ValueError("A temporal expression is not grounded in the source or its context.")
                # Independently check simple relative dates; preserve vague/unsupported phrases for review.
                expression = evidence.temporal_expression.strip().casefold()
                days = {"today": 0, "tomorrow": 1, "yesterday": -1}.get(expression)
                match = re.fullmatch(r"in (a|one|two|three|four|\d+) (days?|weeks?)", expression)
                if match:
                    number = {"a": 1, "one": 1, "two": 2, "three": 3, "four": 4}.get(match[1])
                    if number is None: number = int(match[1])
                    days = number * (7 if match[2].startswith("week") else 1)
                if days is not None and entry.event_date_start is not None:
                    anchor = datetime.fromisoformat(temporal_anchor(evidence, by_id)["observed_at"]).astimezone(ZoneInfo(timezone_name))
                    if entry.event_date_start != anchor.date() + timedelta(days=days):
                        raise ValueError("A relative event date does not match its source message's local calendar date.")
        # Run the same field/date/time validation used for canonical memories before any write.
        fields = entry.model_dump(exclude={"evidence"})
        record = ProfileEntry(**fields)
        record.full_clean(exclude=["profile"], validate_unique=False)


@transaction.atomic
def reconciliation_context(job_id, token, proposals):
    """Read a bounded set of current memories and the revision used for merge decisions."""
    job = _locked_job(job_id, token)
    profile = Profile.objects.select_for_update().get(id=job.session.profile_id)
    tags = sorted({tag for proposal in proposals for tag in proposal.tags})
    existing = list(ProfileEntry.objects.filter(profile=profile, status="active", tags__overlap=tags)
                    .with_mention_stats().order_by("-last_mentioned_at", "id")[:60])
    context = [{"id": entry.id, "summary": entry.summary, "kind": entry.kind, "tags": entry.tags,
                "subject": entry.subject, "event_date_start": entry.event_date_start.isoformat() if entry.event_date_start else None,
                "event_status": entry.event_status, "last_mentioned_at": entry.last_mentioned_at.isoformat() if entry.last_mentioned_at else None}
               for entry in existing]
    return profile.memory_revision, context


async def reconcile_proposals(job_id, token, job, proposals, existing, messages, agent, result):
    """Bound each merge request; exact duplicate claims do not need another model call."""
    decisions, unresolved = {}, []
    def normalized(value):
        """Ignore presentation differences when comparing otherwise identical claims."""
        return " ".join(value.casefold().split()).rstrip(".!?")
    # We handle exact matches locally before asking the agent about ambiguous ones.
    for index, proposal in enumerate(proposals):
        matches = [entry for entry in existing if entry["kind"] == proposal.kind and
                   normalized(entry["summary"]) == normalized(proposal.summary) and
                   normalized(entry["subject"]) == normalized(proposal.subject) and
                   entry["event_date_start"] == (proposal.event_date_start.isoformat() if proposal.event_date_start else None) and
                   entry["event_status"] == proposal.event_status]
        if len(matches) == 1:
            decisions[index] = {"action": "supports", "target_entry_id": matches[0]["id"]}
        else: unresolved.append(index)
    for index in unresolved:
        proposal = proposals[index]
        choices = [entry for entry in existing if set(entry["tags"]) & set(proposal.tags)]
        choices.sort(key=lambda entry: SequenceMatcher(None, normalized(proposal.summary), normalized(entry["summary"])).ratio(), reverse=True)
        choices = choices[:8]
        if not choices:
            decisions[index] = {"action": "new", "target_entry_id": None}
            continue
        # Send only the candidate's evidence/context and a small set of likely
        # targets, rather than repeatedly sending the full participant profile.
        ids = {item.message_id for item in proposal.evidence} | {value for item in proposal.evidence for value in item.context_message_ids}
        payload = {"candidates": [{"candidate_index": index, **proposal.model_dump(mode="json")}], "existing_entries": choices,
                   "messages": agent_payload(job, [message for message in messages if message["id"] in ids])["messages"]}
        if len(json.dumps(payload, ensure_ascii=False)) > settings.PROFILING_CHUNK_CHARS * 2:
            raise ValueError("A reconciliation request exceeds its input budget; increase PROFILING_CHUNK_CHARS.")
        await database_sync_to_async(checkpoint)(job_id, token, stage="reconciliation", result=result)
        logger.info(f"{lu.CYAN}[Profiling job=%s session=%s] Calling LLM reconciliation for candidate %s.{lu.RESET}", job_id, job.session_id, index)
        call_started_at = time.perf_counter()
        response = await agent.reconcile(payload)
        logger.info(f"{lu.CYAN}[Profiling job=%s session=%s] LLM reconciliation succeeded in %.1fs.{lu.RESET}", job_id, job.session_id, time.perf_counter() - call_started_at)
        # Accept only one decision for this candidate and only IDs we supplied.
        if len(response.decisions) != 1 or response.decisions[0].candidate_index != index:
            raise ValueError("Reconciliation must decide its candidate exactly once.")
        decision = response.decisions[0].model_dump()
        if decision["action"] == "new" and decision["target_entry_id"] is not None: raise ValueError("New memories cannot target an existing entry.")
        if decision["action"] != "new" and decision["target_entry_id"] not in {entry["id"] for entry in choices}:
            raise ValueError("Reconciliation selected an unavailable target.")
        decisions[index] = decision
    return decisions


@transaction.atomic
def commit_profile(job_id, token, proposals, decisions, base_revision, messages, result):
    """Atomically save validated memories/evidence and their embedding-work checkpoint."""
    # Check ownership, profile revision, and transcript freshness again after
    # inference, because none of those model calls held a database transaction open.
    job = _locked_job(job_id, token)
    profile = Profile.objects.select_for_update().get(id=job.session.profile_id)
    if profile.memory_revision != base_revision: raise ValueError("Participant memories changed during reconciliation; retry with current context.")
    if job.transcript_hash != transcript_hash(snapshot_messages(job.session)):
        raise StaleProfilingInput("Transcript changed before the profiling commit.")
    by_id = {message["id"]: message for message in messages}
    # Retire this session's previous extraction before reactivating evidence
    # accepted by the current run. This prevents reprocessing from inflating counts.
    affected = set(ProfileEvidence.objects.filter(message__session=job.session, is_active=True).values_list("entry_id", flat=True))
    ProfileEvidence.objects.filter(message__session=job.session).update(is_active=False)
    entry_ids = set()
    new_entry_count = 0
    for index, proposal in enumerate(proposals):
        # Unknown speakers do not establish a new participant claim.
        if all(evidence.speaker == "unknown" for evidence in proposal.evidence): continue
        fields = proposal.model_dump(exclude={"evidence"})
        if fields["use_policy"] == "normal" and (any(ProfileTag(tag).participant_initiated_only for tag in proposal.tags) or proposal.kind == "avoidance" or
                (proposal.kind != "preference" and any(item.tone == "negative" for item in proposal.evidence))):
            fields["use_policy"] = "participant_initiated_only"
        decision = decisions[index]
        target = None
        if decision["target_entry_id"] is not None:
            target = ProfileEntry.objects.select_for_update().filter(id=decision["target_entry_id"], profile=profile, status="active").first()
            if target is None: raise ValueError("A reconciliation target is no longer an active participant memory.")
            policies = {"normal": 0, "participant_initiated_only": 1, "excluded": 2}
            if policies[target.use_policy] > policies[fields["use_policy"]]: fields["use_policy"] = target.use_policy
            # A status-only update to the same event retains its already-known date.
            if decision["action"] == "supersedes" and target.kind == proposal.kind == "event" and not proposal.event_date_start and not proposal.event_start_at:
                for name in ("event_date_start", "event_date_end", "event_start_at", "event_end_at", "event_timezone", "date_precision"):
                    fields[name] = getattr(target, name)
        if decision["action"] == "supports":
            # Attach another observation to the same claim and retain its identity.
            entry = target
            # New evidence may tighten boundaries, but must never relax an existing restriction.
            policies = {"normal": 0, "participant_initiated_only": 1, "excluded": 2}
            entry.tags = sorted(set(entry.tags) | set(proposal.tags))
            if policies[fields["use_policy"]] > policies[entry.use_policy]: entry.use_policy = fields["use_policy"]
            if proposal.is_favorite:
                entry.is_favorite = True
                entry.favorite_at = max(datetime.fromisoformat(by_id[item.message_id]["observed_at"]) for item in proposal.evidence)
            entry.revision += 1
        else:
            # Create a separate record for a new claim or explicit correction.
            entry = ProfileEntry(profile=profile, **fields)
            if proposal.is_favorite:
                entry.favorite_at = max(datetime.fromisoformat(by_id[item.message_id]["observed_at"]) for item in proposal.evidence)
        entry.full_clean()
        entry.save()
        if decision["action"] != "supports": new_entry_count += 1
        entry_ids.add(entry.id)
        if decision["action"] == "supersedes":
            # Preserve the old memory and link its replacement, while rejecting
            # older observations that would overwrite newer information.
            latest = target.evidence.filter(is_active=True).order_by("-observed_at").first()
            observed = max(datetime.fromisoformat(by_id[item.message_id]["observed_at"]) for item in proposal.evidence)
            if latest is not None and latest.observed_at > observed:
                raise ValueError("Older evidence cannot supersede a newer participant memory.")
            target.status, target.superseded_by = "superseded", entry
            target.revision += 1
            target.full_clean()
            target.save()
            affected.add(target.id)
        for item in proposal.evidence:
            # Derive offsets/timestamps from saved messages and validate the
            # resulting evidence row before it can contribute to mention counts.
            message = by_id[item.message_id]
            start, end = quote_span(message, item)
            anchor = temporal_anchor(item, by_id)
            observed = datetime.fromisoformat(message["observed_at"])
            evidence, _ = ProfileEvidence.objects.get_or_create(entry=entry, message_id=item.message_id, quote_start=start, quote_end=end,
                defaults={"source_job": job, "quote": item.quote, "tags": proposal.tags, "observed_at": observed, "timezone_name": job.timezone_name})
            evidence.source_job, evidence.quote, evidence.tags = job, item.quote, proposal.tags
            evidence.context_message_ids, evidence.speaker = item.context_message_ids, item.speaker
            evidence.tone, evidence.life_period, evidence.is_active = item.tone, item.life_period, True
            evidence.observed_at, evidence.timezone_name, evidence.timestamp_source = observed, job.timezone_name, message["timestamp_source"]
            evidence.temporal_expression = item.temporal_expression
            evidence.temporal_reference_at = datetime.fromisoformat(anchor["observed_at"]) if item.temporal_expression else None
            evidence.temporal_resolution = item.temporal_resolution
            evidence.full_clean()
            evidence.save()
    # Entries removed by re-extraction must not remain active without usable source evidence.
    for entry in ProfileEntry.objects.filter(id__in=affected - entry_ids, profile=profile, status="active"):
        if not entry.evidence.filter(is_active=True).exists():
            entry.status, entry.revision = "superseded", entry.revision + 1
            entry.save(update_fields=["status", "revision", "updated_at"])
    profile.memory_revision += 1
    profile.save(update_fields=["memory_revision"])
    job.base_profile_revision = base_revision
    job.stage = "embedding"
    # Commit raw entries and this checkpoint together. An embedding outage can
    # then resume indexing without repeating extraction or duplicating evidence.
    # We retain the actual new-row count so an embedding retry can report the same
    # committed result without confusing updated memories with newly added entries.
    job.reviewed_result = {**result, "committed": True, "entry_ids": sorted(entry_ids | affected), "new_entry_count": new_entry_count}
    job.lease_expires_at = timezone.now() + _lease_duration()
    job.save()
    return job.reviewed_result


@transaction.atomic
def embedding_snapshot(job_id, token):
    """Prepare immutable embedding inputs so the network request can run outside a transaction."""
    job = _locked_job(job_id, token)
    entries = list(ProfileEntry.objects.filter(profile_id=job.session.profile_id, id__in=job.reviewed_result["entry_ids"], status="active")
                   .filter(evidence__is_active=True).distinct())
    return [{"id": entry.id, "profile_id": entry.profile_id, "revision": entry.revision, "tags": entry.tags, "input_text": embedding_text(entry)}
            for entry in entries]


@transaction.atomic
def commit_embeddings(job_id, token, snapshots, vectors):
    """Upsert the vector projection only if our claim and canonical revisions still match."""
    job = _locked_job(job_id, token)
    Profile.objects.select_for_update().get(id=job.session.profile_id)
    if len(snapshots) != len(vectors): raise ValueError("Incomplete profile embedding batch.")
    # Recheck each entry after the embedding call. The two databases do not share
    # an atomic transaction, so repeated upserts must be safe after a partial failure.
    for snapshot, vector in zip(snapshots, vectors):
        entry = ProfileEntry.objects.get(id=snapshot["id"], profile_id=job.session.profile_id)
        if entry.revision != snapshot["revision"] or entry.status != "active":
            raise ValueError("A profile entry changed during embedding; retry its current revision.")
        ProfileEntryEmbedding.objects.update_or_create(entry_id=entry.id, index_version=INDEX_VERSION, defaults={
            "profile_id": entry.profile_id, "entry_revision": entry.revision, "tags": entry.tags,
            "embedding_model": EMBEDDING_CONFIG["model"], "embedding_dimensions": EMBEDDING_CONFIG["dimensions"],
            "embedding_config": EMBEDDING_CONFIG, "input_text": snapshot["input_text"],
            "input_hash": hashlib.sha256(snapshot["input_text"].encode()).hexdigest(), "embedding": vector, "last_indexed_at": timezone.now(),
        })
    active_ids = [snapshot["id"] for snapshot in snapshots]
    # Remove projections for affected memories that became inactive, then mark
    # the job complete only after the current entries have been indexed.
    ProfileEntryEmbedding.objects.filter(profile_id=job.session.profile_id, entry_id__in=job.reviewed_result["entry_ids"]).exclude(entry_id__in=active_ids).delete()
    job.status, job.stage, job.finished_at, job.last_error = "succeeded", "complete", timezone.now(), ""
    job.lease_token, job.lease_expires_at = None, None
    job.save()


def prune_profile_embeddings() -> int:
    """Remove orphaned/stale projections; scalar cross-database IDs have no cascade."""
    deleted = 0
    after_id = 0
    while True:
        # Compare a small page of vector rows against canonical ownership,
        # status, revision, and evidence rather than loading the whole index.
        rows = list(ProfileEntryEmbedding.objects.filter(id__gt=after_id).order_by("id")
                    .values("id", "entry_id", "profile_id", "entry_revision")[:250])
        if not rows: return deleted
        after_id = rows[-1]["id"]
        current = {entry.id: entry for entry in ProfileEntry.objects.filter(id__in=[row["entry_id"] for row in rows], status="active")
                   .filter(evidence__is_active=True).distinct()}
        stale = Q(pk__in=[])
        for row in rows:
            entry = current.get(row["entry_id"])
            if entry is None or entry.profile_id != row["profile_id"] or entry.revision != row["entry_revision"]:
                # Keep a concurrently refreshed row if the index writer advanced its revision.
                stale |= Q(pk=row["id"], entry_id=row["entry_id"], profile_id=row["profile_id"], entry_revision=row["entry_revision"])
        count, _ = ProfileEntryEmbedding.objects.filter(stale).delete()
        deleted += count


@transaction.atomic
def fail_job(job_id, token, error, *, stale=False):
    """Release the failed claim for retry, or queue a fresh run when its input changed."""
    job = ProfilingJob.objects.select_for_update().select_related("session").filter(id=job_id, status="running", lease_token=token).first()
    if job is None: return
    # Preserve completed checkpoints and back off retries; stale inputs receive
    # a separate versioned job instead of overwriting this run's provenance.
    job.status = "superseded" if stale else ("failed" if job.attempt_count >= settings.PROFILING_MAX_ATTEMPTS else "retry")
    job.last_error = f"{type(error).__name__}: {error}"[:2000]
    job.available_at = timezone.now() + timedelta(seconds=min(300, settings.PROFILING_RETRY_SEC * 2 ** (job.attempt_count - 1)))
    job.lease_token, job.lease_expires_at = None, None
    if job.status in {"failed", "superseded"}: job.finished_at = timezone.now()
    job.save()
    if stale: enqueue_session_profiling(job.session)


async def process_job(job_id, token, agent, embeddings):
    """Resume extraction/review, commit canonical memories, and finish their vector index."""
    try:
        job, messages = await database_sync_to_async(load_job)(job_id, token)
        logger.info(f"{lu.CYAN}[Profiling job=%s session=%s] Processing attempt %s (stage=%s).{lu.RESET}", job_id, job.session_id, job.attempt_count, job.stage)
        result = dict(job.reviewed_result)
        if not result.get("committed"):
            # Resume from reviewed batches so a worker restart does not repeat
            # successful earlier model calls from a long conversation.
            by_id = {message["id"]: message for message in messages}
            plan = result.get("batch_plan") or [[message["id"] for message in batch] for batch in message_batches(messages)]
            reviewed = list(result.get("batches", []))
            while len(reviewed) < len(plan):
                position = len(reviewed)
                batch = [by_id[value] for value in plan[position]]
                payload = agent_payload(job, batch)
                progress = {"batch_plan": plan, "batches": reviewed}
                await database_sync_to_async(checkpoint)(job_id, token, stage="extraction", result=progress)
                try:
                    logger.info(f"{lu.CYAN}[Profiling job=%s session=%s] Calling LLM extraction for batch %s/%s (model=%s).{lu.RESET}",
                                job_id, job.session_id, position + 1, len(plan), job.model_name)
                    call_started_at = time.perf_counter()
                    draft = await agent.extract(payload)
                    logger.info(f"{lu.CYAN}[Profiling job=%s session=%s] LLM extraction succeeded in %.1fs (%s candidate entries).{lu.RESET}",
                                job_id, job.session_id, time.perf_counter() - call_started_at, len(draft.entries))
                    # Review is allowed to repair draft grounding/coverage; only reviewed output can commit.
                    await database_sync_to_async(checkpoint)(job_id, token, stage="review", result=progress)
                    logger.info(f"{lu.CYAN}[Profiling job=%s session=%s] Calling LLM review for batch %s/%s.{lu.RESET}", job_id, job.session_id, position + 1, len(plan))
                    call_started_at = time.perf_counter()
                    checked = await agent.review(payload, draft)
                    logger.info(f"{lu.CYAN}[Profiling job=%s session=%s] LLM review succeeded in %.1fs (%s candidate entries); validating evidence.{lu.RESET}",
                                job_id, job.session_id, time.perf_counter() - call_started_at, len(checked.entries))
                except ProfilingOutputLimit:
                    # Split truncated batches into smaller message groups and
                    # retain overlap where possible, then persist the revised plan.
                    if len(batch) == 1: raise
                    logger.warning(f"{lu.CYAN}[Profiling job=%s session=%s] LLM output was truncated; splitting batch %s.{lu.RESET}", job_id, job.session_id, position + 1)
                    middle = (len(batch) + 1) // 2
                    context_start = middle - 1 if middle > 1 else middle
                    plan[position:position + 1] = [plan[position][:middle], plan[position][context_start:]]
                    await database_sync_to_async(checkpoint)(job_id, token, stage="extraction", result={"batch_plan": plan, "batches": reviewed})
                    continue
                validate_extraction(checked, batch, job.timezone_name)
                reviewed.append(checked.model_dump(mode="json"))
                await database_sync_to_async(checkpoint)(job_id, token, stage="review", result={"batch_plan": plan, "batches": reviewed})
            proposals = [entry for batch in reviewed for entry in ProfileExtraction.model_validate(batch).entries]
            # Collapse identical normalized claims across context overlaps; deduplicate exact spans at commit.
            unique = {}
            for entry in proposals:
                entry.tags = sorted(entry.tags)
                key = json.dumps(entry.model_dump(mode="json", exclude={"evidence"}), sort_keys=True)
                if key in unique: unique[key].evidence.extend(entry.evidence)
                else: unique[key] = entry
            proposals = list(unique.values())
            result = {"batch_plan": plan, "batches": reviewed}
            await database_sync_to_async(checkpoint)(job_id, token, stage="reconciliation", result=result)
            revision, existing = await database_sync_to_async(reconciliation_context)(job_id, token, proposals)
            decisions = await reconcile_proposals(job_id, token, job, proposals, existing, messages, agent, result)
            logger.info(f"{lu.CYAN}[Profiling job=%s session=%s] Starting database insertion for %s reviewed candidates.{lu.RESET}", job_id, job.session_id, len(proposals))
            result = await database_sync_to_async(commit_profile)(job_id, token, proposals, decisions, revision, messages, result)
            logger.info(f"{lu.CYAN}[Profiling job=%s session=%s] Database insertion committed: %s new profile entries added.{lu.RESET}", job_id, job.session_id, result["new_entry_count"])
        # We also enter here directly on an embedding retry, using committed entry
        # IDs instead of calling the profiling agent a second time.
        await database_sync_to_async(checkpoint)(job_id, token, stage="embedding", result=result)
        snapshots = await database_sync_to_async(embedding_snapshot)(job_id, token)
        logger.info(f"{lu.CYAN}[Profiling job=%s session=%s] Generating embeddings for %s profile entries.{lu.RESET}", job_id, job.session_id, len(snapshots))
        vectors = await embeddings.embed([snapshot["input_text"] for snapshot in snapshots])
        await database_sync_to_async(commit_embeddings)(job_id, token, snapshots, vectors)
        if "new_entry_count" in result:
            logger.info(f"{lu.CYAN}[Profiling job=%s session=%s] Completed: %s new profile entries added; %s entries indexed.{lu.RESET}",
                        job_id, job.session_id, result["new_entry_count"], len(snapshots))
        else:
            logger.info(f"{lu.CYAN}[Profiling job=%s session=%s] Completed: %s entries indexed; new-entry count unavailable for this older checkpoint.{lu.RESET}",
                        job_id, job.session_id, len(snapshots))
        return True
    except LostProfilingLease:
        # Discard this worker's result when another attempt owns the job now.
        logger.info(f"{lu.CYAN}[Profiling job=%s] Reclaimed; discarded this worker's result.{lu.RESET}", job_id)
        return False
    except asyncio.CancelledError as error:
        await database_sync_to_async(fail_job)(job_id, token, error)
        raise
    except Exception as error:
        await database_sync_to_async(fail_job)(job_id, token, error, stale=isinstance(error, StaleProfilingInput))
        logger.warning(f"{lu.CYAN}[Profiling job=%s] Failed (%s); inspect its staff-only status for details.{lu.RESET}", job_id, type(error).__name__)
        return False
