"""
Interchangeable ways to reply to a Map Task turn, and which route uses which.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.map_task.pipelines`

Every pipeline takes the same inputs (the client, the turn's reading, and the
conversation) and returns a `FollowerReply`, so `ROUTE_PIPELINES` can pair any
route with any pipeline. They differ in how much the model does:

* `draft_and_check`: code drafts the answer from the map, and one short call
  confirms or corrects it. The reply has no reaction (finding the landmark on
  the map is the look).
* `single_call`: one call writes the reply, picks the move, and picks the reply's
  reaction.
* `assess_then_reply`: one call works out the turn and its move, and a second
  writes the reply from that assessment, with its reaction.

"""
from __future__ import annotations
from typing     import Awaitable, Callable, TYPE_CHECKING

import re

# From this project
from ..languages       import matching_text
from  .response_models import NO_MOVE, FollowerReply

if TYPE_CHECKING:
    from .map_task_api  import MapTaskAPI
    from .understanding import LandmarkFact, Route, TurnReading

# Asking where a landmark is, rather than whether the avatar has it, by content language
# (searched in the turn as `matching_text` leaves it: no case, and no accents on Greek letters)
MAP_TASK_WHERE_QUESTION = {
    "en" : re.compile(r"\bwhere\b"),
    "de" : re.compile(r"\bwo\b"),
    "el" : re.compile(r"\bπου (?:ειναι|βρισκ\w+)\b"),
}

# How each direction reads in the follower's words, by content language ("the bus is to my right")
MAP_TASK_DRAFT_DIRECTIONS = {
    "en": {
        "up"         : "above me",
        "up_right"   : "up to my right",
        "right"      : "to my right",
        "down_right" : "down to my right",
        "down"       : "below me",
        "down_left"  : "down to my left",
        "left"       : "to my left",
        "up_left"    : "up to my left",
    },
    "de": {
        "up"         : "über mir",
        "up_right"   : "rechts über mir",
        "right"      : "rechts von mir",
        "down_right" : "rechts unter mir",
        "down"       : "unter mir",
        "down_left"  : "links unter mir",
        "left"       : "links von mir",
        "up_left"    : "links über mir",
    },
    "el": {
        "up"         : "πάνω από μένα",
        "up_right"   : "πάνω δεξιά μου",
        "right"      : "δεξιά μου",
        "down_right" : "κάτω δεξιά μου",
        "down"       : "κάτω από μένα",
        "down_left"  : "κάτω αριστερά μου",
        "left"       : "αριστερά μου",
        "up_left"    : "πάνω αριστερά μου",
    },
}

# Drafted answers by content language, filled in from the map ("Yes, I have the bus, to my right.")
# (German and Greek word the second as "I see ...", so no verb has to agree with the landmark)
MSG_DRAFT_HAVE = {
    "en" : "Yes, I have the {label}, {where}.",
    "de" : "Ja, ich habe {acc}, {where}.",
    "el" : "Ναι, έχω {acc}, {where}.",
}
MSG_DRAFT_WHERE = {
    "en" : "The {label} is {where}.",
    "de" : "Ich sehe {acc} {where}.",
    "el" : "Βλέπω {acc} {where}.",
}

# Where a landmark is when it's right beside the avatar or far off, by content language
MSG_DRAFT_HERE = {
    "en" : "right next to me",
    "de" : "direkt neben mir",
    "el" : "ακριβώς δίπλα μου",
}
MSG_DRAFT_FAR = {
    "en" : "a long way {direction}",
    "de" : "weit {direction}",
    "el" : "μακριά {direction}",
}

# One way of replying to a turn, from its reading and the conversation so far
Pipeline = Callable[["MapTaskAPI", "TurnReading", list[dict[str, str]]], Awaitable[FollowerReply]]


# --------------------------------------------------------------------------------
# Pipelines
# --------------------------------------------------------------------------------
# Draft the answer from the map in code, then have one short call confirm or correct it
async def draft_and_check(api: MapTaskAPI, reading: TurnReading, history: list[dict[str, str]]) -> FollowerReply:
    draft = draft_answer(reading)
    check = await api.check_draft(reading, history, draft)
    if check.ok: return FollowerReply(message=draft,         act="answer", move=NO_MOVE, reaction="none", basis="The drafted answer checked out.")
    else:        return FollowerReply(message=check.message, act="answer", move=NO_MOVE, reaction="none", basis=f"The check corrected the draft {draft!r}.")

# Write the reply and pick the move in one call
async def single_call(api: MapTaskAPI, reading: TurnReading, history: list[dict[str, str]]) -> FollowerReply:
    turn = await api.follow(reading, history)
    return FollowerReply(message=turn.message, act=turn.act, move=turn.move, reaction=turn.reaction, basis=turn.basis)

# Work out the turn and its move first, then write the reply from that assessment
async def assess_then_reply(api: MapTaskAPI, reading: TurnReading, history: list[dict[str, str]]) -> FollowerReply:
    assessment = await api.assess(reading, history)
    spoken     = await api.reply(reading, history, assessment)
    return FollowerReply(message=spoken.message, act=assessment.act, move=assessment.move, reaction=spoken.reaction, basis=assessment.basis)


# Which pipeline replies to each route (`understanding.read_turn` picks the route)
ROUTE_PIPELINES: dict[Route, Pipeline] = {
    "simple_question" : draft_and_check,
    "instruction"     : single_call,
    "other"           : single_call,
    "mismatch"        : assess_then_reply,
}


# --------------------------------------------------------------------------------
# Drafted Answers
# --------------------------------------------------------------------------------
# Answer, in the chat's language, a question about the one landmark named (the avatar has it)
def draft_answer(reading: TurnReading) -> str:
    content = reading.language.content
    fact    = next(fact for fact in reading.facts if fact.mentioned)
    where   = _draft_where(fact, content)
    if MAP_TASK_WHERE_QUESTION[content].search(matching_text(reading.text)): return MSG_DRAFT_WHERE[content].format(where=where, **fact.landmark.spoken)
    else:                                                                    return MSG_DRAFT_HAVE [content].format(where=where, **fact.landmark.spoken)

# Where a landmark is from the avatar, in its own words ("a long way to my right")
def _draft_where(fact: LandmarkFact, content: str) -> str:
    if fact.distance == "here": return MSG_DRAFT_HERE[content]
    if fact.distance == "far":  return MSG_DRAFT_FAR[content].format(direction=MAP_TASK_DRAFT_DIRECTIONS[content][fact.direction])
    return MAP_TASK_DRAFT_DIRECTIONS[content][fact.direction]
