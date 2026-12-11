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
    from ..consumers.consumers import ChatConsumer
    from  .languages           import ChatLanguage

# Moods the LLM may choose (`frontend/src/pages/admin/capabilities/profiles.ts` copies them)
# TODO: Add these to the response model
ResponseMood = Literal["Neutral", "Grumpy", "Happy", "Love", "Sad", "Scared", "Sick", "Surprised", "Thinking", "Tired"]

# One `avatar_setup` or `avatar_plan` body, in the wire format (`HARNESS_PROTOCOL.md` §2 and §3)
AvatarSetup = dict[str, object]
AvatarPlan  = dict[str, object]

# A setup's `sounds`: each name's clip as base64 PCM (16-bit mono) and its sample rate (§2)
AvatarSounds = dict[str, dict[str, object]]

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

    # Each voice's clip is made once, off the event loop (the provider's call blocks)
    voice    = language.tts_voice
    missing  = [text for text in words.values() if (voice, text) not in _sound_clips]
    provider = TextToSpeechProvider(language) if missing else None
    for text in missing:
        pcm, sample_rate, _, _ = await asyncio.to_thread(provider.synthesize_speech, text)

        # A session saved with a cue set must have run with that set's sounds
        if not pcm: raise RuntimeError(f"No audio was synthesized for the avatar sound {text!r}")
        _sound_clips[(voice, text)] = {"audio": base64.b64encode(pcm).decode("ascii"), "sample_rate": sample_rate}

    return {name: _sound_clips[(voice, text)] for name, text in words.items()}


# --------------------------------------------------------------------------------
# Shared Plans
# --------------------------------------------------------------------------------
# The held prop down and the eyes free at once, after a cancelled reply (`cues.TurnState` sets the state it leaves)
def listening_plan(turn: int) -> AvatarPlan:
    return {"id": f"t{turn}-listen", "turn": turn, "steps": [{"prop": {"raise": 0}, "gaze": "release"}]}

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
