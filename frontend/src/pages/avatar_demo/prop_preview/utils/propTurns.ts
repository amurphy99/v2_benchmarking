/* The prop preview page's turns and hand moves, as the plans a chat sends.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/utils/propTurns`

A turn is one whole exchange with a prop, built from the page's options and
sent like any example plan (`usePlanExamples`): the avatar is idle, hears the
user, thinks with the prop until the reply's text arrives, and speaks the
sample reply. The laptop and the hologram screens come out to think and go
away for the reply. The map and the card are held the whole time, as their
chats hold them: raised to think and lowered for the reply.

The options are the choices a chat's own plans would have to make: whether the
avatar ponders for a moment before turning to the prop, which hologram screens
open, and when the prop goes away (or down) once the reply starts. A long
think adds what fills the extra time: a glance up at the user partway, or, with
both screens, more turns from one to the other (the reply's plan cuts off the
turns still waiting).

Each turn comes with its captions (`useTurnCaption`). Every plan here is sent
with one setup: plans own the conversation state and the thinking look, and
each state shows the backend's light.

The page also offers each prop's example plans (`PREVIEW_PROP_EXAMPLES`): the
ones written for the avatar demo (`planExamples`, `robotPropExamples`), with
the same state lights added to the setup each one sends.

*/
import type { PropName, PropScreens                                             } from "@/hooks/live-chat/avatarPlanFrames";
import type { ExampleFrame, PlanExample                                         } from "@/pages/avatar_demo/utils/planExamples";
import      { DEMO_CARD_EXAMPLES, DEMO_MAP_EXAMPLES                             } from "@/pages/avatar_demo/utils/planExamples";
import      { DEMO_HOLOGRAM_EXAMPLES, DEMO_HOLOGRAM_STAYS_MS                    } from "@/pages/avatar_demo/utils/robotPropExamples";
import      { DEMO_LAPTOP_EXAMPLES, DEMO_THINK_FIRST_MS, DEMO_THINK_PONDERING   } from "@/pages/avatar_demo/utils/robotPropExamples";
import      { DEMO_CARD_READ_AT                                                 } from "@/pages/avatar_demo/utils/sampleCard";
import      { DEMO_STATE_LIGHT_PRESETS, stateLightsFrame                        } from "@/pages/avatar_demo/utils/stateLightExamples";
import type { ConversationState                                                 } from "@/pages/common/avatar/avatarRegistry";
import type { CaptionStep                                                       } from "./useTurnCaption";

// A turn's times, from the click: the user starts talking, stops (the avatar starts thinking), and the reply's text
// arrives after a short think or a long one
const PREVIEW_LISTEN_AT_MS  = 500;
const PREVIEW_THINK_AT_MS   = 2_600;
const PREVIEW_THINK_MS      = 5_000;
const PREVIEW_LONG_THINK_MS = 9_200;

// Thinking: how long after the prop starts out the avatar turns to it, and a long think's glance up at the user
const PREVIEW_TURN_AFTER_MS   = 250;
const PREVIEW_GLANCE_AFTER_MS = 4_600;
const PREVIEW_GLANCE_MS       = 900;

// With one hologram screen, a look back at the user between stays on it
const PREVIEW_SCREEN_GLANCE_MS = 800;

// The reply: how long the look back at the user holds, and how far into its audio "a moment in" is
const PREVIEW_LOOK_BACK_MS  = 1_500;
const PREVIEW_AWAY_AFTER_MS = 1_600;

// The lights each conversation state shows (the backend's own table)
export const PREVIEW_STATE_LIGHTS = stateLightsFrame(DEMO_STATE_LIGHT_PRESETS[0].table);

// The laptop's lid half shut, as a `prop.raise` (0 is shut, 1 is open): where it rests between turns
// in a Negotiation chat (the backend's `NEGOTIATION_LAPTOP_REST_RAISE`). The hands show above 0.55
export const PREVIEW_LAPTOP_HALF_SHUT = 0.5;


// --------------------------------------------------------------------------------
// Turn Types
// --------------------------------------------------------------------------------
// When the prop goes away once the reply starts: as it starts, a moment in, or at its end ("shut" is the laptop's
// own: its lid shuts as the reply starts, and it goes away at the end)
export type PropAway = "start" | "soon" | "shut" | "end";

// The choices a turn is built from
export type TurnOptions = {
    thinkFirst : boolean;       // A moment of thought (the Pondering Face) before the avatar turns to the prop
    screens    : PropScreens;   // Which hologram screens open
    away       : PropAway;      // When the prop goes away (the map and the card: when they come down)
};

// A turn ready to run: its frames and reply, and what to say it is doing as it goes
export type PreviewTurn = {example: PlanExample; captions: CaptionStep[]};

// What the page needs to know about one prop
type PropPart = {
    label : string;                    // Its name on the page
    held  : boolean;                   // Held through the whole turn and lowered for the reply (else brought out to think)
    setup : Record<string, unknown>;   // Its chat's setup, but the lights
    out   : Record<string, unknown>;   // The prop action that brings it out, or raises it, to think
    look  : Record<string, unknown>;   // The look at it while thinking
    doing : string;                    // The caption while thinking with it
};

// Plans in charge of the thinking look (the Map Task also leaves out the listening sway and head cock)
const PREVIEW_DESK_AUTO = {idle_glances: true, thinking_look: false, speech_gaze: false, listening_motions: true };
const PREVIEW_MAP_AUTO  = {idle_glances: true, thinking_look: false, speech_gaze: false, listening_motions: false};

// Each prop (the screens' own action and looks depend on which ones open: `screenSteps`)
const PREVIEW_PROPS: Record<PropName, PropPart> = {
    hologram : {label: "Hologram screens", held: false, setup: {auto: PREVIEW_DESK_AUTO},                                out: {hold: "hologram"},            look: {on: "hologram_right"},                                        doing: "the screens open, and it looks them over"    },
    laptop   : {label: "Laptop",           held: false, setup: {auto: PREVIEW_DESK_AUTO},                                out: {hold: "laptop", raise: 1},    look: {on: "laptop"},                                                doing: "the laptop comes out, and it reads and types"},
    map      : {label: "Map",              held: true,  setup: {auto: PREVIEW_MAP_AUTO},                                 out: {hold: "map",    raise: 1},    look: {on: "map",  scan: {around: [0.5, 0.5],        radius: 0.45}}, doing: "the map comes up, and it searches it"        },
    card     : {label: "Card",             held: true,  setup: {auto: PREVIEW_DESK_AUTO, rest: "Slightly Smiling Face"}, out: {hold: "card",   raise: 0.6},  look: {on: "card", scan: {around: DEMO_CARD_READ_AT, radius: 0.35}}, doing: "the card comes up, and it reads it over"     },
};

// Each prop's name, in the order the page offers them
export const PREVIEW_PROP_OPTIONS: [PropName, string][] = [["hologram", PREVIEW_PROPS.hologram.label], ["laptop", PREVIEW_PROPS.laptop.label], ["map", PREVIEW_PROPS.map.label], ["card", PREVIEW_PROPS.card.label]];

// What each prop does once the reply starts (the choice's label), and when it can do it, as the page words them
export const PREVIEW_AWAY_LABELS: Record<PropName, string> = {
    hologram : "Once it starts its reply, the screens close",
    laptop   : "Once it starts its reply, the laptop goes away",
    map      : "Once it starts its reply, the map comes down",
    card     : "Once it starts its reply, the card comes down",
};
export const PREVIEW_AWAY_OPTIONS: Record<PropName, [PropAway, string][]> = {
    hologram : [["start", "At once"], ["soon", "A moment in"], ["end", "At the end"]],
    laptop   : [["start", "At once"], ["soon", "A moment in"], ["end", "At the end"], ["shut", "At the end, lid shut first"]],
    map      : [["start", "At once"], ["soon", "A moment in"], ["end", "At the end"]],
    card     : [["start", "At once"], ["soon", "A moment in"], ["end", "At the end"]],
};


// --------------------------------------------------------------------------------
// Frames
// --------------------------------------------------------------------------------
// The setup every plan here is sent with: the prop's chat's own, and the state lights
function setupFrame(prop: PropName): ExampleFrame {
    return {atMs: 0, type: "avatar_setup", data: {...PREVIEW_PROPS[prop].setup, lights: PREVIEW_STATE_LIGHTS}};
}

// A plan frame (every plan asks to hear when it ends, as the demo's examples do)
export function plan(atMs: number, id: string, steps: Record<string, unknown>[]): ExampleFrame {
    return {atMs, type: "avatar_plan", data: {id, feedback: "end", steps}};
}


// ================================================================================
// A Turn With a Prop
// ================================================================================
// One whole turn with a prop, built from the page's options (`long`: a long think)
export function propTurn(prop: PropName, options: TurnOptions, long: boolean): PreviewTurn {
    const part    = PREVIEW_PROPS[prop];
    const firstMs = options.thinkFirst ? DEMO_THINK_FIRST_MS : 0;
    const propAt  = PREVIEW_THINK_AT_MS + firstMs;
    const textAt  = propAt + (long ? PREVIEW_LONG_THINK_MS : PREVIEW_THINK_MS);

    // 1) Idle with the prop where a turn starts (in hand and down, or away), then listening
    const frames: ExampleFrame[] = [
        setupFrame(prop),
        plan(0,                    "turn-start",  [{state: "idle", gaze: "release", prop: part.held ? {hold: prop, raise: 0} : {hold: null}}]),
        plan(PREVIEW_LISTEN_AT_MS, "turn-listen", [{state: "listening"}]),
    ];

    // 2) Thinking: a moment of thought first when asked for, then the prop (a long think glances up partway, but with
    //    the screens, whose own steps fill the time)
    const first = options.thinkFirst ? [DEMO_THINK_PONDERING] : [];
    const think = (prop === "hologram") ? screenSteps(options.screens, long) : [{state: "thinking", prop: part.out, ms: PREVIEW_TURN_AFTER_MS}, {gaze: part.look}];
    frames.push(plan(PREVIEW_THINK_AT_MS, "turn-think", [...first, ...think]));
    if (long && (prop !== "hologram")) frames.push(plan(propAt + PREVIEW_GLANCE_AFTER_MS, "turn-glance", [{gaze: {on: "user", hold_ms: PREVIEW_GLANCE_MS}}, {gaze: part.look}]));

    // 3) The reply's plan arrives with its text: eyes on the user as its audio starts, and the prop away or down
    frames.push(plan(textAt, "turn-reply", replySteps(part.held, options.away)));

    // What each stretch of it is
    const pondering: CaptionStep[] = options.thinkFirst ? [{atMs: PREVIEW_THINK_AT_MS, state: "thinking", doing: "a moment of thought"}] : [];
    const captions: CaptionStep[]  = [
        {atMs: 0,                    state: "idle",      doing: ""                                           },
        {atMs: PREVIEW_LISTEN_AT_MS, state: "listening", doing: "the user is talking"                        },
        ...pondering,
        {atMs: propAt,               state: "thinking",  doing: part.doing                                   },
        {atMs: textAt,               state: "thinking",  doing: "the reply's text arrived, its voice is next"},
    ];
    const name = `${long ? "A turn with a long think" : "A turn"}: ${part.label}`;
    return {example: {name, blurb: "", frames, reply: {textAtMs: textAt}}, captions};
}

// The screens while thinking: they open as the avatar turns to the first one. With both, it goes from one to the
// other in turn; with one, it looks back at the user between stays. A long think has more stays
function screenSteps(screens: PropScreens, long: boolean): Record<string, unknown>[] {
    const stays = long ? DEMO_HOLOGRAM_STAYS_MS : DEMO_HOLOGRAM_STAYS_MS.slice(0, 2);
    const open  = {state: "thinking", prop: {hold: "hologram", screens}};
    if (screens === "both") {
        return stays.map((ms: number, i: number): Record<string, unknown> => ({...((i === 0) ? open : {}), gaze: {on: (i % 2 === 0) ? "hologram_right" : "hologram_left"}, ms}));
    }
    return stays.flatMap((ms: number, i: number): Record<string, unknown>[] => (i === 0)
        ? [{...open, gaze: {on: `hologram_${screens}`}, ms}]
        : [{gaze: {on: "user", hold_ms: PREVIEW_SCREEN_GLANCE_MS}}, {gaze: {on: `hologram_${screens}`}, ms}]);
}

// The reply's plan: eyes on the user and idle as its audio starts, and the prop put away (a held one lowered) when asked
function replySteps(held: boolean, away: PropAway): Record<string, unknown>[] {
    const gone  = {prop: held ? {raise: 0} : {hold: null}};
    const start = {start_on: "reply_audio", state: "idle", gaze: {on: "user", hold_ms: PREVIEW_LOOK_BACK_MS}};
    if (away === "start") return [{...start, ...gone}];
    if (away === "soon")  return [start, {start_on: "reply_audio", wait_ms: PREVIEW_AWAY_AFTER_MS, ...gone}];
    if (away === "shut")  return [{...start, prop: {raise: 0}}, {start_on: "reply_end", ...gone}];
    return [start, {start_on: "reply_end", ...gone}];
}


// --------------------------------------------------------------------------------
// By Hand
// --------------------------------------------------------------------------------
// One move by hand: its button, what it does, and its one step
type HandMove = {name: string; blurb: string; step: Record<string, unknown>};

// A look back at the user, the last move of every prop
const PREVIEW_LOOK_AT_USER: HandMove = {name: "Look at you", blurb: "Turns back to the user.", step: {gaze: {on: "user", hold_ms: PREVIEW_LOOK_BACK_MS}}};

// Each prop's moves, a row of buttons at a time: what the prop does (the laptop's lid on its own row),
// then where the avatar looks
const PREVIEW_HAND_MOVES: Record<PropName, HandMove[][]> = {
    hologram : [[
        {name: "Open",       blurb: "Both screens open, the right one first.",                    step: {prop: {hold: "hologram", screens: "both" }}},
        {name: "Right only", blurb: "Only the right screen (the left one closes if it is open).", step: {prop: {hold: "hologram", screens: "right"}}},
        {name: "Left only",  blurb: "Only the left screen (the right one closes if it is open).", step: {prop: {hold: "hologram", screens: "left" }}},
        {name: "Close",      blurb: "The screens close.",                                         step: {prop: {hold: null}}},
    ], [
        {name: "Look right", blurb: "Turns to the right screen; its content moves while looked at.", step: {gaze: {on: "hologram_right"}}},
        {name: "Look left",  blurb: "Turns to the left screen; its content moves while looked at.",  step: {gaze: {on: "hologram_left"}}},
        PREVIEW_LOOK_AT_USER,
    ]],
    laptop : [[
        {name: "Bring out", blurb: "The laptop slides up and opens.",         step: {prop: PREVIEW_PROPS.laptop.out}},
        {name: "Put away",  blurb: "Its lid shuts, and then it slides away.", step: {prop: {hold: null}}},
    ], [
        {name: "Open",      blurb: "Opens its lid (the laptop's raise). It stays where it is.",            step: {prop: {raise: 1}}},
        {name: "Half shut", blurb: "Its lid halfway: where it rests between turns in a Negotiation chat.", step: {prop: {raise: PREVIEW_LAPTOP_HALF_SHUT}}},
        {name: "Shut",      blurb: "Shuts its lid (the laptop's lower). It stays where it is.",            step: {prop: {raise: 0}}},
    ], [
        {name: "Look at the laptop", blurb: "Turns to the laptop; with the lid open it types, in bursts.", step: {gaze: PREVIEW_PROPS.laptop.look}},
        PREVIEW_LOOK_AT_USER,
    ]],
    map : [[
        {name: "Hold",     blurb: "Picks up the map, held low.",                 step: {prop: {hold: "map"}}},
        {name: "Put away", blurb: "Puts the map away.",                          step: {prop: {hold: null}}},
        {name: "Raise",    blurb: "Raises the map until its eyes peek over it.", step: {prop: {raise: 1}}},
        {name: "Lower",    blurb: "Lowers the map to its chin.",                 step: {prop: {raise: 0}}},
    ], [
        {name: "Look at the map", blurb: "Searches around the map.", step: {gaze: PREVIEW_PROPS.map.look}},
        PREVIEW_LOOK_AT_USER,
    ]],
    card : [[
        {name: "Hold",     blurb: "Picks up the card, held low.",                                   step: {prop: {hold: "card"}}},
        {name: "Put away", blurb: "Puts the card away.",                                            step: {prop: {hold: null}}},
        {name: "Raise",    blurb: "Raises the card all the way, as when it reads its constraints.", step: {prop: {raise: 1}}},
        {name: "Lower",    blurb: "Lowers the card to its chin.",                                   step: {prop: {raise: 0}}},
    ], [
        {name: "Look at the card", blurb: "Reads the card over.", step: {gaze: PREVIEW_PROPS.card.look}},
        PREVIEW_LOOK_AT_USER,
    ]],
};

// A prop's moves by hand, a row at a time, each a one-step plan sent with the setup
export function propMoves(prop: PropName): PlanExample[][] {
    return PREVIEW_HAND_MOVES[prop].map((row: HandMove[], r: number): PlanExample[] => row.map(({name, blurb, step}: HandMove, i: number): PlanExample => (
        {name, blurb, reply: null, frames: [setupFrame(prop), plan(0, `${prop}-move-${r}-${i}`, [step])]}
    )));
}

// Show one conversation state by hand (the page itself shows "speaking", so its plan only sets idle underneath)
export function propState(prop: PropName, state: ConversationState): PlanExample {
    return {name: `State: ${state}`, blurb: "", reply: null, frames: [setupFrame(prop), plan(0, `state-${state}`, [{state: (state === "speaking") ? "idle" : state}])]};
}

// Put away whatever prop is out, idle and with the eyes free (before another prop is picked)
export const PREVIEW_PUT_AWAY: PlanExample = {name: "Put the prop away", blurb: "", reply: null, frames: [plan(0, "prop-away", [{state: "idle", gaze: "release", prop: {hold: null}}])]};


// --------------------------------------------------------------------------------
// Example Plans
// --------------------------------------------------------------------------------
// An example plan as this page sends it: the same frames, with the state lights added to its setup
function withStateLights(example: PlanExample): PlanExample {
    return {...example, frames: example.frames.map((frame: ExampleFrame): ExampleFrame => (frame.type === "avatar_setup") ? {...frame, data: {...frame.data, lights: PREVIEW_STATE_LIGHTS}} : frame)};
}

// The example plans that use each prop
export const PREVIEW_PROP_EXAMPLES: Record<PropName, PlanExample[]> = {
    hologram : DEMO_HOLOGRAM_EXAMPLES.map(withStateLights),
    laptop   : DEMO_LAPTOP_EXAMPLES.map(withStateLights),
    map      : DEMO_MAP_EXAMPLES.map(withStateLights),
    card     : DEMO_CARD_EXAMPLES.map(withStateLights),
};

// Each prop's name on the page
export const PREVIEW_PROP_LABELS: Record<PropName, string> = {hologram: PREVIEW_PROPS.hologram.label, laptop: PREVIEW_PROPS.laptop.label, map: PREVIEW_PROPS.map.label, card: PREVIEW_PROPS.card.label};
