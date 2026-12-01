"""
System prompts for the Map Task's calls, and the map facts each call gets.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.map_task.prompts`

Every call gets the same follower instructions, then its own task, then the facts
about the avatar's map worked out in code for this turn (`understanding.py`). The
model sees its own coordinates, landmark extents, and recent committed trail.
It never receives the giver's route or the giver's landmark coordinates.
Each task lists the fields its response fills in, because the model never sees
the schema's field descriptions (`response_models.py`). The calls that write the
reply also pick its reaction from the shared ones this chat offers, in the Map
Task's own words for when each fits (`harnesses/reactions.py`).

The reply check (`features/reply_gate/`) gets this chat's own notes on telling
whether a direction is finished, and every landmark name on either map, so it can
tell a misheard name from one the avatar's map simply lacks. The shared intro
(`features/intro/`) gets the Map Task's own lines: what it is, how it works, and
the first thing the avatar says once the user is ready.

"""
from __future__ import annotations
from typing     import TYPE_CHECKING, get_args

# From this project
from ..features.intro.flow import IntroScript
from ..reactions           import reaction_lines
from  .geometry            import MAP_TASK_BESIDE_GAP, MAP_TASK_STEPS, region
from  .response_models     import MAP_TASK_MAX_WAYPOINTS, MapTaskReaction

if TYPE_CHECKING:
    from .maps          import TaskMap
    from .understanding import TurnReading

# How each direction reads from the follower's spot ("the bus is to your right")
MAP_TASK_DIRECTION_WORDS = {
    "up"         : "above you",
    "up_right"   : "up to your right",
    "right"      : "to your right",
    "down_right" : "down to your right",
    "down"       : "below you",
    "down_left"  : "down to your left",
    "left"       : "to your left",
    "up_left"    : "up to your left",
}

# How far a landmark is, in words (one right next to the avatar is described on its own)
MAP_TASK_DISTANCE_WORDS = {"near": "nearby", "far": "far away"}

# Recent committed points supplied for instructions such as "keep going"
MAP_TASK_CONTEXT_POINTS = 8


# --------------------------------------------------------------------------------
# Prompt Templates
# --------------------------------------------------------------------------------
# How to play, for every call
FOLLOWER_SYSTEM = """
You are playing the Map Task, a game for two people with slightly different maps. You are the
instruction follower. The other person, the giver, has a route drawn on their map and is
describing it so you can follow it on yours.

Neither of you can see the other's map. Some landmarks differ between the two: the giver may have
a landmark you don't, you may have one they don't, or a landmark may be in a different place.

How to play:
- Follow the giver's directions on your map, one step at a time.
- Answer questions about your map truthfully, using only the facts about your map below.
- When they name a landmark you don't have, say so, and mention what you do have nearby if it helps.
- When a direction is unclear, ask one short question instead of guessing.
- Talk like a person playing the game: short, plain sentences, usually under 15 words.
- Use coordinates internally to draw your path; never read ids or coordinates aloud.
- Move only when instructed. Questions, acknowledgements, and requests for clarification
  do not authorize a move. If you need clarification, choose stay.
- You do not know the giver's route or finish. Never invent the rest of the route.
- When the giver says you have reached the finish, asks whether you have, or says yes after you
  asked whether you're at the finish, choose act finish. You can't see the finish, so never
  answer that yourself: choosing finish lets you check your spot with them.
""".strip()

# The `act` field, for the calls that fill it in
ACT_FIELD = """
- act: what your reply does. acknowledge: you understood a direction. answer: you answered a
  question about your map. clarify: you need them to explain. report_missing: they named
  something your map doesn't have. finish: they say you have reached the finish or the end of
  the route, ask whether you have ("are you at the finish?" is finish, not answer), or say yes
  after you asked whether you're at the finish (still fill in any move they gave). other:
  anything else.
""".strip()

# The `move` field, for the calls that fill it in
MOVE_FIELD = f"""
- move: where the giver told you to go, as one of these kinds:
  - stay: they didn't tell you to move, or you can't tell where yet.
  - to_landmark: go to a landmark on your map. landmark is its id, and side is where you stop:
    at (reach its nearest edge), above, below, left_of, or right_of.
  - direction: go one way with no landmark to aim for. direction is up, up_right, right,
    down_right, down, down_left, left, or up_left (up is toward the top of the map), and size
    is how far: small (a bit), medium, or large (a long way).
  - path: draw through open space using points, an ordered list of 1 to
    {MAP_TASK_MAX_WAYPOINTS} [x, y] waypoints. Start from your current position; include
    every bend and the final stop, without repeating the starting point. Use this for
    multiple directions in one turn, precise distances, passing beside a landmark,
    going between landmarks, and curving around them. Do not reduce these to a jump
    to a landmark. Paths are straight segments between successive points; approximate
    a curve with enough points to keep the segments outside the landmark's radius.
    Landmarks are regions, not point targets. Keep the requested side and clearance
    along the whole path, not just at its endpoint. Crossing a region is allowed when
    explicitly requested (for example crossing a bridge).

Coordinate rules: x increases rightward, y downward, both in [0, 1]. Distances are
in map units (1 = the paper's longer side). For a distance d, a horizontal change
is d / scale[0], and a vertical change is d / scale[1]. A circular landmark reaches
radius / scale[0] across and radius / scale[1] down from its center. A usual gap
beside its edge is {MAP_TASK_BESIDE_GAP}. Direction step lengths are {MAP_TASK_STEPS}.
For "continue", use the last distinct segment of your committed trail. Ask which
way if there is no established direction. Stop at the paper's boundary.

Example on a landscape map with scale [1, 0.704762], starting at [0.30, 0.66]:
"right a little, then up a little" becomes path points [[0.38, 0.66], [0.38, 0.546486]].
Both legs have length 0.08 map units. Do not jump diagonally to the final point.
""".strip()

# The Map Task's own words for when each of its reactions fits (`harnesses/reactions.py`)
MAP_TASK_REACTION_WHEN = {
    "smile"     : "when they say you're doing well or got it right",
    "laugh"     : "when they make a joke",
    "surprised" : "when they tell you something you didn't expect",
    "grimace"   : "when they say you went the wrong way",
}

# The `reaction` field, for the calls that write the reply
REACTION_FIELD = f"""
- reaction: the look on your face while you say it. Choose one only when it fits:
{reaction_lines(get_args(MapTaskReaction), MAP_TASK_REACTION_WHEN)}
""".strip()

# The single-call pipeline's task
FOLLOW_TASK = f"""
Reply to the giver's latest message, and work out the move they asked for. Fill in:
- basis: one short reason for your reply and move.
{ACT_FIELD}
{MOVE_FIELD}

{REACTION_FIELD}
- message: what you say back, in one or two short sentences.
""".strip()

# The draft-and-check pipeline's task (`draft` is the answer drafted from the map)
CHECK_TASK = """
The giver asked about your map, and this answer was drafted from your map's facts:
"{draft}"

Check it against what they asked and the facts below. Fill in:
- ok: true if the draft truthfully answers their question. false if it doesn't, for example
  when they asked whether something is in a particular place and the draft doesn't settle it.
- message: when ok is false, the corrected reply in one or two short sentences. Otherwise null.
""".strip()

# The first task of the assess-then-reply pipeline
ASSESS_TASK = f"""
The giver named something your map doesn't have, so think it through before you answer.
Don't move toward something you can't find on your map. Fill in:
- basis: one short reason for your assessment.
- meaning: what the giver is saying or asking, briefly.
- conflict: what on your map doesn't match what they said, or null when nothing does.
{ACT_FIELD}
{MOVE_FIELD}
""".strip()

# The second task of the assess-then-reply pipeline (`assessment` is the first call's result)
REPLY_TASK = f"""
Reply to the giver's latest message, using your assessment of it:
{{assessment}}

Say clearly what doesn't match your map, and offer what you do have nearby if it helps. Fill in:
{REACTION_FIELD}
- message: what you say back, in one or two short sentences.
""".strip()

# What the reply check should know about this chat when it judges whether the user is done
MAP_TASK_TURN_END_NOTES = """
- The user is giving the avatar directions across a map, often a piece at a time. A direction
  that breaks off before where it stops ("go down past the", "keep going until"), or ends on
  "and" or "then", isn't finished. A whole step ("go down to the bus") or a question about the
  avatar's map ("do you have a bridge?") is finished, even when more steps will follow.
""".strip()

# What the reply check should know about this chat when it looks for a misheard word (`names`: every landmark name on either map)
MAP_TASK_MISHEARD_NOTES = """
- The user names landmarks from their own map. A landmark name from either map, said as it is,
  is never misheard, even when the avatar's map doesn't have it: the maps differ on purpose, and
  the avatar handles that itself.
- For landmark names, unlike other words, choose clarify when a word sounds like one of them but
  isn't one ("the wind meal" for "the windmill"), even when you can tell which name they meant:
  the avatar only knows a landmark by its exact name.
- The landmark names on the two maps: {names}.
""".strip()

# What an answer to the intro that already starts the task holds (only the reading call sees it)
MAP_TASK_INTRO_STARTS_TASK = "a direction to follow, a landmark, or a question about the maps"

# The Map Task's lines for the shared intro (`features/intro/`), in plain words, by content language
MAP_TASK_INTRO = {
    "en": IntroScript(
        about       = "Today we're going to do a map task together, where you guide me along a route on your map.",
        rules       = (
            "Here's how it works. Your map has a route on it, from the start to the finish. My map shows the same "
            "place, but without the route, and some of our landmarks are different. We can't see each other's maps, "
            "so describe the route to me step by step, and I'll follow along on mine."
        ),
        start       = "I'm at the start. Where should I go first?",
        starts_task = MAP_TASK_INTRO_STARTS_TASK,
    ),
    "de": IntroScript(
        about       = "Heute machen wir zusammen eine Kartenaufgabe, bei der Sie mich an einer Route auf Ihrer Karte entlangführen.",
        rules       = (
            "So funktioniert es: Auf Ihrer Karte ist eine Route eingezeichnet, vom Start bis zum Ziel. Meine Karte zeigt "
            "denselben Ort, aber ohne die Route, und einige unserer Orientierungspunkte sind verschieden. Wir können die Karte "
            "des anderen nicht sehen. Beschreiben Sie mir also die Route Schritt für Schritt, und ich folge ihr auf meiner Karte."
        ),
        start       = "Ich bin am Start. Wohin soll ich zuerst gehen?",
        starts_task = MAP_TASK_INTRO_STARTS_TASK,
    ),
    "el": IntroScript(
        about       = "Σήμερα θα κάνουμε μαζί μια άσκηση με χάρτες, όπου θα με καθοδηγήσετε σε μια διαδρομή που υπάρχει στον χάρτη σας.",
        rules       = (
            "Να πώς γίνεται. Ο χάρτης σας έχει μια διαδρομή, από την αφετηρία μέχρι τον τερματισμό. Ο δικός μου χάρτης δείχνει "
            "το ίδιο μέρος, αλλά χωρίς τη διαδρομή, και κάποια από τα σημεία μας διαφέρουν. Δεν βλέπουμε ο ένας τον χάρτη του άλλου, "
            "οπότε περιγράψτε μου τη διαδρομή βήμα βήμα, κι εγώ θα την ακολουθώ στον δικό μου."
        ),
        start       = "Είμαι στην αφετηρία. Προς τα πού να πάω πρώτα;",
        starts_task = MAP_TASK_INTRO_STARTS_TASK,
    ),
}


# ================================================================================
# Build Messages
# ================================================================================
# One call's messages: how to play, this call's task, and the map facts, then the conversation
def build_messages(task: str, reading: TurnReading, history: list[dict[str, str]]) -> list[dict[str, str]]:
    system = f"{FOLLOWER_SYSTEM}\n\nYOUR TASK:\n{task}\n\n{facts_block(reading)}"
    return [{"role": "system", "content": system}, *history]

# The avatar's map as seen from its spot: every landmark, the ones just named first
def facts_block(reading: TurnReading) -> str:
    lines = [f"YOUR MAP (you are {region(reading.position)}):"]
    lines.append(f"Your position: {list(reading.position)}; paper scale: {list(reading.task_map.scale)}.")
    lines.append(f"Recent committed trail: {[list(point) for point in reading.path[-MAP_TASK_CONTEXT_POINTS:]]}")
    for fact in reading.facts:
        # Where it is from the avatar (one right next to it needs no direction)
        if fact.distance == "here": where = "right next to you"
        else:                       where = f"{MAP_TASK_DISTANCE_WORDS[fact.distance]}, {MAP_TASK_DIRECTION_WORDS[fact.direction]}"

        # Its other names, and whether the giver just said it
        aliases = f" (also called: {', '.join(fact.landmark.names[1:])})" if fact.landmark.names[1:] else ""
        named   = "; the giver just named it" if fact.mentioned else ""
        lines.append(f"- {fact.landmark.label}{aliases} [id: {fact.landmark.id}]: {where}; it's {fact.region}{named}")
        lines.append(f"  center: {list(fact.landmark.at)}; radius: {fact.landmark.radius} map units")

    # Names the giver said that the avatar's map lacks
    if reading.missing: lines.append(f"NOT ON YOUR MAP (the giver named these, but your map doesn't have them): {', '.join(reading.missing)}")
    return "\n".join(lines)

# The reply check's notes on misheard words for one pair of maps (every landmark name on either one)
def misheard_notes(task_map: TaskMap) -> str:
    return MAP_TASK_MISHEARD_NOTES.format(names=", ".join(sorted(task_map.lexicon)))
