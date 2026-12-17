/* What the Robot's laptop and hologram screens do each frame.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/robot/props/robotProps`

The face controller says which prop is out, how far, how far it is raised, and
which frame a plan's look is in (`FaceState`). This layer adds what these two
props do with that, stepped once a frame by `RobotAvatar`:

  - the laptop is typed on while the avatar looks at it with its lid open, in
    bursts of taps with pauses to read. Each tap dips one hand onto a key,
    lights that key for a moment, and brightens the screen's light
  - each hologram screen a plan asks for opens and closes on its own ease
    (when both open together, the right one starts and the left one follows a
    beat later), and its content moves only while the avatar is looking at it

Neither needs anything from a plan beyond the prop being out and a look at it,
so a chat brings the laptop out, looks at it, and the typing follows.

`robotPropSpots` says where each one is for the gaze layer, so a look at one
turns the head to face it, and how each is looked at when a plan doesn't say
(`robotPropLooks`: the laptop is read line by line, and a screen is hopped
around; `smiley/behavior/gaze.ts` does the looking). `robotPropMoves` says how
each comes and goes for the prop layer (`smiley/behavior/mapTask.ts`): the
usual way, but for a laptop whose look keeps its lid out of it.

*/
import type { Ease                                         } from "@/pages/common/avatar/smiley/actions/faceMotions";
import      { clampRange, easeAt, easeStep, randomBetween  } from "@/pages/common/avatar/smiley/actions/faceMotions";
import type { OwnLook, PropSpots                           } from "@/pages/common/avatar/smiley/behavior/gaze";
import type { PropMovesTable                               } from "@/pages/common/avatar/smiley/behavior/mapTask";
import      { SMILEY_PROP_MOVES                            } from "@/pages/common/avatar/smiley/behavior/mapTask";
import type { FaceState                                    } from "@/pages/common/avatar/smiley/state/faceState";
import type { RobotLaptopLook                              } from "./laptopLook";
import      { ROBOT_LAPTOP_HAND_OUT, ROBOT_LAPTOP_KEY_COLS } from "./laptopShape";
import      { ROBOT_LAPTOP_KEY_ROWS, ROBOT_LAPTOP_WELL     } from "./laptopShape";
import      { laptopShape, lidCenter                       } from "./laptopShape";
import type { RobotPropEyes, RobotPropLooks                } from "./robotPropLooks";

// Longest step one frame may take (a tab coming back from the background would otherwise jump)
const ROBOT_PROPS_MAX_FRAME_SEC = 0.1;

// Looking at the laptop: one this far to the side is a full sideways turn, and how far down the head turns to it
const ROBOT_LAPTOP_TURN_REACH = 85;
const ROBOT_LAPTOP_TURN_DOWN  = 0.62;

// Looking at a screen: a full turn to its side, and a little up
const ROBOT_HOLOGRAM_TURN_UP = -0.05;

// What the eyes can do on a prop when a plan doesn't say: read it line by line (the gaze layer's own lines and pace),
// hop around it (short stays at spots all over its middle), or rest on its middle
const ROBOT_PROP_EYES: Record<RobotPropEyes, OwnLook> = {
    read  : {kind: "read",  lines: null, line_ms: null},
    hop   : {kind: "scan",  around: [0.5, 0.5], radius: 0.3, fix_ms: [260, 680]},
    still : {kind: "point", at: [0.5, 0.5]},
};

// --------------------------------------------------------------------------------
// Typing
// --------------------------------------------------------------------------------
const ROBOT_LAPTOP_OPEN_ENOUGH = 0.9;                       // The lid is open this far before the avatar works at it
const ROBOT_LAPTOP_OUT_ENOUGH  = 0.95;                      // ...and the laptop this far out
const ROBOT_LAPTOP_SETTLE_MS   = 350;                       // A look at the open laptop lasts this long before the first burst
const ROBOT_LAPTOP_BURST_MS    = [1_200, 1_800] as const;   // Shortest and longest burst of typing
const ROBOT_LAPTOP_PAUSE_MS    = [500,   800  ] as const;   // Shortest and longest pause to read after one
const ROBOT_LAPTOP_TAP_GAP_MS  = [70,    200  ] as const;   // Shortest and longest time between taps
const ROBOT_LAPTOP_SLOW_CHANCE = 0.07;                      // Chance a tap is followed by a longer gap
const ROBOT_LAPTOP_SLOW_MS     = 320;                       // ...and how much longer
const ROBOT_LAPTOP_TAP_MS      = 140;                       // A hand's dip onto a key and back
const ROBOT_LAPTOP_TICK_MS     = 280;                       // The marks above a hand fade over this long
const ROBOT_LAPTOP_FLASH_MS    = 200;                       // A tapped key stays lit this long
const ROBOT_LAPTOP_WANDER      = 0.16;                      // How far along the keys a hand wanders, as a share of the laptop's width
const ROBOT_LAPTOP_WANDER_EASE = 14;                        // How quickly a hand gets to its next key (per second)

// The screen's light: its steady level, how much it wavers, and how much a tap adds for a moment
const ROBOT_LAPTOP_LIGHT        = 0.82;
const ROBOT_LAPTOP_LIGHT_WAVER  = 0.1;
const ROBOT_LAPTOP_LIGHT_TAP    = 0.12;
const ROBOT_LAPTOP_LIGHT_TAP_MS = 240;

// --------------------------------------------------------------------------------
// Hologram Screens
// --------------------------------------------------------------------------------
const ROBOT_HOLOGRAM_SECOND_MS   = 380;    // Opening together, the left screen starts this long after the right
const ROBOT_HOLOGRAM_FACING      = 0.63;   // The head and eyes have come this far round to a screen before it counts as looked at
const ROBOT_HOLOGRAM_OPEN_ENOUGH = 0.9;    // ...and it is this far open
const ROBOT_HOLOGRAM_FOCUS_EASE  = 7;      // How quickly a screen brightens under a look, and dims after it (per second)
const ROBOT_HOLOGRAM_TRAVEL      = 14;     // Face units of content that pass in a second of looking
const ROBOT_HOLOGRAM_HEAD_START  = 40;     // Where the right screen's content starts, so the two never show the same thing


// --------------------------------------------------------------------------------
// Prop Types
// --------------------------------------------------------------------------------
// One typing hand this frame: how far it has dipped onto a key (0 to 1), how far it has wandered sideways (face
// units), and how strongly the marks above it show (0 to 1)
export type RobotTypingHand = {dip: number; drift: number; tick: number};

// This frame's laptop
export type RobotLaptopFrame = {
    held    : number;                                          // 0 (below the frame) to 1 (in place)
    open    : number;                                          // 0 (lid shut) to 1 (open)
    hands   : [RobotTypingHand, RobotTypingHand];              // The viewer's left hand, then the right
    flashes : {col: number; row: number; amount: number}[];   // The keys lit by a tap, fading
    light   : number;                                          // How bright the screen's light is, 0 to 1
};

// One hologram screen this frame
export type RobotHologramScreen = {
    side   : -1 | 1;   // Left of the avatar (as the viewer sees it), or right
    open   : number;   // 0 (closed) to 1
    focus  : number;   // 0 (not looked at) to 1
    travel : number;   // How far its content has moved, in face units
};

// Both props this frame: the laptop (null while there is none to draw) and the screens that are open at all
export type RobotPropsFrame = {laptop: RobotLaptopFrame | null; screens: RobotHologramScreen[]};

// What `RobotAvatar` drives
export type RobotProps = {
    step : (face: FaceState, laptopLook: RobotLaptopLook) => RobotPropsFrame;   // This frame's props (asked twice for one frame, it answers the same)
};

// One hand between frames: when it last tapped, and where it is along the keys and where it is heading
type HandState = {tapMs: number; drift: number; driftTo: number};

// One screen between frames (`wanted`: it is meant to be open)
type ScreenState = {side: -1 | 1; wanted: boolean; open: Ease; focus: number; travel: number};


// ================================================================================
// Robot Props
// ================================================================================
// Start with nothing out
export function createRobotProps(): RobotProps {
    // The frame last stepped, and its answer
    let lastSec : number | null   = null;
    let last    : RobotPropsFrame = {laptop: null, screens: []};

    // Typing: whether the avatar is at work on the laptop, in a burst or a pause, and when that ends
    let working   : boolean = false;
    let typing    : boolean = false;
    let phaseEnds : number  = 0;
    let nextTap   : number  = 0;
    let flashes   : {col: number; row: number; startMs: number}[] = [];
    const hands   : [HandState, HandState] = [{tapMs: -Infinity, drift: 0, driftTo: 0}, {tapMs: -Infinity, drift: 0, driftTo: 0}];

    // The screens (left, then right)
    const screens : ScreenState[] = [
        {side: -1, wanted: false, open: {from: 0, to: 0, startMs: 0, lengthMs: 0}, focus: 0, travel: 0                         },
        {side:  1, wanted: false, open: {from: 0, to: 0, startMs: 0, lengthMs: 0}, focus: 0, travel: ROBOT_HOLOGRAM_HEAD_START},
    ];

    // --------------------------------------------------------------------------------
    // The Laptop
    // --------------------------------------------------------------------------------
    const stepLaptop = (face: FaceState, laptopLook: RobotLaptopLook, nowMs: number, dtSec: number): RobotLaptopFrame | null => {
        if ((face.mapKind !== "laptop") || (face.map <= 0)) {
            working = false;
            typing  = false;
            return null;
        }

        // 1) At work while it is looked at with its lid open: a moment to settle, then bursts of typing and pauses
        const atWork = face.mapOut && (face.lookOn === "laptop") && (face.mapRaise > ROBOT_LAPTOP_OPEN_ENOUGH) && (face.map > ROBOT_LAPTOP_OUT_ENOUGH);
        if (!atWork) {
            working = false;
            typing  = false;
        }
        else if (!working) {
            working   = true;
            phaseEnds = nowMs + ROBOT_LAPTOP_SETTLE_MS;
        }
        else if (nowMs >= phaseEnds) {
            typing    = !typing;
            phaseEnds = nowMs + (typing ? randomBetween(ROBOT_LAPTOP_BURST_MS[0], ROBOT_LAPTOP_BURST_MS[1]) : randomBetween(ROBOT_LAPTOP_PAUSE_MS[0], ROBOT_LAPTOP_PAUSE_MS[1]));
        }

        // 2) A tap from one hand or the other: it heads for a nearby key, which lights up under it
        const width = laptopLook.width;
        if (typing && (nowMs >= nextTap)) {
            const which = (Math.random() < 0.5) ? 0 : 1;
            const hand  = hands[which];
            hand.tapMs   = nowMs;
            hand.driftTo = (Math.random() - 0.5) * ROBOT_LAPTOP_WANDER * width;
            const along  = (((which === 0) ? -ROBOT_LAPTOP_HAND_OUT : ROBOT_LAPTOP_HAND_OUT) * width) + hand.driftTo;
            const col    = clampRange(Math.round((((along - (ROBOT_LAPTOP_WELL.x * width)) / (ROBOT_LAPTOP_WELL.w * width)) * ROBOT_LAPTOP_KEY_COLS) - 0.5), 0, ROBOT_LAPTOP_KEY_COLS - 1);
            flashes.push({col, row: Math.floor(Math.random() * ROBOT_LAPTOP_KEY_ROWS), startMs: nowMs});
            nextTap = nowMs + randomBetween(ROBOT_LAPTOP_TAP_GAP_MS[0], ROBOT_LAPTOP_TAP_GAP_MS[1]) + ((Math.random() < ROBOT_LAPTOP_SLOW_CHANCE) ? ROBOT_LAPTOP_SLOW_MS : 0);
        }
        flashes = flashes.filter((flash: {startMs: number}): boolean => (nowMs - flash.startMs) < ROBOT_LAPTOP_FLASH_MS);

        // 3) Each hand this frame, and the screen's light (a slow waver, and a little more just after a tap)
        const handFrame = (hand: HandState): RobotTypingHand => {
            const age = (nowMs - hand.tapMs) / ROBOT_LAPTOP_TAP_MS;
            hand.drift += (hand.driftTo - hand.drift) * easeStep(ROBOT_LAPTOP_WANDER_EASE, dtSec);
            return {dip: (age < 1) ? Math.sin(Math.PI * age) : 0, drift: hand.drift, tick: clampRange(1 - ((nowMs - hand.tapMs) / ROBOT_LAPTOP_TICK_MS), 0, 1)};
        };
        const sinceTap = nowMs - Math.max(hands[0].tapMs, hands[1].tapMs);
        return {
            held    : face.map,
            open    : face.mapRaise,
            hands   : [handFrame(hands[0]), handFrame(hands[1])],
            flashes : flashes.map((flash: {col: number; row: number; startMs: number}) => ({col: flash.col, row: flash.row, amount: 1 - ((nowMs - flash.startMs) / ROBOT_LAPTOP_FLASH_MS)})),
            light   : ROBOT_LAPTOP_LIGHT + (ROBOT_LAPTOP_LIGHT_WAVER * Math.sin(nowMs / 190) * Math.sin(nowMs / 77)) + (ROBOT_LAPTOP_LIGHT_TAP * clampRange(1 - (sinceTap / ROBOT_LAPTOP_LIGHT_TAP_MS), 0, 1)),
        };
    };

    // --------------------------------------------------------------------------------
    // The Screens
    // --------------------------------------------------------------------------------
    const stepScreens = (face: FaceState, nowMs: number, dtSec: number): RobotHologramScreen[] => {
        // 1) Each screen the plan asked for is meant to be open while the screens are out. One told to open or close
        //    eases from wherever it is (two that open in the same frame: the left one a beat after the right)
        const out    = (face.mapKind === "hologram") && face.mapOut;
        const wants  = (screen: ScreenState): boolean => out && ((face.mapScreens === "both") || (face.mapScreens === ((screen.side < 0) ? "left" : "right")));
        const opened = screens.filter((screen: ScreenState): boolean => wants(screen) && !screen.wanted);
        for (const screen of screens) {
            const wanted = wants(screen);
            if (wanted === screen.wanted) continue;
            const waitMs  = (wanted && (screen.side < 0) && (opened.length > 1)) ? ROBOT_HOLOGRAM_SECOND_MS : 0;
            screen.wanted = wanted;
            screen.open   = {from: easeAt(screen.open, nowMs), to: wanted ? 1 : 0, startMs: nowMs + waitMs, lengthMs: wanted ? SMILEY_PROP_MOVES.hologram.outMs : SMILEY_PROP_MOVES.hologram.awayMs};
        }

        // 2) A screen is looked at once the head and eyes have come most of the way round to it, and its content
        //    moves only then
        const shown: RobotHologramScreen[] = [];
        for (const screen of screens) {
            const open     = easeAt(screen.open, nowMs);
            const turned   = screen.side * (face.turnX + (0.5 * face.gazeX));
            const lookedAt = (face.lookOn === ((screen.side < 0) ? "hologram_left" : "hologram_right")) && (turned > ROBOT_HOLOGRAM_FACING) && (open > ROBOT_HOLOGRAM_OPEN_ENOUGH);
            screen.focus  += ((lookedAt ? 1 : 0) - screen.focus) * easeStep(ROBOT_HOLOGRAM_FOCUS_EASE, dtSec);
            screen.travel += screen.focus * ROBOT_HOLOGRAM_TRAVEL * dtSec;
            if (open > 0) shown.push({side: screen.side, open, focus: screen.focus, travel: screen.travel});
        }
        return shown;
    };

    return {
        step: (face: FaceState, laptopLook: RobotLaptopLook): RobotPropsFrame => {
            if (face.timeSec === lastSec) return last;
            const dtSec = (lastSec === null) ? 0 : Math.min(face.timeSec - lastSec, ROBOT_PROPS_MAX_FRAME_SEC);
            const nowMs = face.timeSec * 1_000;
            lastSec = face.timeSec;
            last    = {laptop: stepLaptop(face, laptopLook, nowMs, dtSec), screens: stepScreens(face, nowMs, dtSec)};
            return last;
        },
    };
}


// --------------------------------------------------------------------------------
// Where the Props Are
// --------------------------------------------------------------------------------
// Which way the head faces to look at the laptop's screen and at each hologram screen, how far it turns, and each
// one's own look. The avatar reads its laptop from the far side, so its points flip on screen; the hologram screens
// are see-through and read as we see them
export function robotPropSpots({laptop, gaze}: RobotPropLooks): PropSpots {
    const lidX = lidCenter(laptop, laptopShape(laptop, 1, 1))[0];
    const turn = {head: gaze.head, leanDeg: gaze.leanDeg, eyes: gaze.eyes};
    return {
        laptop         : {...turn, facing: [clampRange(lidX / ROBOT_LAPTOP_TURN_REACH, -1, 1), ROBOT_LAPTOP_TURN_DOWN], mirrored: true,  look: ROBOT_PROP_EYES[gaze.laptop  ]},
        hologram_left  : {...turn, facing: [-1, ROBOT_HOLOGRAM_TURN_UP],                                                mirrored: false, look: ROBOT_PROP_EYES[gaze.hologram]},
        hologram_right : {...turn, facing: [ 1, ROBOT_HOLOGRAM_TURN_UP],                                                mirrored: false, look: ROBOT_PROP_EYES[gaze.hologram]},
    };
}

// How each prop comes out and goes away: everyone's moves, but a laptop whose lid stays out of it slides up already
// open and slides away open (a plan's raise and lower still open and shut it once it is there)
export function robotPropMoves({laptop}: RobotPropLooks): PropMovesTable {
    return {...SMILEY_PROP_MOVES, laptop: {...SMILEY_PROP_MOVES.laptop, comesRaised: !laptop.lidOpens}};
}
