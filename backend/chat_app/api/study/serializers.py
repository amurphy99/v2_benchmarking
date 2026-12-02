"""
DRF serializers for the study endpoints: protocols and their steps.
--------------------------------------------------------------------------------
`backend.chat_app.api.study.serializers`

A protocol is read and saved whole, steps included. The steps' own shapes and
checks are in `services/study/protocols.py`; this serializer hands them over and
reports what was refused. `frontend/src/api/models.ts` mirrors the fields.

"""
from rest_framework import serializers

# From this project
from ...models                   import StudyProtocol
from ...services.study.protocols import StepsRejected, check_steps


# --------------------------------------------------------------------------------
# Protocols
# --------------------------------------------------------------------------------
# One protocol, whole: its name and notes, its steps, and whether it is locked
class StudyProtocolSerializer(serializers.ModelSerializer):
    created_by = serializers.SerializerMethodField()  # Username of whoever made it (null once that login is gone)

    class Meta:
        model            = StudyProtocol
        fields           = ("id", "name", "description", "steps", "show_progress", "locked", "created_by", "created_at", "updated_at")
        read_only_fields = ("id", "created_by", "created_at", "updated_at")

    # Who made the protocol
    def get_created_by(self, protocol: StudyProtocol) -> str | None:
        return None if (protocol.created_by is None) else protocol.created_by.username

    # Check every step, and save each one whole (a refusal lists each problem with its step)
    def validate_steps(self, steps: object) -> list[dict[str, object]]:
        try:                             return check_steps(steps)
        except StepsRejected as refused: raise serializers.ValidationError(refused.problems)

    # A locked protocol takes no change but its lock (a save may repeat what is already saved)
    def validate(self, attrs: dict[str, object]) -> dict[str, object]:
        protocol = self.instance
        if (protocol is not None) and protocol.locked:
            changed = [name for name, value in attrs.items() if (name != "locked") and (getattr(protocol, name) != value)]
            if changed: raise serializers.ValidationError("This protocol is locked. Unlock it, or duplicate it, to change it.")
        return attrs
