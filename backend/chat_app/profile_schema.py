"""Shared profile labels and validation, used by both database applications."""
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.core.exceptions import ValidationError
from django.core.validators import RegexValidator


# Keep these labels aligned with the label choice we finalize for the study.
PROFILE_TAG_CHOICES = [
    ("identity", "Identity"), ("robot_rapport", "Robot rapport"),
    ("places", "Places"), ("work", "Work"), ("people", "People"),
    ("pets_animals", "Pets and animals"), ("music_media", "Music and media"),
    ("hobbies_active", "Active hobbies"), ("hobbies_creative", "Creative hobbies"),
    ("food_traditions", "Food and traditions"), ("routine_plans", "Routine and plans"),
    ("avoid", "Avoid"),
]
PROFILE_TAGS = tuple(tag for tag, _ in PROFILE_TAG_CHOICES)

SHA256_VALIDATOR = RegexValidator(r"^[0-9a-f]{64}$", "Use a lowercase SHA-256 hash (64 hexadecimal characters).")


# An empty timezone means unknown; required fields reject it through field validation.
def validate_timezone_name(value: str) -> None:
    if not value: return
    try: ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValidationError("Use an IANA timezone such as America/Chicago or UTC.")


def validate_profile_tags(value: list[str]) -> None:
    if not value or any(tag not in PROFILE_TAGS for tag in value):
        raise ValidationError("Choose at least one of the twelve profile tags.")
    if len(value) != len(set(value)):
        raise ValidationError("A profile tag may appear only once per record.")
