"""
Close chat sessions left active across a backend restart.
--------------------------------------------------------------------------------
`backend.chat_app.management.commands.close_stale_sessions`

Every WebSocket connection is gone when the backend process restarts, so an
active database row at startup represents a session that can no longer continue.
Keeping this recovery separate prevents account and fixture seeding from owning
chat state. Each one ends when it was last used (`ChatSession.last_used_at`),
not at startup, which can come hours later and would stretch its length.

"""
from django.core.management.base import BaseCommand
from django.db                   import transaction

# From this project
from chat_app.models           import ChatSession
from ...services.logging_utils import RESET, SEED_DATA, SD_H, SD_R


# ================================================================================
# Close any ChatSessions orphaned by an earlier backend process
# ================================================================================
class Command(BaseCommand):
    help = "Mark sessions left active by an earlier backend process as inactive."

    # Close every row whose WebSocket disappeared with the earlier process, as of when it was last used
    @transaction.atomic
    def handle(self, *args: object, **options: object) -> None:
        stale = list(ChatSession.objects.select_for_update().filter(is_active=True))
        for session in stale:
            session.is_active = False
            session.end_ts    = session.last_used_at
            session.save(update_fields=["is_active", "end_ts"])

        if stale:
            self.stdout.write(self.style.WARNING(
                f"{SEED_DATA} Closed {SD_H}{len(stale)}{SD_R} session(s) left active before startup.{RESET}"
            ))
