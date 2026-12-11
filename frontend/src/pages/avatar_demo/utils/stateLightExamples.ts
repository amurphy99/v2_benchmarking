/* The demo's state lights: a table to edit, presets, and runs through a turn.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/utils/stateLightExamples`

A chat's setup gives each conversation state a light (`avatar_setup.lights`,
`backend/.../consumers/HARNESS_PROTOCOL.md` §2), and an avatar drawn with lights
shows the shown state's. The demo's State Lights group edits such a table, and
this turns one into the frames a backend would send: the setup that carries it,
a plan that sets one state, and runs that walk through a turn the way a chat
does (idle, listening as the user's words arrive, thinking from the end of
their utterance, speaking while the sample reply plays, then idle again).

A table can also give the color the lights rest on in place of the avatar's
own (`own`): the backend's rests on white, and its speaking light is the Robot's
lilac. The first preset and the two flashes copy the backend's own
(`backend/chat_app/websocket/harnesses/features/state_lights/config.py`).

*/
import type { LightState, LightZone     } from "@/hooks/live-chat/avatarPlanFrames";
import      { LIGHT_STATES, LIGHT_ZONES } from "@/hooks/live-chat/avatarPlanFrames";
import type { ExampleFrame, PlanExample } from "./planExamples";

// The automatic looks the runs' setup switches on: all of a chat with cues, so each state shows its whole set
const DEMO_STATE_AUTO = {idle_glances: true, thinking_look: true, speech_gaze: false, listening_motions: true, state_eyes: true};

// How long the eyes hold the user's gaze as a reply starts
const DEMO_LOOK_BACK_MS = 1_500;

// The nod a sign of listening gives
const DEMO_SIGN_NOD = {name: "Nod", strength: 0.3};


// --------------------------------------------------------------------------------
// State Light Types
// --------------------------------------------------------------------------------
// One state's light as the group edits it
export type StateLook = {
    color    : string | null;   // A color name or "#rrggbb" (null leaves the color the lights rest on)
    zones    : LightZone[];     // Zones that take the color
    strength : number;          // How far from the color the lights rest on, 0 to 1
    onsetMs  : number;          // How long it takes to come in once the avatar enters the state, ms
    pulses   : boolean;         // Whether it pulses (a steady light otherwise)
    pulseLow : number;          // The strength a pulse dims to (no more than `strength`)
    pulseMs  : number;          // One swell of a pulse, ms
};

// Every state's light, and the color the lights rest on (a color name or "#rrggbb"; null keeps the avatar's own)
export type StateLookTable = Record<LightState, StateLook> & {own: string | null};

// One table to start from
export type StateLightPreset = {name: string; blurb: string; table: StateLookTable};

// One swell of a pulse unless a look picks another
const DEMO_PULSE_MS = 1_400;

// What each state is called on the page
export const DEMO_STATE_LABELS: Record<LightState, string> = {idle: "Idle", listening: "Listening", thinking: "Thinking", speaking: "Speaking"};


// --------------------------------------------------------------------------------
// Presets
// --------------------------------------------------------------------------------
// A steady look unless it pulses, and then down to half its strength unless it names a low
function look(
    color    : string | null,              // A color name or "#rrggbb" (null for no light)
    zones    : LightZone[],                // Zones that take the color
    strength : number,                     // How far from the color the lights rest on, 0 to 1
    onsetMs  : number,                     // How long it takes to come in, ms
    pulses   : boolean = false,            // Whether it pulses
    pulseLow : number  = strength / 2,     // The strength a pulse dims to
    pulseMs  : number  = DEMO_PULSE_MS,    // One swell of a pulse, ms
): StateLook {
    return {color, zones, strength, onsetMs, pulses, pulseLow, pulseMs};
}

// The backend's table: resting on white, a paler lilac while idle, and the Robot's lilac in full while speaking.
// Listening, thinking, and speaking pulse without dimming (each dims to its own strength), so their colors hold
// steady and only the glow swells, at each state's own pace
const DEMO_BACKEND_TABLE: StateLookTable = {
    own       : "white",
    idle      : look("lilac",  [...LIGHT_ZONES], 0.6, 1_500                  ),
    listening : look("green",  [...LIGHT_ZONES], 0.8,   250, true, 0.8, 3_500),
    thinking  : look("yellow", [...LIGHT_ZONES], 0.9,   400, true, 0.9, 2_500),
    speaking  : look("lilac",  [...LIGHT_ZONES], 1,     250, true, 1,   2_000),
};

// Speaking and idle in the earlier presets: the avatar's own lilac, and a darker shade of it
const DEMO_SPEAKING_LOOK = look(null,      [...LIGHT_ZONES],     1,     250);
const DEMO_IDLE_LOOK     = look("#6f62a3", ["antennas", "glow"], 0.7, 1_500);

// A listening or thinking look in one color (listening steady on the antennas and the glow, thinking a pulse on
// the antennas that rises over 4 s)
function listeningLook(color: string): StateLook { return look(color, ["antennas", "glow"], 0.6,   250      ); }
function thinkingLook (color: string): StateLook { return look(color, ["antennas"],         0.9, 4_000, true); }

// The tables to start from (the first is the backend's `STATE_LIGHT_OWN_COLOR` and `STATE_LIGHTS`; the rest keep the Robot's lilac)
export const DEMO_STATE_LIGHT_PRESETS: StateLightPreset[] = [
    {
        name  : "White, green, yellow",
        blurb : "Resting on white: a paler lilac while idle, green while listening, yellow while thinking, and lilac while speaking, those three with a slow swell of the glow.",
        table : DEMO_BACKEND_TABLE,
    },
    {
        name  : "Green, amber, lilac",
        blurb : "Green while listening, an amber pulse while thinking, and its own lilac while speaking.",
        table : {own: null, idle: DEMO_IDLE_LOOK, listening: listeningLook("green"), thinking: thinkingLook("orange"), speaking: DEMO_SPEAKING_LOOK},
    },
    {
        name  : "Blue, green, lilac",
        blurb : "Blue while listening and a green pulse while thinking, as the Pepper robot shows them.",
        table : {own: null, idle: DEMO_IDLE_LOOK, listening: listeningLook("blue"), thinking: thinkingLook("green"), speaking: DEMO_SPEAKING_LOOK},
    },
    {
        name  : "Green, white, lilac",
        blurb : "Green while listening and a white pulse while thinking: no two states differ by hue alone.",
        table : {own: null, idle: DEMO_IDLE_LOOK, listening: listeningLook("green"), thinking: thinkingLook("white"), speaking: DEMO_SPEAKING_LOOK},
    },
];


// --------------------------------------------------------------------------------
// Frames
// --------------------------------------------------------------------------------
// A table as a setup carries it (`avatar_setup.lights`): its own color and every state that has a color, in the wire format
export function stateLightsFrame(table: StateLookTable): Record<string, unknown> {
    const lights: Record<string, unknown> = (table.own === null) ? {} : {own: table.own};
    for (const state of LIGHT_STATES) {
        const {color, zones, strength, onsetMs, pulses, pulseLow, pulseMs} = table[state];
        if (color !== null) lights[state] = {color, zones, strength, in_ms: onsetMs, ...(pulses ? {pulse: {ms: pulseMs, low: pulseLow}} : {})};
    }
    return lights;
}

// The setup that carries a table, with a chat's automatic looks on
function setupFrame(table: StateLookTable): ExampleFrame {
    return {atMs: 0, type: "avatar_setup", data: {auto: DEMO_STATE_AUTO, lights: stateLightsFrame(table)}};
}

// A plan frame (each asks to hear when it ends, for the demo's log)
function planFrame(atMs: number, id: string, steps: Record<string, unknown>[]): ExampleFrame {
    return {atMs, type: "avatar_plan", data: {id, feedback: "end", steps}};
}

// The quick flash with a sign of listening, and the two soft pulses that tell the user to go on: the listening
// color at full strength (the backend's `STATE_LIGHT_FLASHES`; none when listening keeps the avatar's own color)
function flash(table: StateLookTable, kind: "sign" | "go_on"): Record<string, unknown> {
    const {color, zones} = table.listening;
    if (color === null)  return {};
    if (kind === "sign") return {light: {color, zones, strength: 1, in_ms: 120, hold_ms: 250, out_ms: 450}};
    return {light: {color, zones, strength: 1, in_ms: 200, hold_ms: 1_400, out_ms: 450, pulse: {ms: 700, low: 0.4, count: 2}}};
}

// Show one state with a table's lights (the page itself shows "speaking", so that one only applies the table)
export function stateExample(table: StateLookTable, state: LightState): PlanExample {
    const shown = (state === "speaking") ? "idle" : state;
    return {name: `State: ${DEMO_STATE_LABELS[state]}`, blurb: "", reply: null, frames: [setupFrame(table), planFrame(0, `state-${state}`, [{state: shown}])]};
}


// ================================================================================
// Runs Through a Turn
// ================================================================================
// The end of a turn, from the moment the user's utterance is finished: thinking with the eyes still on the user, the
// thinking look once the reply check lets the reply out, then the reply, with idle set as its audio starts
function turnEnd(finalAtMs: number, thinkMs: number): {frames: ExampleFrame[]; reply: {textAtMs: number}} {
    const textAtMs = finalAtMs + thinkMs;
    return {
        reply  : {textAtMs},
        frames : [
            planFrame(finalAtMs,       "turn-final",   [{state: "thinking", gaze: {on: "user"}}]),
            planFrame(finalAtMs + 850, "turn-verdict", [{state: "thinking", gaze: "release"}]),
            planFrame(textAtMs,        "turn-reply",   [{start_on: "reply_audio", state: "idle", gaze: {on: "user", hold_ms: DEMO_LOOK_BACK_MS}}]),
        ],
    };
}

// Runs that walk a table's lights through a turn, as a chat's frames would
export function stateLightRuns(table: StateLookTable): PlanExample[] {
    // Every run starts idle, with the table applied
    const start = [setupFrame(table), planFrame(0, "turn-idle", [{state: "idle"}])];

    const whole = turnEnd(4_500, 1_500);
    const long  = turnEnd(4_500, 7_000);
    const after = turnEnd(8_200, 1_500);
    return [
        {
            name   : "A Whole Turn",
            blurb  : "Idle, listening as their words arrive, thinking from the end of their utterance, speaking while the reply plays, and idle again.",
            reply  : whole.reply,
            frames : [...start, planFrame(1_500, "turn-listening", [{state: "listening"}]), ...whole.frames],
        },
        {
            name   : "A Long Think",
            blurb  : "The same turn with a reply that takes 7 s, so the thinking light shows through a long wait.",
            reply  : long.reply,
            frames : [...start, planFrame(1_500, "turn-listening", [{state: "listening"}]), ...long.frames],
        },
        {
            name   : "An Unfinished Thought",
            blurb  : "A sign of listening at a pause, then a false start: it begins to think, the reply check says they aren't done, and it goes back to listening with two soft pulses.",
            reply  : after.reply,
            frames : [
                ...start,
                planFrame(1_500, "turn-listening", [{state: "listening"}]),
                planFrame(2_800, "turn-sign",      [{move: DEMO_SIGN_NOD, ...flash(table, "sign")}]),
                planFrame(4_500, "turn-early",     [{state: "thinking", gaze: {on: "user"}}]),
                planFrame(5_350, "turn-go-on",     [{state: "listening", gaze: "release", move: DEMO_SIGN_NOD, ...flash(table, "go_on")}]),
                ...after.frames,
            ],
        },
    ];
}
