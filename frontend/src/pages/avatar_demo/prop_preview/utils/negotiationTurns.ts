/* The Negotiation chat's turns with the hologram screens, at a chat's pace.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/utils/negotiationTurns`

The turns the Negotiation chat type is planned to send with the Robot's
hologram screens, written as the frames its harness will send
(`backend/chat_app/websocket/harnesses/negotiation/`), so they can be seen and
tuned here first. No chat sends them yet. The avatar plays a member of staff,
and the screens are its system: the right one is what it can offer, and the
left one is the customer's booking.

They run at the pace of saved planning chats, not with the long thinks the
page's own turns use (`propTurns`): the reply check answers 0.6 s after the
user's utterance is final, the reply's text is ready 0.3 s after that, and its
voice is heard 1.7 s later (medians of the replies saved in test chats). The
avatar's thinking look only goes out once the check has answered, and the
reply's own plan arrives with its text and drops whatever that look still had
waiting. So the prop has about two seconds before the voice. Every turn spends
them the same way, at the right screen, and the start of the reply shows what
kind of reply it is: the avatar looks up at once, reads a limit out first, or
enters a choice just agreed on the left screen. One turn enters the choice
sooner instead, as the reply's text arrives, to compare.

Each turn comes with its captions (`useTurnCaption`), like the turns the page
builds. The last two are what a chat without the prop's cues could show, for
comparison: the screens held open and still, and no screens at all.

*/
import type { ExampleFrame               } from "@/pages/avatar_demo/utils/planExamples";
import      { DEMO_HOLOGRAM_STAYS_MS     } from "@/pages/avatar_demo/utils/robotPropExamples";
import type { PreviewTurn                } from "./propTurns";
import      { PREVIEW_STATE_LIGHTS, plan } from "./propTurns";
import type { CaptionStep                } from "./useTurnCaption";

// A turn's times, from the click: the user starts talking, and their utterance is final
const NEGOTIATION_LISTEN_AT_MS = 400;
const NEGOTIATION_FINAL_AT_MS  = 2_400;

// The waits that follow, as saved planning chats had them (medians): the final to the reply check's answer, that to
// the reply's text, and the text to its speech being ready (it is heard about 0.2 s later, 1.7 s after the text)
const NEGOTIATION_CHECK_MS = 600;
const NEGOTIATION_TEXT_MS  = 300;
const NEGOTIATION_SYNTH_MS = 1_500;

// When the check answers and when the reply's text is ready, in a turn that goes straight through
const NEGOTIATION_CHECK_AT_MS = NEGOTIATION_FINAL_AT_MS + NEGOTIATION_CHECK_MS;
const NEGOTIATION_TEXT_AT_MS  = NEGOTIATION_CHECK_AT_MS + NEGOTIATION_TEXT_MS;

// The turns that don't: a slow reply's text (long enough for the second screen and a turn back), the user going on
// while the avatar thinks, a held reply's wait (`PLANNING_HOLD_SEC` in the backend's `planning/config.py`), and how
// long after the user's last new word the avatar is idle again (`TURN_LISTENING_TAIL_SEC` in `harnesses/cues.py`)
const NEGOTIATION_SLOW_TEXT_AT_MS = NEGOTIATION_CHECK_AT_MS + 6_000;
const NEGOTIATION_GOES_ON_AT_MS   = NEGOTIATION_CHECK_AT_MS + 1_300;
const NEGOTIATION_HOLD_MS         = 2_000;
const NEGOTIATION_TAIL_MS         = 2_000;

// The intro's own reading call, from the final to its line's text
const NEGOTIATION_INTRO_TEXT_MS = 700;

// A reply: how long the look back at the user holds, how far in the screens close, and how long the avatar keeps
// reading a limit off its screen before it looks up
const NEGOTIATION_LOOK_BACK_MS = 1_500;
const NEGOTIATION_CLOSE_MS     = 1_600;
const NEGOTIATION_READ_OUT_MS  = 900;

// Entering a choice just agreed, as the reply starts: when the small nod comes, when the avatar looks up, and when
// the screens close (later than in the other replies, so the booking is still open as it looks up)
const NEGOTIATION_ENTER_NOD      = {name: "Nod", strength: 0.3};
const NEGOTIATION_ENTER_NOD_MS   = 500;
const NEGOTIATION_ENTER_BACK_MS  = 1_300;
const NEGOTIATION_ENTER_CLOSE_MS = 2_000;

// Entering it sooner, as the reply's text arrives: how long the turn to the booking gets before the nod
const NEGOTIATION_ENTER_TURN_MS = 500;

// The intro's "how it works" line: when both screens open, how long it looks at one, when it is back on the user,
// and how long before the line ends the screens close
const NEGOTIATION_SHOW_AT_MS     = 700;
const NEGOTIATION_SHOW_LOOK_MS   = 900;
const NEGOTIATION_SHOW_BACK_MS   = 1_900;
const NEGOTIATION_SHOW_CLOSE_MS  = 300;

// Two of the shared reactions a reply can pick (the backend's `harnesses/reactions.py`), and the sign given while a
// reply is held: a nod with two soft pulses of the listening light (`STATE_LIGHT_FLASHES` in `state_lights/config.py`)
const NEGOTIATION_SMILE = {face: {name: "Smiling Face with Smiling Eyes", strength: 0.7, hold_ms: 2_500}};
const NEGOTIATION_SORRY = {face: {name: "Pensive Face", strength: 0.5, hold_ms: 2_000}, move: {name: "Head Tilt", strength: 0.4}};
const NEGOTIATION_GO_ON = {move: {name: "Nod", strength: 0.3}, light: {color: "green", in_ms: 200, hold_ms: 1_400, out_ms: 450, pulse: {ms: 700, low: 0.4, count: 2}}};

// The chat's setup with cues (the backend's `PLANNING_SETUP_CUES`, with the state lights), and without them
// (`PLANNING_SETUP_NO_CUES`: every automatic behavior off, and no lights)
const NEGOTIATION_SETUP_CUES    : ExampleFrame = {atMs: 0, type: "avatar_setup", data: {rest: "Slightly Smiling Face", auto: {idle_glances: true,  thinking_look: false, speech_gaze: false, listening_motions: true }, lights: PREVIEW_STATE_LIGHTS}};
const NEGOTIATION_SETUP_NO_CUES : ExampleFrame = {atMs: 0, type: "avatar_setup", data: {rest: "Slightly Smiling Face", auto: {idle_glances: false, thinking_look: false, speech_gaze: false, listening_motions: false, state_eyes: false}}};


// --------------------------------------------------------------------------------
// Plan Steps
// --------------------------------------------------------------------------------
// The screens while a reply is worked out: the right one opens as the avatar turns to it. When the wait goes on, the
// left one opens too, and it goes from one to the other (the reply's plan drops the turns still waiting)
const NEGOTIATION_THINK_STEPS: Record<string, unknown>[] = DEMO_HOLOGRAM_STAYS_MS.map((ms: number, i: number): Record<string, unknown> => ({
    ...((i === 0) ? {state: "thinking", prop: {hold: "hologram", screens: "right"}} : {}),
    ...((i === 1) ? {prop: {hold: "hologram", screens: "both"}}                     : {}),
    gaze : {on: (i % 2 === 0) ? "hologram_right" : "hologram_left"},
    ms,
}));

// The screens close a moment into the reply
const NEGOTIATION_CLOSE_STEP = {start_on: "reply_audio", wait_ms: NEGOTIATION_CLOSE_MS, prop: {hold: null}};

// As the reply's audio starts: idle once it stops talking, and the eyes back on the user with the reply's reaction
function lookBackStep(reaction: Record<string, unknown>): Record<string, unknown> {
    return {start_on: "reply_audio", state: "idle", gaze: {on: "user", hold_ms: NEGOTIATION_LOOK_BACK_MS}, ...reaction, ms: 0};
}

// A reply's plan when it has something to offer, or only answers: the avatar stays on its screen until its voice
const NEGOTIATION_OFFER_STEPS = [lookBackStep({}), NEGOTIATION_CLOSE_STEP];

// ...when the exchange settled an item: as its voice starts the booking opens, and the avatar turns to it and nods,
// then looks up with a smile
const NEGOTIATION_ENTER_STEPS = [
    {start_on: "reply_audio", state: "idle", prop: {hold: "hologram", screens: "both"}, gaze: {on: "hologram_left"}, ms: 0},
    {start_on: "reply_audio", wait_ms: NEGOTIATION_ENTER_NOD_MS,   move: NEGOTIATION_ENTER_NOD, ms: 0},
    {start_on: "reply_audio", wait_ms: NEGOTIATION_ENTER_BACK_MS,  gaze: {on: "user", hold_ms: NEGOTIATION_LOOK_BACK_MS}, ...NEGOTIATION_SMILE, ms: 0},
    {start_on: "reply_audio", wait_ms: NEGOTIATION_ENTER_CLOSE_MS, prop: {hold: null}},
];

// ...or the same sooner, as the reply's text arrives (when the participant's own card fills in), before its voice
const NEGOTIATION_ENTER_SOONER_STEPS = [
    {prop: {hold: "hologram", screens: "both"}, gaze: {on: "hologram_left"}, ms: NEGOTIATION_ENTER_TURN_MS},
    {move: NEGOTIATION_ENTER_NOD, ms: 0},
    lookBackStep(NEGOTIATION_SMILE),
    NEGOTIATION_CLOSE_STEP,
];

// ...when it brings up one of its limits: it reads the limit off its screen as it starts to speak, then looks up
const NEGOTIATION_LIMIT_STEPS = [
    {start_on: "reply_audio", state: "idle", ms: 0},
    {start_on: "reply_audio", wait_ms: NEGOTIATION_READ_OUT_MS, gaze: {on: "user", hold_ms: NEGOTIATION_LOOK_BACK_MS}, ...NEGOTIATION_SORRY, ms: 0},
    NEGOTIATION_CLOSE_STEP,
];

// ...for the intro's "how it works" line: both screens open as it says it has things of its own, and close as it ends
const NEGOTIATION_SHOW_STEPS = [
    {start_on: "reply_audio", state: "idle", gaze: {on: "user"}, ms: 0},
    {start_on: "reply_audio", wait_ms: NEGOTIATION_SHOW_AT_MS,   prop: {hold: "hologram"}, gaze: {on: "hologram_right", hold_ms: NEGOTIATION_SHOW_LOOK_MS}, ms: 0},
    {start_on: "reply_audio", wait_ms: NEGOTIATION_SHOW_BACK_MS, gaze: {on: "user", hold_ms: NEGOTIATION_LOOK_BACK_MS}, ms: 0},
    {start_on: "reply_end",   wait_ms: -NEGOTIATION_SHOW_CLOSE_MS, prop: {hold: null}},
];


// --------------------------------------------------------------------------------
// Frames and Captions
// --------------------------------------------------------------------------------
// How every turn opens: the setup, the avatar idle (with the screens away, or held open), the user talking, and
// their utterance final. The state is "thinking" from then, with the eyes still on the user while the reply is checked
function openingFrames(setup: ExampleFrame, screens: "both" | null): ExampleFrame[] {
    return [
        setup,
        plan(0,                        "negotiation-start",     [{state: "idle", gaze: "release", prop: {hold: (screens === null) ? null : "hologram"}}]),
        plan(NEGOTIATION_LISTEN_AT_MS, "negotiation-listening", [{state: "listening"}]),
        plan(NEGOTIATION_FINAL_AT_MS,  "negotiation-thinking",  [{state: "thinking"}]),
    ];
}

// A turn with cues up to the avatar's thinking look, which goes out as the reply check answers
function thinkingFrames(): ExampleFrame[] {
    return [...openingFrames(NEGOTIATION_SETUP_CUES, null), plan(NEGOTIATION_CHECK_AT_MS, "negotiation-think", NEGOTIATION_THINK_STEPS)];
}

// The captions every turn opens with (`checked`: what the caption says while the reply is checked)
function openingCaptions(checked: string): CaptionStep[] {
    return [
        {atMs: 0,                        state: "idle",      doing: ""                   },
        {atMs: NEGOTIATION_LISTEN_AT_MS, state: "listening", doing: "the user is talking"},
        {atMs: NEGOTIATION_FINAL_AT_MS,  state: "thinking",  doing: checked              },
    ];
}

// ...and up to the screen opening, in a turn with cues
function thinkingCaptions(): CaptionStep[] {
    return [
        ...openingCaptions("eyes on the user while the reply is checked"),
        {atMs: NEGOTIATION_CHECK_AT_MS, state: "thinking", doing: "the right screen opens as it turns to it"},
    ];
}

// One turn: its frames, the reply it plays, and its captions
function turn(
    name     : string,           // Its button
    blurb    : string,           // What it shows
    frames   : ExampleFrame[],   // Every frame, each at its time
    textAtMs : number | null,    // When its reply's text arrives (null: no reply comes)
    captions : CaptionStep[],    // What the page says the avatar is doing, as it goes
): PreviewTurn {
    const reply = (textAtMs === null) ? null : {textAtMs, synthMs: NEGOTIATION_SYNTH_MS};
    return {example: {name, blurb, frames, reply}, captions};
}


// ================================================================================
// Negotiation Turns
// ================================================================================
// Every turn, in the order the page offers them
export const NEGOTIATION_TURNS: PreviewTurn[] = [
    turn(
        "Look Something Up",
        "The turn most replies get. Its eyes stay on the user for 0.6 s while the reply is checked, then the right screen opens as it turns to it. The reply's text is ready 0.3 s later. As its voice starts it turns back to the user, and the screen closes 1.6 s in.",
        [...thinkingFrames(), plan(NEGOTIATION_TEXT_AT_MS, "negotiation-reply", NEGOTIATION_OFFER_STEPS)],
        NEGOTIATION_TEXT_AT_MS,
        [...thinkingCaptions(), {atMs: NEGOTIATION_TEXT_AT_MS, state: "thinking", doing: "the reply's text is ready, its voice is next"}],
    ),
    turn(
        "Enter an Agreement",
        "The exchange settled an item. The wait is the same as any reply's. As its voice starts, the left screen opens and it turns there and nods, as if entering the choice, then looks up with a smile 1.3 s in. The screens close 2 s in.",
        [...thinkingFrames(), plan(NEGOTIATION_TEXT_AT_MS, "negotiation-reply", NEGOTIATION_ENTER_STEPS)],
        NEGOTIATION_TEXT_AT_MS,
        [...thinkingCaptions(), {atMs: NEGOTIATION_TEXT_AT_MS, state: "thinking", doing: "an item was agreed: it enters it as it speaks"}],
    ),
    turn(
        "Enter It Sooner",
        "The same reply, with the choice entered 1.7 s sooner: the left screen opens as the reply's text arrives, when the participant's own card fills in. The head has had only 0.3 s toward the right screen by then, so it starts one way and swings the other.",
        [...thinkingFrames(), plan(NEGOTIATION_TEXT_AT_MS, "negotiation-reply", NEGOTIATION_ENTER_SOONER_STEPS)],
        NEGOTIATION_TEXT_AT_MS,
        [...thinkingCaptions(), {atMs: NEGOTIATION_TEXT_AT_MS, state: "thinking", doing: "an item was agreed: it enters it on the left"}],
    ),
    turn(
        "Read Out a Limit",
        "The reply brings up one of the avatar's limits. It keeps reading the right screen for the first 0.9 s of the reply, then looks up with a sorry look. The screen closes 1.6 s in, as before.",
        [...thinkingFrames(), plan(NEGOTIATION_TEXT_AT_MS, "negotiation-reply", NEGOTIATION_LIMIT_STEPS)],
        NEGOTIATION_TEXT_AT_MS,
        [...thinkingCaptions(), {atMs: NEGOTIATION_TEXT_AT_MS, state: "thinking", doing: "the reply brings up a limit: it reads it out"}],
    ),
    turn(
        "A Slow Reply",
        "The reply's text takes 6 s. After 2.7 s on the right screen the left one opens too and it turns to it, then back to the right one. The reply's plan drops the turns still waiting.",
        [...thinkingFrames(), plan(NEGOTIATION_SLOW_TEXT_AT_MS, "negotiation-reply", NEGOTIATION_OFFER_STEPS)],
        NEGOTIATION_SLOW_TEXT_AT_MS,
        [
            ...thinkingCaptions(),
            {atMs: NEGOTIATION_CHECK_AT_MS + DEMO_HOLOGRAM_STAYS_MS[0], state: "thinking", doing: "still waiting: the left screen opens too"   },
            {atMs: NEGOTIATION_SLOW_TEXT_AT_MS,                         state: "thinking", doing: "the reply's text is ready, its voice is next"},
        ],
    ),
    turn(
        "The User Goes On",
        "The user starts talking again while the avatar is at its screen, which cancels the reply: the screen closes at once and its eyes are back on them. No reply comes.",
        [
            ...thinkingFrames(),
            plan(NEGOTIATION_GOES_ON_AT_MS,                       "negotiation-listening-again", [{state: "listening"}]),
            plan(NEGOTIATION_GOES_ON_AT_MS,                       "negotiation-back",            [{prop: {raise: 0}, gaze: "release"}]),
            plan(NEGOTIATION_GOES_ON_AT_MS + NEGOTIATION_TAIL_MS, "negotiation-idle",            [{state: "idle"}]),
        ],
        null,
        [
            ...thinkingCaptions(),
            {atMs: NEGOTIATION_GOES_ON_AT_MS,                       state: "listening", doing: "the user goes on: the screen closes at once"},
            {atMs: NEGOTIATION_GOES_ON_AT_MS + NEGOTIATION_TAIL_MS, state: "idle",      doing: ""                                         },
        ],
    ),
    turn(
        "A Held Reply",
        "The reply check finds the user mid-thought, so the reply is held: back to listening with a nod and two soft pulses, and no screen opens. The user stays quiet, so after 2 s the reply goes out, and the screen opens for the wait that is left.",
        [
            ...openingFrames(NEGOTIATION_SETUP_CUES, null),
            plan(NEGOTIATION_CHECK_AT_MS,                       "negotiation-hold",  [{state: "listening"}]),
            plan(NEGOTIATION_CHECK_AT_MS,                       "negotiation-sign",  [NEGOTIATION_GO_ON]),
            plan(NEGOTIATION_CHECK_AT_MS + NEGOTIATION_HOLD_MS, "negotiation-think", NEGOTIATION_THINK_STEPS),
            plan(NEGOTIATION_CHECK_AT_MS + NEGOTIATION_HOLD_MS, "negotiation-reply", NEGOTIATION_OFFER_STEPS),
        ],
        NEGOTIATION_CHECK_AT_MS + NEGOTIATION_HOLD_MS,
        [
            ...openingCaptions("eyes on the user while the reply is checked"),
            {atMs: NEGOTIATION_CHECK_AT_MS,                       state: "listening", doing: "the reply is held: a nod, and no screen"},
            {atMs: NEGOTIATION_CHECK_AT_MS + NEGOTIATION_HOLD_MS, state: "thinking",  doing: "they stayed quiet: now the screen opens"},
        ],
    ),
    turn(
        "Explain the Task",
        "The intro's \"how it works\" line: both screens open 0.7 s in, as it says it has things of its own that the user can't see, with one look at them, and they close as the line ends. (A real line is longer, and would time this to the sentence that says it.)",
        [...openingFrames(NEGOTIATION_SETUP_CUES, null), plan(NEGOTIATION_FINAL_AT_MS + NEGOTIATION_INTRO_TEXT_MS, "negotiation-reply", NEGOTIATION_SHOW_STEPS)],
        NEGOTIATION_FINAL_AT_MS + NEGOTIATION_INTRO_TEXT_MS,
        openingCaptions("the intro reads their answer"),
    ),
    turn(
        "Held, Not Used",
        "What a chat without the prop's cues could show: both screens stay open and still for the whole turn, and the avatar never looks at them. Only its conversation state changes, with no lights and no looks.",
        [...openingFrames(NEGOTIATION_SETUP_NO_CUES, "both"), plan(NEGOTIATION_TEXT_AT_MS, "negotiation-reply", [{start_on: "reply_audio", state: "idle"}])],
        NEGOTIATION_TEXT_AT_MS,
        openingCaptions("the screens stay open and still"),
    ),
    turn(
        "No Screens at All",
        "The same turn with nothing beside the avatar: what a chat without cues shows today.",
        [...openingFrames(NEGOTIATION_SETUP_NO_CUES, null), plan(NEGOTIATION_TEXT_AT_MS, "negotiation-reply", [{start_on: "reply_audio", state: "idle"}])],
        NEGOTIATION_TEXT_AT_MS,
        openingCaptions("nothing shows but the state"),
    ),
];
