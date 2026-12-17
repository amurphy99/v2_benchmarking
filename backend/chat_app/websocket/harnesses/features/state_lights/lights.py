"""
State lights: a light for each conversation state, on an avatar drawn with them.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.features.state_lights.lights`

The avatar is always in one conversation state (idle, listening, thinking, or
speaking), which the chat type's plans and the shared `cues.TurnState` set in
either condition. While this feature is on, the chat's setup carries a light for
each state (`config.STATE_LIGHTS`) and the color the lights rest on in place of
the avatar's own, and the client shows the light of the state the avatar is in.
Switched off, the setup carries none, and the lights keep their own color.

Two moments inside the listening state get a flash of their own, on the signs
the backchannels feature gives: one quick flash with a sign at a pause, and two
soft pulses with the sign given while a reply is held.

A chat type opts in by building the feature, putting its table in its setup, and
handing it to its backchannels. It runs in the conditions
`FEATURE_STATE_LIGHTS_CONDITIONS` lists. Switched partway through a chat, it
sends the chat's setup again: a setup is what tells the client a condition
changed (`HARNESS_PROTOCOL.md` §2).

"""
from __future__ import annotations
from typing     import Awaitable, Callable, Literal, TYPE_CHECKING

# From this project
from ....services.bg_helpers import fire_and_log
from   ..config              import FEATURE_STATE_LIGHTS_CONDITIONS
from    .config              import STATE_LIGHT_FLASHES, STATE_LIGHT_OWN_COLOR, STATE_LIGHTS

if TYPE_CHECKING: from ...base import ChatHarness

# The moments that get a flash: a sign of listening at a pause, and the sign given while a reply is held
StateLightFlash = Literal["sign", "go_on"]


# --------------------------------------------------------------------------------
# State Lights
# --------------------------------------------------------------------------------
# Give each conversation state its light, and the signs of listening their flashes
class StateLights:
    NAME = "state_lights"  # Its name in `set_feature` and the control state

    # Switched on only in the conditions that use it (`send_setup` sends the chat's setup again after a switch)
    def __init__(self, harness: ChatHarness, send_setup: Callable[[], Awaitable[None]]) -> None:
        self.harness     = harness
        self.live        = False                                                   # The chat's first setup has gone out (its harness says so)
        self._on         = (harness.condition in FEATURE_STATE_LIGHTS_CONDITIONS)  # This connection's switch
        self._send_setup = send_setup

    # Whether the feature runs (the `set_feature` command flips it partway through a chat)
    @property
    def on(self) -> bool:
        return self._on

    # A switch after the chat's first setup sends the setup again, with or without the table
    # (a study step's switches are set before it, and ride on that first setup)
    @on.setter
    def on(self, on: bool) -> None:
        changed, self._on = (on != self._on), on
        if changed and self.live: fire_and_log(self._send_setup(), name=f"{self.harness.NAME}::state_lights")

    # The setup's `lights`: the color they rest on and each state's light, or none while switched off
    def table(self) -> dict[str, object]:
        return {"own": STATE_LIGHT_OWN_COLOR, **STATE_LIGHTS} if self._on else {}

    # What a sign of listening's step adds for its flash (nothing while switched off)
    def flash(self, kind: StateLightFlash) -> dict[str, object]:
        return {"light": STATE_LIGHT_FLASHES[kind]} if self._on else {}
