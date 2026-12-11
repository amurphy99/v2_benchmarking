"""
Each conversation state's light, and the flashes a sign of listening carries.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.features.state_lights.config`

An avatar drawn with lights (the web app's Robot) shows the light of the
conversation state it is in. The table goes to the client in the chat's setup
(`avatar_setup.lights`, `consumers/HARNESS_PROTOCOL.md` §2), and the client
changes the light as the state changes, so no plan carries a state's light.

While the feature is on, the lights rest on white instead of the Robot's lilac
(the setup's `own`), and lilac is the speaking light. Switched off, the setup
carries no table, and the Robot is lilac again.

A color is one of the protocol's names, shown in the avatar's own shade of it
("lilac" is the Robot's own color), or "#rrggbb". The avatar demo page's State Lights group edits a copy of this
table and hands it back in the setup's form with "Copy table" (`own` there is
`STATE_LIGHT_OWN_COLOR` here). Its first preset copies these values
(`frontend/src/pages/avatar_demo/utils/stateLightExamples.ts`).

"""
# What the lights rest on wherever no state's light shows (in place of the Robot's lilac)
STATE_LIGHT_OWN_COLOR = "white"

# The color the avatar shows while it listens (its flashes are the same color at full strength)
STATE_LIGHT_LISTENING_COLOR = "green"

# Every zone: the antenna tips, the face on the screen, and its glow on the glass
STATE_LIGHT_ZONES = ("antennas", "face", "glow")

# --------------------------------------------------------------------------------
# State Lights
# --------------------------------------------------------------------------------
# The light each conversation state shows: idle a paler lilac over the white, speaking the Robot's lilac in full.
# A light comes in from nothing over its `in_ms` while the one before it goes out (thinking's is on within 0.4 s).
# A pulse dims from the light's strength to its `low` and back: every pulse's `low` here is its light's strength,
# so the colors hold steady, and a pulse only swells the Robot's halos and the glow on its glass, at its state's pace
STATE_LIGHTS = {
    "idle"      : {"color": "lilac",                     "zones": STATE_LIGHT_ZONES, "strength": 0.6, "in_ms": 1_500},
    "listening" : {"color": STATE_LIGHT_LISTENING_COLOR, "zones": STATE_LIGHT_ZONES, "strength": 0.8, "in_ms":   250, "pulse": {"ms": 3_500, "low": 0.8}},
    "thinking"  : {"color": "yellow",                    "zones": STATE_LIGHT_ZONES, "strength": 0.9, "in_ms":   400, "pulse": {"ms": 2_500, "low": 0.9}},
    "speaking"  : {"color": "lilac",                     "zones": STATE_LIGHT_ZONES, "strength": 1,   "in_ms":   250, "pulse": {"ms": 2_000, "low": 1}},
}

# A plan's `light` with a sign of listening: one quick flash at a pause, and two soft pulses while a reply is held
STATE_LIGHT_FLASHES = {
    "sign"  : {"color": STATE_LIGHT_LISTENING_COLOR, "zones": STATE_LIGHT_ZONES, "strength": 1, "in_ms": 120, "hold_ms":   250, "out_ms": 450},
    "go_on" : {"color": STATE_LIGHT_LISTENING_COLOR, "zones": STATE_LIGHT_ZONES, "strength": 1, "in_ms": 200, "hold_ms": 1_400, "out_ms": 450, "pulse": {"ms": 700, "low": 0.4, "count": 2}},
}
