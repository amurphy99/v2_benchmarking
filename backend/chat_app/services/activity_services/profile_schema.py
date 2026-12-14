"""Activity-profile labels and validation, shared by both database applications."""
from enum import Enum
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.core.exceptions import ValidationError
from django.core.validators import RegexValidator


# Define stored values, display labels, and agent guidance together. The models,
# serializers, output schema, and prompts all derive their tag definitions from here.
class ProfileTag(str, Enum):
    """Shared catalog of profile tags and their conversational meaning."""

    label: str
    description: str
    participant_initiated_only: bool

    def __new__(cls, value: str, label: str, description: str, participant_initiated_only: bool = False):
        """Keep each tag's text and behavior beside its stored string value."""
        member = str.__new__(cls, value)
        member._value_ = value
        member.label = label
        member.description = description
        member.participant_initiated_only = participant_initiated_only
        return member

    def __str__(self) -> str:
        """Return the stored tag value when database/API code formats a member."""
        return self.value

    IDENTITY = ("identity", "Identity", "preferred name, nicknames, hometown.")
    ROBOT_RAPPORT = ("robot_rapport", "Robot rapport", "the robot's chosen name, voice preferences, shared jokes and teasing.")
    PLACES = ("places", "Places", "homes, local places, travel.")
    WORK = ("work", "Work", "jobs, career stories, accomplishments.")
    PEOPLE = ("people", "People", "family, friends, neighbors and relationships.")
    PETS_ANIMALS = ("pets_animals", "Pets and animals", "pets, birds, farm animals.")
    MUSIC_MEDIA = ("music_media", "Music and media", "songs, artists, radio, television and movies.")
    HOBBIES_ACTIVE = ("hobbies_active", "Active hobbies", "gardening, sports, fitness and walking.")
    HOBBIES_CREATIVE = ("hobbies_creative", "Creative hobbies", "crafts, cooking, reading, games and puzzles.")
    FOOD_TRADITIONS = ("food_traditions", "Food and traditions", "foods, holidays, celebrations and faith only when volunteered.")
    ROUTINE_PLANS = ("routine_plans", "Routine and plans", "daily habits and upcoming events.")
    # Keep this restriction in the catalog so it follows a renamed boundary tag.
    AVOID = ("avoid", "Avoid", "upsetting topics or explicit conversation boundaries.", True)


PROFILE_TAG_CHOICES = [(tag.value, tag.label) for tag in ProfileTag]
PROFILE_TAGS = tuple(tag.value for tag in ProfileTag)
PROFILE_TAG_GUIDE = "\n".join(f"{tag.value}: {tag.description}" for tag in ProfileTag)

SHA256_VALIDATOR = RegexValidator(r"^[0-9a-f]{64}$", "Use a lowercase SHA-256 hash (64 hexadecimal characters).")


# An empty timezone means unknown; required fields reject it through field validation.
def validate_timezone_name(value: str) -> None:
    """Validate a configured timezone while allowing unknown optional values."""
    if not value: return
    try: ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValidationError("Use an IANA timezone such as America/Chicago or UTC.")


def validate_profile_tags(value: list[str]) -> None:
    """Require distinct tags from the same catalog used by our profiling agent."""
    if not value or any(tag not in PROFILE_TAGS for tag in value):
        raise ValidationError("Choose at least one configured profile tag.")
    if len(value) != len(set(value)):
        raise ValidationError("A profile tag may appear only once per record.")
