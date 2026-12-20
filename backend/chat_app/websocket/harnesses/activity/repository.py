"""Read authoritative activity instructions from the main database."""
from channels.db import database_sync_to_async

from chat_app.models import Activity, RAGInstructions

from .state_specs import START_SCENARIO, state_spec


class ActivityUnavailable(ValueError):
    """The requested activity has no usable publication for a new connection."""


@database_sync_to_async
def load_definition(activity_name: str, *, require_composed: bool = False) -> list[dict]:
    """Load the latest published activity snapshot from the main database.

    Args:
        activity_name (str): Activity.name identifying the instruction set.
        require_composed (bool): Named routes require an activity-wide publication.
            The default route also accepts existing activity-owned publications.

    Returns:
        list[dict]: Published rows including a runtime StateSpec and publication
        revision, sorted by published order/name. Draft-only rows are excluded.

    Raises:
        ActivityUnavailable: No matching, usable publication exists. No live
            Python goal catalog is consulted.
    """
    try:
        activity = Activity.objects.get(name=activity_name)
    except Activity.DoesNotExist as error:
        raise ActivityUnavailable(f"Unknown activity {activity_name!r}.") from error

    if activity.published_revision:
        # An activity publication pins rendered states as one unit. Never resolve
        # its shared templates again here: newer state publications need review.
        states = activity.published_definition.get("states", [])
        if not states:
            raise ActivityUnavailable("The published activity has no states.")
        try:
            return [{**row, "spec": state_spec(row["spec"])} for row in states]
        except (KeyError, TypeError, ValueError) as error:
            raise ActivityUnavailable("The published activity has an invalid state specification.") from error
    if require_composed or activity.state_bindings.exists():
        raise ActivityUnavailable("Publish the composed activity before opening a chat.")

    # Keep already-configured memory activities usable while researchers adopt bindings.
    publications = list(
        RAGInstructions.objects
        .filter(activity=activity)
        .exclude(published_revision=0)
        .values("published_definition", "published_revision")
    )
    rows = []
    try:
        for item in publications:
            published = item["published_definition"]
            rows.append({**published, "spec": state_spec(published["spec"]), "revision": item["published_revision"]})
        rows.sort(key=lambda row: (row["instruction_order"], row["name"]))
    except (KeyError, TypeError, ValueError) as error:
        raise ActivityUnavailable("The published activity has an invalid state specification.") from error
    if not rows or rows[0]["name"] != START_SCENARIO:
        raise ActivityUnavailable("Publish an activity starting with start_conversation before opening a chat.")
    return rows
