/* The Negotiation chat's turns with the laptop or the screens, at a chat's pace.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/utils/negotiationTurns`

The turns the Negotiation chat type sends with each of the Robot's own props,
written as the frames its harness sends
(`backend/chat_app/websocket/harnesses/negotiation/behaviors.py`), so they can
be seen and tuned here. A timing changed here changes nothing in a chat until
that file has it too. The avatar plays a member of staff, and the prop is its
system. A chat uses the laptop (the backend's `NEGOTIATION_PROP`), which stays
beside the avatar through the chat with its lid half shut between turns. The
hologram screens are kept as the other choice: the right one is what the avatar
can offer, and the left one is the customer's booking.

They run at the pace of saved planning chats, not with the long thinks the
page's own turns use (`propTurns`): the reply check answers 0.6 s after the
user's utterance is final, the reply's text is ready 0.3 s after that, and its
voice is heard 1.7 s later (medians of the replies saved in test chats). The
avatar's thinking look only goes out once the check has answered, and the
reply's own plan arrives with its text and drops whatever that look still had
waiting. So the prop has about two seconds before the voice. Every turn spends
them the same way, at the prop, and the start of the reply shows what kind of
reply it is: the avatar looks up at once, reads a limit out first, or enters a
choice just agreed.

Each turn comes with its captions (`useTurnCaption`), like the turns the page
builds, and the page's words for a turn with each prop are in
`negotiationTurnText`. The turns above the last two are the prop in use, the third of its three
levels (the backend's prop setting, `harnesses/features/props/`). The last two
are the other levels, in a chat without cues. With none, no prop comes out.
Shown, the laptop is out and open through the whole chat, and nothing moves it
or looks at it. A shown screen still opens while the avatar thinks and closes
into its reply, since the screens are never held, and the avatar never turns to
it.

*/
import type { ExampleFrame                                         } from "@/pages/avatar_demo/utils/planExamples";
import      { DEMO_HOLOGRAM_STAYS_MS                               } from "@/pages/avatar_demo/utils/robotPropExamples";
import type { NegotiationPropName, NegotiationTurnText             } from "./negotiationTurnText";
import      { NEGOTIATION_TURN_TEXT                                } from "./negotiationTurnText";
import type { PreviewTurn                                          } from "./propTurns";
import      { PREVIEW_LAPTOP_HALF_SHUT, PREVIEW_STATE_LIGHTS, plan } from "./propTurns";
import type { CaptionStep                                          } from "./useTurnCaption";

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

// A reply: how long the look back at the user holds, how far in the prop closes (the laptop's lid
// goes back to half, the screens close), and how long the avatar reads a limit off its prop first
const NEGOTIATION_LOOK_BACK_MS = 1_500;
const NEGOTIATION_CLOSE_MS     = 1_600;
const NEGOTIATION_READ_OUT_MS  = 900;

// Entering a choice just agreed, as the reply starts: when the small nod comes, when the avatar looks up, and when
// the prop closes (later than in the other replies, so it is still open as the avatar looks up)
const NEGOTIATION_ENTER_NOD      = {name: "Nod", strength: 0.3};
const NEGOTIATION_ENTER_NOD_MS   = 500;
const NEGOTIATION_ENTER_BACK_MS  = 1_300;
const NEGOTIATION_ENTER_CLOSE_MS = 2_000;

// The intro's "how it works" line: when the prop opens, how long the avatar looks at it, when it is
// back on the user, and how long before the line ends the prop closes
const NEGOTIATION_SHOW_AT_MS     = 700;
const NEGOTIATION_SHOW_LOOK_MS   = 900;
const NEGOTIATION_SHOW_BACK_MS   = 1_900;
const NEGOTIATION_SHOW_CLOSE_MS  = 300;

// The laptop's lid as a `prop.raise` while the avatar works at it, and all chat while it is only shown
// (the backend's `NEGOTIATION_LAPTOP_OPEN_RAISE`; half shut is the page's `PREVIEW_LAPTOP_HALF_SHUT`)
const NEGOTIATION_LAPTOP_OPEN_RAISE = 1;

// How far into a slow reply's wait the page says the laptop is still at work
const NEGOTIATION_LAPTOP_SLOW_MS = 2_700;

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
// Each Prop's Part
// --------------------------------------------------------------------------------
// One step of a plan, or the actions of one, as the backend builds them
type Actions = Record<string, unknown>;

// What the turns need of one prop: its steps as the backend sends them
type NegotiationProp = {
    // Where it is between turns, as the `prop` action of a turn's first plan
    rest      : Actions;   // In use
    restShown : Actions;   // Only shown

    // Its steps (`ScreenPlans` and `LaptopPlans` in the backend's `negotiation/behaviors.py`)
    think      : Actions[];   // The thinking plan, in use
    thinkShown : Actions[];   // ...and only shown, without cues (none: its thinking plan is its state alone)
    replyShown : Actions[];   // A reply's plan, only shown, without cues
    enter      : Actions;     // A step's actions that open it and turn to where a choice is entered
    show       : Actions;     // ...and that open it for the intro's "how it works" line, with one look at it
    close      : Actions;     // The `prop` action that closes it again

    // How long after the reply check answers the page says a slow reply's wait is still going (ms)
    slowAtMs : number;
};

// The laptop's lid open and the avatar turned to it (the typing follows the look by itself)
const NEGOTIATION_LAPTOP_AT_WORK = {prop: {raise: NEGOTIATION_LAPTOP_OPEN_RAISE}, gaze: {on: "laptop"}};

// The screens while a reply is worked out: the right one opens as the avatar turns to it. When the wait goes on, the
// left one opens too, and it goes from one to the other (the reply's plan drops the turns still waiting)
const NEGOTIATION_SCREEN_THINK: Actions[] = DEMO_HOLOGRAM_STAYS_MS.map((ms: number, i: number): Actions => ({
    ...((i === 0) ? {state: "thinking", prop: {hold: "hologram", screens: "right"}} : {}),
    ...((i === 1) ? {prop: {hold: "hologram", screens: "both"}}                     : {}),
    gaze : {on: (i % 2 === 0) ? "hologram_right" : "hologram_left"},
    ms,
}));

// Each prop's part
const NEGOTIATION_PROPS: Record<NegotiationPropName, NegotiationProp> = {
    laptop : {
        rest       : {hold: "laptop", raise: PREVIEW_LAPTOP_HALF_SHUT},
        restShown  : {hold: "laptop", raise: NEGOTIATION_LAPTOP_OPEN_RAISE},
        think      : [{state: "thinking", ...NEGOTIATION_LAPTOP_AT_WORK}],
        thinkShown : [],
        replyShown : [{start_on: "reply_audio", state: "idle"}],
        enter      : NEGOTIATION_LAPTOP_AT_WORK,
        show       : {prop: {raise: NEGOTIATION_LAPTOP_OPEN_RAISE}, gaze: {on: "laptop", hold_ms: NEGOTIATION_SHOW_LOOK_MS}},
        close      : {raise: PREVIEW_LAPTOP_HALF_SHUT},
        slowAtMs   : NEGOTIATION_LAPTOP_SLOW_MS,
    },
    hologram : {
        rest       : {hold: null},
        restShown  : {hold: null},
        think      : NEGOTIATION_SCREEN_THINK,
        thinkShown : [{state: "thinking", prop: {hold: "hologram", screens: "right"}}],
        replyShown : [{start_on: "reply_audio", state: "idle", ms: 0}, {start_on: "reply_audio", wait_ms: NEGOTIATION_CLOSE_MS, prop: {hold: null}}],
        enter      : {prop: {hold: "hologram", screens: "both"}, gaze: {on: "hologram_left"}},
        show       : {prop: {hold: "hologram"}, gaze: {on: "hologram_right", hold_ms: NEGOTIATION_SHOW_LOOK_MS}},
        close      : {hold: null},
        slowAtMs   : DEMO_HOLOGRAM_STAYS_MS[0],
    },
};


// --------------------------------------------------------------------------------
// Reply Steps
// --------------------------------------------------------------------------------
// The prop closes this far into the reply
function closeStep(part: NegotiationProp, waitMs: number): Actions {
    return {start_on: "reply_audio", wait_ms: waitMs, prop: part.close};
}

// As the reply's audio starts: idle once it stops talking, and the eyes back on the user with the reply's reaction
function lookBackStep(reaction: Actions): Actions {
    return {start_on: "reply_audio", state: "idle", gaze: {on: "user", hold_ms: NEGOTIATION_LOOK_BACK_MS}, ...reaction, ms: 0};
}

// A reply's plan when it offers something, or only answers: it stays at its prop until its voice
function offerSteps(part: NegotiationProp): Actions[] {
    return [lookBackStep({}), closeStep(part, NEGOTIATION_CLOSE_MS)];
}

// ...when the exchange settled an item: as its voice starts it is at its prop and nods, as if
// entering the choice, then looks up with a smile
function enterSteps(part: NegotiationProp): Actions[] {
    return [
        {start_on: "reply_audio", state: "idle", ...part.enter, ms: 0},
        {start_on: "reply_audio", wait_ms: NEGOTIATION_ENTER_NOD_MS,  move: NEGOTIATION_ENTER_NOD, ms: 0},
        {start_on: "reply_audio", wait_ms: NEGOTIATION_ENTER_BACK_MS, gaze: {on: "user", hold_ms: NEGOTIATION_LOOK_BACK_MS}, ...NEGOTIATION_SMILE, ms: 0},
        closeStep(part, NEGOTIATION_ENTER_CLOSE_MS),
    ];
}

// ...when it brings up a limit: it reads it off its prop as it starts to speak, then looks up
function limitSteps(part: NegotiationProp): Actions[] {
    return [
        {start_on: "reply_audio", state: "idle", ms: 0},
        {start_on: "reply_audio", wait_ms: NEGOTIATION_READ_OUT_MS, gaze: {on: "user", hold_ms: NEGOTIATION_LOOK_BACK_MS}, ...NEGOTIATION_SORRY, ms: 0},
        closeStep(part, NEGOTIATION_CLOSE_MS),
    ];
}

// ...for the intro's "how it works" line: the prop opens as it is mentioned, and closes as it ends
function showSteps(part: NegotiationProp): Actions[] {
    return [
        {start_on: "reply_audio", state: "idle", gaze: {on: "user"}, ms: 0},
        {start_on: "reply_audio", wait_ms: NEGOTIATION_SHOW_AT_MS,     ...part.show, ms: 0},
        {start_on: "reply_audio", wait_ms: NEGOTIATION_SHOW_BACK_MS,   gaze: {on: "user", hold_ms: NEGOTIATION_LOOK_BACK_MS}, ms: 0},
        {start_on: "reply_end",   wait_ms: -NEGOTIATION_SHOW_CLOSE_MS, prop: part.close},
    ];
}


// --------------------------------------------------------------------------------
// Frames and Captions
// --------------------------------------------------------------------------------
// How every turn opens: the setup, the avatar idle with the prop where its level rests it, the user
// talking, and their utterance final. The state is "thinking" from then, with the eyes still on the
// user while the reply is checked
function openingFrames(setup: ExampleFrame, rest: Actions): ExampleFrame[] {
    return [
        setup,
        plan(0,                        "negotiation-start",     [{state: "idle", gaze: "release", prop: rest}]),
        plan(NEGOTIATION_LISTEN_AT_MS, "negotiation-listening", [{state: "listening"}]),
        plan(NEGOTIATION_FINAL_AT_MS,  "negotiation-thinking",  [{state: "thinking"}]),
    ];
}

// A turn with cues up to the avatar's thinking look, which goes out as the reply check answers
function thinkingFrames(part: NegotiationProp): ExampleFrame[] {
    return [...openingFrames(NEGOTIATION_SETUP_CUES, part.rest), plan(NEGOTIATION_CHECK_AT_MS, "negotiation-think", part.think)];
}

// The captions every turn opens with (`checked`: what the caption says while the reply is checked)
function openingCaptions(checked: string): CaptionStep[] {
    return [
        {atMs: 0,                        state: "idle",      doing: ""                   },
        {atMs: NEGOTIATION_LISTEN_AT_MS, state: "listening", doing: "the user is talking"},
        {atMs: NEGOTIATION_FINAL_AT_MS,  state: "thinking",  doing: checked              },
    ];
}

// ...and up to the avatar turning to its prop, in a turn with cues (`turning`: the caption then)
function thinkingCaptions(turning: string): CaptionStep[] {
    return [
        ...openingCaptions("eyes on the user while the reply is checked"),
        {atMs: NEGOTIATION_CHECK_AT_MS, state: "thinking", doing: turning},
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
// Every turn with one prop, in the order the page offers them
function negotiationTurns(part: NegotiationProp, {doing, blurbs}: NegotiationTurnText): PreviewTurn[] {
    const heldAtMs = NEGOTIATION_CHECK_AT_MS + NEGOTIATION_HOLD_MS;
    const idleAtMs = NEGOTIATION_GOES_ON_AT_MS + NEGOTIATION_TAIL_MS;

    // Only shown: a prop that still moves with the turn has its own thinking plan, and a caption for it
    const shownThink    : ExampleFrame[] = (part.thinkShown.length > 0)   ? [plan(NEGOTIATION_CHECK_AT_MS, "negotiation-think", part.thinkShown)]                        : [];
    const shownCaptions : CaptionStep[]  = (doing.shownThink !== "") ? [{atMs: NEGOTIATION_CHECK_AT_MS, state: "thinking", doing: doing.shownThink}] : [];
    return [
        turn(
            "Look Something Up",
            blurbs.lookUp,
            [...thinkingFrames(part), plan(NEGOTIATION_TEXT_AT_MS, "negotiation-reply", offerSteps(part))],
            NEGOTIATION_TEXT_AT_MS,
            [...thinkingCaptions(doing.think), {atMs: NEGOTIATION_TEXT_AT_MS, state: "thinking", doing: "the reply's text is ready, its voice is next"}],
        ),
        turn(
            "Enter an Agreement",
            blurbs.enter,
            [...thinkingFrames(part), plan(NEGOTIATION_TEXT_AT_MS, "negotiation-reply", enterSteps(part))],
            NEGOTIATION_TEXT_AT_MS,
            [...thinkingCaptions(doing.think), {atMs: NEGOTIATION_TEXT_AT_MS, state: "thinking", doing: doing.enter}],
        ),
        turn(
            "Read Out a Limit",
            blurbs.limit,
            [...thinkingFrames(part), plan(NEGOTIATION_TEXT_AT_MS, "negotiation-reply", limitSteps(part))],
            NEGOTIATION_TEXT_AT_MS,
            [...thinkingCaptions(doing.think), {atMs: NEGOTIATION_TEXT_AT_MS, state: "thinking", doing: "the reply brings up a limit: it reads it out"}],
        ),
        turn(
            "A Slow Reply",
            blurbs.slow,
            [...thinkingFrames(part), plan(NEGOTIATION_SLOW_TEXT_AT_MS, "negotiation-reply", offerSteps(part))],
            NEGOTIATION_SLOW_TEXT_AT_MS,
            [
                ...thinkingCaptions(doing.think),
                {atMs: NEGOTIATION_CHECK_AT_MS + part.slowAtMs, state: "thinking", doing: doing.slow                                   },
                {atMs: NEGOTIATION_SLOW_TEXT_AT_MS,             state: "thinking", doing: "the reply's text is ready, its voice is next"},
            ],
        ),
        turn(
            "The User Goes On",
            blurbs.goesOn,
            [
                ...thinkingFrames(part),
                plan(NEGOTIATION_GOES_ON_AT_MS, "negotiation-listening-again", [{state: "listening"}]),
                plan(NEGOTIATION_GOES_ON_AT_MS, "negotiation-back",            [{prop: part.close, gaze: "release"}]),
                plan(idleAtMs,                  "negotiation-idle",            [{state: "idle"}]),
            ],
            null,
            [
                ...thinkingCaptions(doing.think),
                {atMs: NEGOTIATION_GOES_ON_AT_MS, state: "listening", doing: doing.goesOn},
                {atMs: idleAtMs,                  state: "idle",      doing: ""               },
            ],
        ),
        turn(
            "A Held Reply",
            blurbs.held,
            [
                ...openingFrames(NEGOTIATION_SETUP_CUES, part.rest),
                plan(NEGOTIATION_CHECK_AT_MS, "negotiation-hold",  [{state: "listening"}]),
                plan(NEGOTIATION_CHECK_AT_MS, "negotiation-sign",  [NEGOTIATION_GO_ON]),
                plan(heldAtMs,                "negotiation-think", part.think),
                plan(heldAtMs,                "negotiation-reply", offerSteps(part)),
            ],
            heldAtMs,
            [
                ...openingCaptions("eyes on the user while the reply is checked"),
                {atMs: NEGOTIATION_CHECK_AT_MS, state: "listening", doing: doing.held   },
                {atMs: heldAtMs,                state: "thinking",  doing: doing.heldOut},
            ],
        ),
        turn(
            "Explain the Task",
            blurbs.explain,
            [...openingFrames(NEGOTIATION_SETUP_CUES, part.rest), plan(NEGOTIATION_FINAL_AT_MS + NEGOTIATION_INTRO_TEXT_MS, "negotiation-reply", showSteps(part))],
            NEGOTIATION_FINAL_AT_MS + NEGOTIATION_INTRO_TEXT_MS,
            openingCaptions("the intro reads their answer"),
        ),
        turn(
            "Prop: None",
            blurbs.none,
            [...openingFrames(NEGOTIATION_SETUP_NO_CUES, {hold: null}), plan(NEGOTIATION_TEXT_AT_MS, "negotiation-reply", [{start_on: "reply_audio", state: "idle"}])],
            NEGOTIATION_TEXT_AT_MS,
            openingCaptions(doing.none),
        ),
        turn(
            "Prop: Shown, Not Used",
            blurbs.shown,
            [...openingFrames(NEGOTIATION_SETUP_NO_CUES, part.restShown), ...shownThink, plan(NEGOTIATION_TEXT_AT_MS, "negotiation-reply", part.replyShown)],
            NEGOTIATION_TEXT_AT_MS,
            [...openingCaptions(doing.shown), ...shownCaptions],
        ),
    ];
}

// Each prop's turns
export const NEGOTIATION_TURNS: Record<NegotiationPropName, PreviewTurn[]> = {
    laptop   : negotiationTurns(NEGOTIATION_PROPS.laptop,   NEGOTIATION_TURN_TEXT.laptop  ),
    hologram : negotiationTurns(NEGOTIATION_PROPS.hologram, NEGOTIATION_TURN_TEXT.hologram),
};
