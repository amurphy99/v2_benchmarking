/* The avatar's prop: brought out, put away, raised, or lowered.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/smiley/behavior/mapTask`

In the Map Task the avatar plays the instruction follower and holds a map, and
in the cooperative planning task it holds its own card (we see only the back of
either). An avatar that has them can also bring out a laptop to type on, or
hologram screens that open beside it. Plans move the prop with the `prop`
action (`HARNESS_PROTOCOL.md` §3.3). One prop is out at a time: bringing out
another swaps it in from away.

`held` is how far out the prop is and `raise` how far it is raised. Each prop
shows the two its own way, at its own pace (`SMILEY_PROP_MOVES`):

  - the map and the card slide into view from below the frame, and rise from
    lowered (top edge at the chin) to raised (the eyes peek over it). Put
    away, they slide back down, lowering as they go
  - the laptop slides up shut and then stays where it is: raising it opens
    its lid (as it arrives, when one action does both) and lowering it shuts
    the lid. Put away, its lid shuts first, and then it slides down
  - the hologram screens open where they hang, already as raised as the
    action asks, and close as they are. Lowered, they shrink to small chips;
    raised, they are full size

Every change is a timed ease from wherever the prop is now, so a change partway
through never jumps. The face controller steps this every frame, and the
renderer draws the prop from these amounts.

*/
import type { PropAction, PropName } from "@/hooks/live-chat/avatarPlanFrames";
import type { Ease                 } from "../actions/faceMotions";
import      { easeAt, easeToward   } from "../actions/faceMotions";

// How one prop moves: how long each change takes when a plan leaves `move_ms` out, and what waits for what
type PropMoves = {
    outMs      : number;    // Coming out
    awayMs     : number;    // Going away
    raiseMs    : number;    // Raising it
    lowerMs    : number;    // Lowering it
    raiseAfter : number;    // Brought out and raised in one action, the raise waits this share of the way out
    awayAfter  : number;    // Put away while raised, it leaves once it has lowered this share of the way
    inHands    : boolean;   // The avatar's hands are on it (one that isn't comes out and goes away where it hangs)
};

// Every prop's moves (the laptop's lid opens as it arrives and shuts before it leaves; the screens hang by themselves,
// and each takes `outMs` to open and `awayMs` to close)
export const SMILEY_PROP_MOVES: Record<PropName, PropMoves> = {
    map      : {outMs: 600, awayMs: 600, raiseMs: 450, lowerMs: 550, raiseAfter: 0,   awayAfter: 0,   inHands: true },
    card     : {outMs: 600, awayMs: 600, raiseMs: 450, lowerMs: 550, raiseAfter: 0,   awayAfter: 0,   inHands: true },
    laptop   : {outMs: 650, awayMs: 650, raiseMs: 480, lowerMs: 480, raiseAfter: 0.7, awayAfter: 0.8, inHands: true },
    hologram : {outMs: 620, awayMs: 420, raiseMs: 520, lowerMs: 520, raiseAfter: 0,   awayAfter: 0,   inHands: false},
};


// --------------------------------------------------------------------------------
// Map Types
// --------------------------------------------------------------------------------
// This frame's prop
export type MapFrame = {
    kind    : PropName;   // Which prop is out (or was, while it goes away)
    held    : number;     // How far out it is, 0 (away) to 1
    raise   : number;     // 0 (lowered) to 1 (raised)
    out     : boolean;    // It is out or on its way out (false from the moment it is told to go away)
    inHands : boolean;    // The avatar's hands are on it
};

// What the face controller drives
export type MapTask = {
    apply : (action: PropAction, nowMs: number) => number;   // Bring it out, put it away, raise it, or lower it (returns how long that takes, ms)
    step  : (nowMs: number) => MapFrame;                      // This frame's prop
};


// ================================================================================
// Map Task
// ================================================================================
// Start with the map put away
export function createMapTask(): MapTask {
    let kind  : PropName = "map";
    let held  : Ease     = still(0, 0);
    let raise : Ease     = still(0, 0);

    return {
        // Bring it out or put it away (away, it lowers too, so it comes back lowered), then raise or lower it while it's out
        apply: (action: PropAction, nowMs: number): number => {
            let lengthMs = 0;
            let raiseAt  = nowMs;   // When a raise in this action starts
            let inPlace  = false;   // It comes out where it hangs, so a raise in this action is there at once
            if (action.hold !== undefined) {
                // Another prop takes the place of the one out, coming in from away (the map and the card keep each
                // other's height; any other swap starts lowered)
                if ((action.hold !== null) && (action.hold !== kind)) {
                    if (!(isPaper(kind) && isPaper(action.hold))) raise = still(0, nowMs);
                    kind = action.hold;
                    held = still(0, nowMs);
                }
                const moves = SMILEY_PROP_MOVES[kind];

                // Away: it lowers, and leaves once it has lowered far enough (one that hangs by itself goes as it is,
                // and counts as lowered only once it is gone)
                if (action.hold === null) {
                    const lowerMs = action.move_ms ?? moves.lowerMs;
                    const awayMs  = action.move_ms ?? moves.awayMs;
                    const waitMs  = (moves.inHands && (easeAt(raise, nowMs) > 0)) ? (moves.awayAfter * lowerMs) : 0;
                    if (moves.inHands) raise = easeToward(raise, 0, lowerMs, nowMs);
                    else               raise = {from: easeAt(raise, nowMs), to: 0, startMs: nowMs + awayMs, lengthMs: 1};
                    if (held.to !== 0) held = {from: easeAt(held, nowMs), to: 0, startMs: nowMs + waitMs, lengthMs: awayMs};
                    lengthMs = waitMs + awayMs;
                }

                // Out: a raise asked for with it waits until it is far enough out
                else {
                    const outMs = action.move_ms ?? moves.outMs;
                    if (held.to !== 1) raiseAt = nowMs + (moves.raiseAfter * outMs);
                    inPlace  = !moves.inHands && (easeAt(held, nowMs) <= 0);
                    held     = easeToward(held, 1, outMs, nowMs);
                    lengthMs = outMs;
                }
            }

            // Without a prop out, a raise does nothing (`HARNESS_PROTOCOL.md` §3.3)
            if ((action.raise !== null) && (held.to === 1)) {
                const moves  = SMILEY_PROP_MOVES[kind];
                const moveMs = inPlace ? 0 : (action.move_ms ?? ((action.raise > easeAt(raise, nowMs)) ? moves.raiseMs : moves.lowerMs));
                if      (inPlace)                   raise = still(action.raise, nowMs);
                else if (raise.to !== action.raise) raise = {from: easeAt(raise, nowMs), to: action.raise, startMs: raiseAt, lengthMs: moveMs};
                lengthMs = Math.max(lengthMs, (raiseAt - nowMs) + moveMs);
            }
            return lengthMs;
        },

        // Which prop it is, and how far out and how far raised it is this frame
        step: (nowMs: number): MapFrame => ({kind, held: easeAt(held, nowMs), raise: easeAt(raise, nowMs), out: held.to === 1, inHands: SMILEY_PROP_MOVES[kind].inHands}),
    };
}

// An amount that is already where it is going
function still(amount: number, nowMs: number): Ease {
    return {from: amount, to: amount, startMs: nowMs, lengthMs: 0};
}

// Whether a prop is one of the two sheets of paper (the map or the card)
function isPaper(name: PropName): boolean {
    return (name === "map") || (name === "card");
}
