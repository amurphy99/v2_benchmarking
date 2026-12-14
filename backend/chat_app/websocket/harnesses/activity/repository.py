"""Read authoritative activity instructions from the main database."""
from channels.db import database_sync_to_async

from chat_app.models import Activity, RAGInstructions

from .state_specs import START_SCENARIO, state_spec


@database_sync_to_async
def load_definition(activity_name: str) -> list[dict]:
    """Load a consistent published activity snapshot from the main database.

    Args:
        activity_name (str): Activity.name identifying the instruction set.

    Returns:
        list[dict]: Published rows including a runtime StateSpec and publication
        revision, sorted by published order/name. Draft-only rows are excluded.

    Raises:
        Activity.DoesNotExist: No activity matches the supplied name.
        ValueError: The publication is empty, starts in the wrong state, or has
            an invalid specification. No live Python goal catalog is consulted.
    """
    activity = Activity.objects.get(name=activity_name)

    if activity.published_revision:
        # An activity publication pins rendered states as one unit. Never resolve
        # its shared templates again here: newer state publications need review.
        states = activity.published_definition.get("states", [])
        if not states:
            raise ValueError("The published activity has no states.")
        return [{**row, "spec": state_spec(row["spec"])} for row in states]
    if activity.state_bindings.exists():
        raise ValueError("Publish the composed activity before opening a chat.")

    # Keep already-configured memory activities usable while researchers adopt bindings.
    publications = list(
        RAGInstructions.objects
        .filter(activity=activity)
        .exclude(published_revision=0)
        .values("published_definition", "published_revision")
    )
    rows = []
    for item in publications:
        published = item["published_definition"]
        rows.append({**published, "spec": state_spec(published["spec"]), "revision": item["published_revision"]})
    rows.sort(key=lambda row: (row["instruction_order"], row["name"]))
    if not rows or rows[0]["name"] != START_SCENARIO:
        raise ValueError("Publish an activity starting with start_conversation before opening a chat.")
    return rows
