/* Example plans for the Robot's own props: its laptop and its hologram screens.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/utils/robotPropExamples`

No chat brings these two props out yet, so the examples are the turns they were
designed around, written as the plans a chat would send
(`backend/chat_app/websocket/consumers/HARNESS_PROTOCOL.md`): the prop comes
out as the avatar starts thinking, the avatar turns to it and reads, and it
goes away a moment into the reply. They are sent like every other example
(`usePlanExamples`), each with the sample reply.

A plan only brings a prop out and looks at it. What the prop does under that
look is the avatar's own: the laptop is typed on in bursts, and a screen's
content moves (`pages/common/avatar/robot/props/robotProps`).

Each prop also has its moves by hand: out, away, raised, and lowered (which
opens and shuts the laptop's lid, and grows and shrinks the screens), and a
look at it or back at the user.

*/
import type { ExampleFrame, PlanExample } from "./planExamples";

// A chat's setup with plans in charge of the thinking look, sent first by every example here
const DEMO_DESK_SETUP: ExampleFrame = {atMs: 0, type: "avatar_setup", data: {auto: {idle_glances: true, thinking_look: false, speech_gaze: false, listening_motions: true}}};

// When each simulated reply's text arrives (the avatar works at its prop until then), and how far into the reply's
// audio the prop goes away
const DEMO_DESK_REPLY_AT_MS   = 5_000;
const DEMO_DESK_AWAY_AFTER_MS = 1_600;

// How long a look back at the user holds
const DEMO_DESK_LOOK_BACK_MS = 1_500;

// A plan frame (every example asks to hear when each plan ends, for the demo's log)
function plan(atMs: number, id: string, steps: Record<string, unknown>[]): ExampleFrame {
    return {atMs, type: "avatar_plan", data: {id, feedback: "end", steps}};
}

// A reply's plan: eyes on the user and idle as its audio starts, then whatever the prop does
function reply(id: string, laterSteps: Record<string, unknown>[]): ExampleFrame {
    return plan(DEMO_DESK_REPLY_AT_MS, id, [{start_on: "reply_audio", state: "idle", gaze: {on: "user", hold_ms: DEMO_DESK_LOOK_BACK_MS}}, ...laterSteps]);
}

// One move by hand, as a one-step plan
function move(name: string, blurb: string, id: string, step: Record<string, unknown>): PlanExample {
    return {name, blurb, reply: null, frames: [plan(0, id, [step])]};
}


// --------------------------------------------------------------------------------
// Laptop
// --------------------------------------------------------------------------------
// Bring the laptop out as it starts thinking, then turn to it and read (the typing follows by itself)
const DEMO_LAPTOP_THINK: ExampleFrame = plan(0, "laptop-think", [
    {state: "thinking", prop: {hold: "laptop", raise: 1}, ms: 250},
    {gaze: {on: "laptop", read: {}}},
]);

// Every laptop example (each brings the laptop out itself)
export const DEMO_LAPTOP_EXAMPLES: PlanExample[] = [
    {
        name   : "A Turn With the Laptop",
        blurb  : "Thinking: the laptop slides up and opens, and it turns to it and types, with pauses to read. As the reply starts it looks back at the user, and 1.6 s in the lid shuts and the laptop slides away.",
        reply  : {textAtMs: DEMO_DESK_REPLY_AT_MS},
        frames : [DEMO_DESK_SETUP, DEMO_LAPTOP_THINK, reply("laptop-reply", [
            {start_on: "reply_audio", wait_ms: DEMO_DESK_AWAY_AFTER_MS, prop: {hold: null}},
        ])],
    },
    {
        name   : "Shut It to Talk",
        blurb  : "The same turn, but the laptop stays: its lid shuts as the reply starts, and it slides away once the reply ends.",
        reply  : {textAtMs: DEMO_DESK_REPLY_AT_MS},
        frames : [DEMO_DESK_SETUP, DEMO_LAPTOP_THINK, plan(DEMO_DESK_REPLY_AT_MS, "laptop-shut-reply", [
            {start_on: "reply_audio", state: "idle", prop: {raise: 0}, gaze: {on: "user", hold_ms: DEMO_DESK_LOOK_BACK_MS}},
            {start_on: "reply_end", prop: {hold: null}},
        ])],
    },
    {
        name   : "Glance Up While Working",
        blurb  : "A longer think: 2.5 s in it glances up at the user (the typing stops), then goes back to the laptop.",
        reply  : {textAtMs: 7_000},
        frames : [DEMO_DESK_SETUP, DEMO_LAPTOP_THINK, plan(2_500, "laptop-glance", [
            {gaze: {on: "user", hold_ms: 900}},
            {gaze: {on: "laptop", read: {}}},
        ]), plan(7_000, "laptop-long-reply", [
            {start_on: "reply_audio", state: "idle", gaze: {on: "user", hold_ms: DEMO_DESK_LOOK_BACK_MS}},
            {start_on: "reply_audio", wait_ms: DEMO_DESK_AWAY_AFTER_MS, prop: {hold: null}},
        ])],
    },
];

// The laptop by hand: out (with the setup), away, its lid, and a look at it or back at the user
export const DEMO_LAPTOP_CONTROLS = {
    out    : {name: "Bring It Out", blurb: "Takes the setup, and the laptop slides up and opens.", reply: null, frames: [DEMO_DESK_SETUP, plan(0, "laptop-out", [{prop: {hold: "laptop", raise: 1}}])]},
    away   : move("Put It Away", "Its lid shuts, and then it slides away (the page clears the setup too).",          "laptop-away", {prop: {hold: null}}),
    raise  : move("Open It",     "Opens its lid (the laptop's raise). It stays where it is.",                        "laptop-open", {prop: {raise: 1}}),
    lower  : move("Shut It",     "Shuts its lid (the laptop's lower). It stays where it is.",                        "laptop-shut", {prop: {raise: 0}}),
    lookAt : move("Look at It",  "Turns to the laptop and reads its screen; with the lid open it types, in bursts.", "laptop-look", {gaze: {on: "laptop", read: {}}}),
    lookUp : move("Look at You", "Turns back to the user.",                                                          "laptop-up",   {gaze: {on: "user", hold_ms: DEMO_DESK_LOOK_BACK_MS}}),
} satisfies Record<string, PlanExample>;


// --------------------------------------------------------------------------------
// Hologram Screens
// --------------------------------------------------------------------------------
// Open the screens as it starts thinking, then read the right one, and then the left one
const DEMO_HOLOGRAM_THINK: ExampleFrame = plan(0, "hologram-think", [
    {state: "thinking", prop: {hold: "hologram", raise: 1}, ms: 600},
    {gaze: {on: "hologram_right", read: {}}, ms: 2_100},
    {gaze: {on: "hologram_left",  read: {}}},
]);

// Every screens example (each opens the screens itself)
export const DEMO_HOLOGRAM_EXAMPLES: PlanExample[] = [
    {
        name   : "A Turn With the Screens",
        blurb  : "Thinking: the screens open (the right one first), and it turns to the right one and reads, then to the left one. Each screen's content moves only while it is read. As the reply starts it looks back at the user, and 1.6 s in the screens close.",
        reply  : {textAtMs: DEMO_DESK_REPLY_AT_MS},
        frames : [DEMO_DESK_SETUP, DEMO_HOLOGRAM_THINK, reply("hologram-reply", [
            {start_on: "reply_audio", wait_ms: DEMO_DESK_AWAY_AFTER_MS, prop: {hold: null}},
        ])],
    },
    {
        name   : "Shrink Them to Talk",
        blurb  : "The same turn, but the screens stay: they shrink to chips as the reply starts, and close once the reply ends.",
        reply  : {textAtMs: DEMO_DESK_REPLY_AT_MS},
        frames : [DEMO_DESK_SETUP, DEMO_HOLOGRAM_THINK, plan(DEMO_DESK_REPLY_AT_MS, "hologram-shrink-reply", [
            {start_on: "reply_audio", state: "idle", prop: {raise: 0}, gaze: {on: "user", hold_ms: DEMO_DESK_LOOK_BACK_MS}},
            {start_on: "reply_end", prop: {hold: null}},
        ])],
    },
    {
        name   : "Back and Forth",
        blurb  : "A longer think: it reads the right screen, the left one, the right one again, and glances at the user before the reply.",
        reply  : {textAtMs: 8_000},
        frames : [DEMO_DESK_SETUP, plan(0, "hologram-long-think", [
            {state: "thinking", prop: {hold: "hologram", raise: 1}, ms: 600},
            {gaze: {on: "hologram_right", read: {}}, ms: 2_100},
            {gaze: {on: "hologram_left",  read: {}}, ms: 2_200},
            {gaze: {on: "hologram_right", read: {}}, ms: 1_600},
            {gaze: {on: "user", hold_ms: 700}},
            {gaze: {on: "hologram_left",  read: {}}},
        ]), plan(8_000, "hologram-long-reply", [
            {start_on: "reply_audio", state: "idle", gaze: {on: "user", hold_ms: DEMO_DESK_LOOK_BACK_MS}},
            {start_on: "reply_audio", wait_ms: DEMO_DESK_AWAY_AFTER_MS, prop: {hold: null}},
        ])],
    },
];

// The screens by hand: open (with the setup), closed, full size or shrunk, and a look at each or back at the user
export const DEMO_HOLOGRAM_CONTROLS = {
    out       : {name: "Open Them", blurb: "Takes the setup, and the screens open at full size, the right one first.", reply: null, frames: [DEMO_DESK_SETUP, plan(0, "hologram-out", [{prop: {hold: "hologram", raise: 1}}])]},
    away      : move("Close Them",     "The screens close (the page clears the setup too).",                                  "hologram-away",  {prop: {hold: null}}),
    raise     : move("Full Size",      "Back to full size (the screens' raise).",                                             "hologram-full",  {prop: {raise: 1}}),
    lower     : move("Shrink Them",    "Shrinks them to chips, set aside (the screens' lower).",                              "hologram-chips", {prop: {raise: 0}}),
    lookRight : move("Read the Right", "Turns to the right screen and reads it; its content moves upward while it is read.",  "hologram-right", {gaze: {on: "hologram_right", read: {}}}),
    lookLeft  : move("Read the Left",  "Turns to the left screen and reads it; its content moves sideways while it is read.", "hologram-left",  {gaze: {on: "hologram_left",  read: {}}}),
    lookUp    : move("Look at You",    "Turns back to the user.",                                                             "hologram-up",    {gaze: {on: "user", hold_ms: DEMO_DESK_LOOK_BACK_MS}}),
} satisfies Record<string, PlanExample>;
