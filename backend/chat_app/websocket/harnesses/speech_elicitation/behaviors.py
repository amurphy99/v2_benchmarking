"""
The speech elicitation avatar: its setup, its sounds, and each reply's behavior.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.speech_elicitation.behaviors`

Sent whole only with the `cues` condition. The avatar holds nothing in this chat,
so the client's own automatic looks run too (`HARNESS_PROTOCOL.md` §2): glances
while idle, the eyes drifting while it speaks, and a sway while it listens. Its
eyes go up and aside while it thinks, from its thinking plan, which the reply
gate holds for its verdict (so they stay on the user until the reply is on its
way). On top of those, each reply's plan plays the behavior the reply picked as
its audio starts: one of the shared reactions (`harnesses/reactions.py`). This
chat offers the most of them, including the ones with a hand, since the avatar
holds nothing here.

Every plan here sets the conversation state too: idle as the chat starts and as
a reply's audio starts (the client shows it once that audio ends), and thinking
while a reply is worked out. Without cues, a plan goes out cut down to that
state (`avatar.condition_plan`).

The signs of listening (`features/backchannels/`) use this chat's sounds,
clips in the avatar's own voice sent once in the setup (§2, §3.3). At pauses,
"mm-hm", "yeah", and "right" take turns with silent signs. While the reply check
holds a reply, it can also pick a sound that fits what the user is saying ("oh,
wow", "oh no", "really?").

"""
from __future__ import annotations
from typing     import TYPE_CHECKING

# From this project
from ..features.backchannels.cue import BACKCHANNEL_NOD, BACKCHANNEL_SMILE, BACKCHANNEL_TILT, listening_sound
from ..reactions                 import reaction_steps

if TYPE_CHECKING:
    from ..avatar          import AvatarPlan, AvatarSetup, AvatarSounds
    from  .response_models import Behavior

# Session settings in each condition (with cues, the client's automatic looks, apart from the thinking look its
# thinking plan gives; without them, not even the small changes of the eyes with the state)
ELICITATION_SETUP_CUES    = {"rest": "Slightly Smiling Face", "auto": {"idle_glances": True,  "thinking_look": False, "speech_gaze": True,  "listening_motions": True }}
ELICITATION_SETUP_NO_CUES = {"rest": "Slightly Smiling Face", "auto": {"idle_glances": False, "thinking_look": False, "speech_gaze": False, "listening_motions": False, "state_eyes": False}}

# Holding the user's gaze as a reply starts
ELICITATION_LOOK_BACK_MS = 1_500

# Where the eyes go while a reply is worked out: up and to the side of the user (gaze units, §8.1)
ELICITATION_THINKING_LOOK = {"on": "user", "offset": [0.55, -0.55]}

# The avatar's listening sounds by content language: the name a sign plays -> the words it says
# (the last three fit only some of what a user says, so only the reply check picks them)
ELICITATION_SOUNDS = {
    "en": {
        "mm_hm"  : "Mm-hm.",
        "yeah"   : "Yeah.",
        "right"  : "Right.",
        "oh_wow" : "Oh, wow.",
        "oh_no"  : "Oh no.",
        "really" : "Really?",
    },
    "de": {
        "mm_hm"  : "Mhm.",
        "yeah"   : "Ja.",
        "right"  : "Genau.",
        "oh_wow" : "Oh, wow.",
        "oh_no"  : "Oh nein.",
        "really" : "Wirklich?",
    },
    "el": {
        "mm_hm"  : "Αχά.",
        "yeah"   : "Ναι.",
        "right"  : "Σωστά.",
        "oh_wow" : "Πω πω!",
        "oh_no"  : "Ωχ, όχι.",
        "really" : "Αλήθεια;",
    },
}

# The signs of listening at pauses, in turn (some silent, so the sounds don't come like a metronome)
ELICITATION_SIGNS: tuple[dict[str, object], ...] = (
    {"move": BACKCHANNEL_NOD,  "sound": listening_sound("mm_hm")},
    {"move": BACKCHANNEL_NOD,  "face": BACKCHANNEL_SMILE},
    {"move": BACKCHANNEL_NOD,  "sound": listening_sound("yeah")},
    {"move": BACKCHANNEL_TILT},
    {"move": BACKCHANNEL_NOD,  "sound": listening_sound("right"), "face": BACKCHANNEL_SMILE},
)


# --------------------------------------------------------------------------------
# Plans
# --------------------------------------------------------------------------------
# Session settings for the chat's condition, with the signs' sounds in either and each state's light while
# those are on (each setup replaces the last)
def setup_for(with_cues: bool, sounds: AvatarSounds, lights: dict[str, object]) -> AvatarSetup:
    setup = ELICITATION_SETUP_CUES if with_cues else ELICITATION_SETUP_NO_CUES
    return {**setup, "sounds": sounds, "lights": lights}

# Idle as the chat starts
def start_plan() -> AvatarPlan:
    return {"id": "start", "steps": [{"state": "idle"}]}

# Think while a reply is worked out, the eyes up and to the side
def thinking_plan(turn: int) -> AvatarPlan:
    return {"id": f"t{turn}-think", "turn": turn, "steps": [{"state": "thinking", "gaze": ELICITATION_THINKING_LOOK}]}

# A reply's plan: eyes on the user and its reaction as its audio starts, then idle once it has played
def reply_plan(turn: int, behavior: Behavior) -> AvatarPlan:
    steps = reaction_steps(behavior, {"start_on": "reply_audio", "state": "idle"}, {"on": "user", "hold_ms": ELICITATION_LOOK_BACK_MS})
    return {"id": f"t{turn}-reply", "turn": turn, "feedback": "end", "steps": steps}
