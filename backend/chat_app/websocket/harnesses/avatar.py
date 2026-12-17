"""
Avatar frames: the robot mood vocabulary, and capable avatars' setups and plans.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.avatar`

Moods go out as `robot_action` emotions. The backend sends every frontend the
same vocabulary, and each one maps it onto what its own avatar can do
(`CLIENT_PROTOCOL.md` §3.1).

A plan-driven chat type drives a capable avatar with `avatar_setup` and
`avatar_plan` frames instead (`consumers/HARNESS_PROTOCOL.md`), and sends no
moods: a `robot_action` cuts the running plan short. Its harness builds each plan
from the avatar's own names, and the client rejects any plan it can't run whole.

The avatar is always in one conversation state, and a plan step sets it. A chat
with cues gets each plan whole. A chat without them gets the same plans cut down
to the state they set (`condition_plan`), so the state changes at the same
moments in both, and an avatar's state lights can follow it in either
(`features/state_lights/`).

A task chat's avatar can also have a prop of its own (its map, its card). Each
of its plans is built whole, with three parts beside the state it sets: the
prop's coming and going, its use (it is raised, lowered, and looked at), and the
avatar's other cues (its faces, its movements, and where else it looks).
`prop_plan` sends the parts a chat shows. The prop has a setting of its own
(`features/props/`), with three levels: no prop at all, a prop that is shown and
never used, and a prop in use. So a chat without cues can still use its prop,
and a chat with cues can run with its prop only shown, or with none.

A prop held through the chat rests somewhere between turns: the map and the card
lowered, and a laptop with its lid partway open. How far it is raised as it
comes out is part of its coming, so a shown prop keeps that and no other raise,
and a level set partway through a chat takes the prop to where the new level
rests (`prop_level_plan`).

A setup can also carry a few short sounds in the avatar's own voice ("mm-hm",
"yeah") for plans to play by name. `synthesize_sounds` makes them with the same
text-to-speech voice the chat's replies use, once per process for each voice.

"""
from __future__ import annotations
from typing     import Literal, TYPE_CHECKING

import asyncio, base64

# From this project
from ..consumers.utils.groups import format_send_actions_command

if TYPE_CHECKING:
    from ..consumers.consumers            import ChatConsumer
    from ..services.speech.tts.tts_google import TextToSpeechProvider
    from  .languages                      import ChatLanguage

# Moods the LLM may choose (`frontend/src/pages/admin/capabilities/profiles.ts` copies them)
# TODO: Add these to the response model
ResponseMood = Literal["Neutral", "Grumpy", "Happy", "Love", "Sad", "Scared", "Sick", "Surprised", "Thinking", "Tired"]

# One `avatar_setup` or `avatar_plan` body, in the wire format (`HARNESS_PROTOCOL.md` §2 and §3)
AvatarSetup = dict[str, object]
AvatarPlan  = dict[str, object]

# A setup's `sounds`: each name's clip as base64 PCM (16-bit mono) and its sample rate (§2)
AvatarSounds = dict[str, dict[str, object]]

# Gaze frames on a prop (`HARNESS_PROTOCOL.md` §9.4): a look there is part of what the prop does
PROP_GAZE_FRAMES = frozenset({"map", "card", "laptop", "hologram_left", "hologram_right"})

# What a step says about when it runs, and not what it does (§3.2)
STEP_TIMING_KEYS = ("start_on", "wait_ms", "hold_audio_ms", "response_id", "ms")

# What a `prop` action says about the prop coming and going (§3.3): the rest of it is the prop's use
# (but for the `raise` beside a `hold` that brings it out, which is how it comes)
PROP_PRESENCE_KEYS = ("hold", "screens")

# How far a held prop is raised between turns, by level (the map and the card: lowered at both)
PROP_RESTS_LOWERED = {"shown": 0, "used": 0}

# The eyes while a reply is worked out with no prop to turn to: up and aside (gaze units, §8.1)
THINKING_LOOK = {"on": "user", "offset": [0.55, -0.55]}

# Clips synthesized so far, by voice and words spoken (every chat in one language shares a voice)
_sound_clips: dict[tuple[str, str], dict[str, object]] = {}


# --------------------------------------------------------------------------------
# Send Avatar Frames
# --------------------------------------------------------------------------------
# Send a mood to the primary client as a `robot_action` emotion, label unchanged
async def send_mood(consumer: ChatConsumer, mood: ResponseMood) -> None:
    await format_send_actions_command(consumer, {"data": {"kind": "emotion", "value": mood}})

# Send session settings to the primary client (each setup replaces the last, and plans never cancel it)
async def send_avatar_setup(consumer: ChatConsumer, setup: AvatarSetup) -> None:
    await consumer.send_json({"type": "avatar_setup", "data": setup})

# Send a plan to the primary client (it drops every older plan's waiting steps)
async def send_avatar_plan(consumer: ChatConsumer, plan: AvatarPlan) -> None:
    await consumer.send_json({"type": "avatar_plan", "data": plan})


# --------------------------------------------------------------------------------
# Setup Sounds
# --------------------------------------------------------------------------------
# Synthesize a setup's sounds in the chat's voice (`words`: the name a plan uses -> the words said)
async def synthesize_sounds(words: dict[str, str], language: ChatLanguage) -> AvatarSounds:
    # Imported here so the harness modules still load where the Google client isn't installed
    from ..services.speech.tts.tts_google import TextToSpeechProvider

    # Each voice's clip is made once, and the missing ones all together (a connecting chat waits)
    voice   = language.tts_voice
    missing = {text for text in words.values() if (voice, text) not in _sound_clips}
    if missing:
        provider = TextToSpeechProvider(language)
        await asyncio.gather(*(_make_clip(provider, voice, text) for text in missing))

    return {name: _sound_clips[(voice, text)] for name, text in words.items()}

# Make one clip off the event loop (the provider's call blocks)
async def _make_clip(provider: TextToSpeechProvider, voice: str, text: str) -> None:
    pcm, sample_rate, _, _ = await asyncio.to_thread(provider.synthesize_speech, text)

    # A session saved with a cue set must have run with that set's sounds
    if not pcm: raise RuntimeError(f"No audio was synthesized for the avatar sound {text!r}")
    _sound_clips[(voice, text)] = {"audio": base64.b64encode(pcm).decode("ascii"), "sample_rate": sample_rate}


# --------------------------------------------------------------------------------
# Shared Plans
# --------------------------------------------------------------------------------
# The held prop down and the eyes free at once, after a cancelled reply (`cues.TurnState` sets the state it leaves)
def listening_plan(turn: int) -> AvatarPlan:
    return {"id": f"t{turn}-listen", "turn": turn, "steps": [{"prop": {"raise": 0}, "gaze": "release"}]}

# Take the prop to where a level set partway through a chat leaves it (None: it is there already)
def prop_level_plan(
    turn   : int,               # The harness's turn number (in the plan's id)
    held   : str | None,        # The prop the avatar holds through the chat (None for one that is out only for a turn)
    before : str,               # The level the prop was set to
    after  : str,               # The level it is set to now
    rests  : dict[str, float],  # How far a held prop is raised between turns, at each level it is out at
) -> AvatarPlan | None:
    # Put away, brought out as its level rests, or moved to where its level rests
    # (the eyes come off a prop that was in use, and one that is out only for a turn is closed)
    eyes = {"gaze": "release"} if (before == "used") else {}
    if   after  == "none":              step = {"prop": {"hold": None}, **eyes}
    elif held is None:                  step = {"prop": {"raise": 0}, **eyes} if (before == "used") else None
    elif before == "none":              step = {"prop": held_prop_out(held, rests[after])}
    elif before == "used":              step = {"prop": {"raise": rests[after]}, **eyes}
    elif rests[after] != rests[before]: step = {"prop": {"raise": rests[after]}}
    else:                               step = None
    return None if (step is None) else {"id": f"t{turn}-prop-{after}", "turn": turn, "steps": [step]}

# The `prop` action that brings a held prop out as it rests (lowered needs no `raise`)
def held_prop_out(held: str, rest: float) -> dict[str, object]:
    return {"hold": held, "raise": rest} if (rest > 0) else {"hold": held}

# Set the conversation state now, and nothing else
def state_plan(state: str, turn: int) -> AvatarPlan:
    return {"id": f"t{turn}-{state}", "turn": turn, "steps": [{"state": state}]}


# --------------------------------------------------------------------------------
# Plans by Condition
# --------------------------------------------------------------------------------
# The plan a chat's condition gets: whole with cues, and cut down to the state it sets without them
def condition_plan(plan: AvatarPlan, with_cues: bool) -> AvatarPlan:
    return plan if with_cues else state_only(plan)

# A plan that sets a state, cut down to the steps that do, each with only its moment and its state
# (it asks for no feedback: nothing but the state is left to report on)
def state_only(plan: AvatarPlan) -> AvatarPlan:
    kept  = {key: plan[key] for key in ("id", "turn", "expire_ms") if key in plan}
    steps = [{key: step[key] for key in ("start_on", "wait_ms", "state") if key in step} for step in plan["steps"] if "state" in step]
    return {**kept, "steps": steps}


# --------------------------------------------------------------------------------
# Plans for a Chat With a Prop
# --------------------------------------------------------------------------------
# Cut a plan to what a chat shows: its cues' part, and what its prop's level leaves of the prop
# (whole with cues and the prop in use, and only the state it sets when nothing else is left)
def prop_plan(plan: AvatarPlan, with_cues: bool, level: str) -> AvatarPlan:
    if with_cues and (level == "used"): return plan

    # Each step's parts (a step with nothing left, not even a moment to measure from, is left out)
    steps = [kept for kept in (_shown_step(step, with_cues, level) for step in plan["steps"]) if kept]
    shown = {**plan, "steps": steps}
    return shown if any(_shows(step) for step in steps) else state_only(shown)

# Keep the parts of a step a chat shows: its moment, its state, and what the prop's level leaves
# (everything else only with cues)
def _shown_step(step: dict[str, object], with_cues: bool, level: str) -> dict[str, object]:
    kept = {}
    for key, value in step.items():
        if   (key in STEP_TIMING_KEYS) or (key == "state"): kept[key] = value
        elif key == "prop":                                 kept.update(_shown_prop(value, level))
        elif key == "gaze":                                 kept.update(_shown_gaze(value, with_cues, level))
        elif with_cues:                                     kept[key] = value
    return kept

# Keep what a prop's level leaves of a `prop` action: all of it in use, and nothing for no prop
# (shown, only its coming and going: how far it is raised as it comes out, and no other raise)
def _shown_prop(prop: dict[str, object], level: str) -> dict[str, object]:
    if level == "used": return {"prop": prop}
    if level == "none": return {}

    # A `raise` stays only beside a `hold` that brings the prop out (an action may leave `hold` out)
    there = {key: prop[key] for key in PROP_PRESENCE_KEYS if key in prop}
    if (prop.get("hold") is not None) and ("raise" in prop): there["raise"] = prop["raise"]

    # The time it takes stays only with a coming or a going to take it
    if there and ("move_ms" in prop): there["move_ms"] = prop["move_ms"]
    return {"prop": there} if there else {}

# Keep a look at the prop only while the prop is in use, and any other look only with cues
# (in use without cues, that other look lets the eyes go, so no look at the prop is left holding them)
def _shown_gaze(gaze: object, with_cues: bool, level: str) -> dict[str, object]:
    if _looks_at_prop(gaze): return {"gaze": gaze} if (level == "used") else {}
    if with_cues:            return {"gaze": gaze}
    return {"gaze": "release"} if (level == "used") else {}

# Whether a step still shows anything beside its moment and its state
def _shows(step: dict[str, object]) -> bool:
    return any((key not in STEP_TIMING_KEYS) and (key != "state") for key in step)

# Whether a step's gaze is a look at a prop (the other gaze is the word "release")
def _looks_at_prop(gaze: object) -> bool:
    return isinstance(gaze, dict) and (gaze["on"] in PROP_GAZE_FRAMES)
