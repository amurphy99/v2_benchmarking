"""
Build the harness for the chat type a client asks for.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.registry`

A client picks the chat type with the optional `chat_type` query parameter, and
within it a cue set (`condition`) and task content (`variant`). Anything left out
takes its default; a name the chat type doesn't have refuses the connection.

The chat's language is not the client's to pick: it is the participant's profile
language when the chat type has it, and US English otherwise (a specified
fallback, logged once; `harnesses/README.md`, "Languages").

A chat's shared features start on or off as its condition says, and its
avatar's prop at the level its condition names (`features/config.py`). A study
session's step names each of them instead, and `build_harness` sets them before
the chat starts.

"""
from __future__ import annotations
from typing     import TYPE_CHECKING

import logging
logger = logging.getLogger(__name__)

# From this project
from ...services.logging_utils       import RESET, CC_MAIN, CC_H, CC_R
from   .active_listening.harness     import ActiveListeningHarness
from   .activity.harness             import ActivityHarness
from   .base                         import ChatHarness
from   .cooperative_planning.harness import CooperativePlanningHarness
from   .languages                    import chat_language
from   .map_task.harness             import MapTaskHarness
from   .negotiation.harness          import NegotiationHarness
from   .speech_elicitation.harness   import SpeechElicitationHarness
from   .unguided.harness             import UnguidedHarness

if TYPE_CHECKING: from ..consumers.consumers import ChatConsumer

# Chat types a client can pick with `chat_type`, keyed by the name saved on each session
CHAT_TYPES: dict[str, type[ChatHarness]] = {
    UnguidedHarness           .NAME : UnguidedHarness,
    ActiveListeningHarness    .NAME : ActiveListeningHarness,
    ActivityHarness           .NAME : ActivityHarness,
    MapTaskHarness            .NAME : MapTaskHarness,
    CooperativePlanningHarness.NAME : CooperativePlanningHarness,
    NegotiationHarness        .NAME : NegotiationHarness,
    SpeechElicitationHarness  .NAME : SpeechElicitationHarness,
}

# Chat type a client gets when it sends no `chat_type`
DEFAULT_CHAT_TYPE = UnguidedHarness.NAME


# Caller-correctable chat selection, refused with a close code instead of logged
class ChatTypeRejected(ValueError):
    pass


# --------------------------------------------------------------------------------
# Build the Harness
# --------------------------------------------------------------------------------
# Build the harness for a client's chat type, condition, and variant, in the participant's language
# (and for the avatar it shows, which a chat type can fit its plans to)
def build_harness(
    consumer         : ChatConsumer,  # Connection the harness will serve
    chat_type        : str | None,    # Requested `chat_type` (None for the default chat type)
    condition        : str | None,    # Requested `condition` (None for the chat type's default)
    variant          : str | None,    # Requested `variant` (None for the chat type's default)
    profile_language : str,           # The participant's `Profile.language`
    features         : dict[str, bool] | None = None,  # Each shared feature on or off, from a study step (None: as its condition says)
    prop             : str | None             = None,  # The level its avatar's prop is set to, from a study step (None: as its condition says)
    avatar           : str                    = "",    # The avatar the client shows ("" when it didn't say)
) -> ChatHarness:
    harness_class = CHAT_TYPES.get(chat_type or DEFAULT_CHAT_TYPE)
    if harness_class is None: raise ChatTypeRejected(f"unknown chat_type {chat_type!r}")

    # An option the client left out takes the chat type's first one ("" when it has none)
    chosen_condition = _choose(condition, harness_class.CONDITIONS)
    chosen_variant   = _choose(variant,   harness_class.VARIANTS  )
    if chosen_condition is None: raise ChatTypeRejected(f"chat_type {harness_class.NAME!r} has no condition {condition!r}")
    if chosen_variant   is None: raise ChatTypeRejected(f"chat_type {harness_class.NAME!r} has no variant {variant!r}")

    # The chat runs in the profile's language when the chat type has it, and in US English otherwise
    language = chat_language(profile_language, harness_class.LANGUAGES)
    if language.code != profile_language:
        logger.info(f"{CC_MAIN} Chat type {CC_H}{harness_class.NAME}{CC_R} has no {CC_H}{profile_language}{CC_R}, so this chat runs in {CC_H}{language.code}{CC_R}.{RESET}")
    harness = harness_class(consumer, condition=chosen_condition, variant=chosen_variant, language=language, avatar=avatar)

    # A study step's switches and prop level replace the ones the condition set, before the chat starts
    # (a step's "" is a chat type without the prop setting)
    for name, on in (features or {}).items(): harness.features[name].on = on
    if prop: harness.props.level = prop
    return harness

# The requested option, else the chat type's default (None for a name it doesn't have)
def _choose(requested: str | None, options: tuple[str, ...]) -> str | None:
    if requested is None: return options[0] if options else ""
    return requested if (requested in options) else None
