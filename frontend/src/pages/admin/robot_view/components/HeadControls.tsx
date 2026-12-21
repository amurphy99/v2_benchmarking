/* Step buttons, a Stop, and held arrow keys for the robot's head, beside its map.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/HeadControls`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Each step button sends one `move_head`: Buddy turns the head one 15° step up,
down, left, or right at 10°/s, one move at a time, and refuses a step past the
head's range. The buttons wait for Buddy's ack, and the line under the pad then
shows what it said, such as "Head is busy" when an earlier move was still
running. Holding an arrow key turns the head instead, at 30°/s, until the key is
let go (`drive_head`, through `useHeldKeys`), and two together turn it
diagonally. Stop, in the middle of the pad, sends `stop_head` at once and stops
any head move where the head is. The map to the right of the pad (`HeadMap`)
shows where the head points, with Center under it, which straightens the head
as the C key does. Each button shows its key. The keys work only while the
keyboard is switched on (`KeyboardSwitch`). In the camera's column (the max
display mode) the pad is drawn dark and alone, as the column has the head map,
and Center takes the pad's empty bottom-right corner. The angle signs are not
yet checked on the robot.

*/
import type { ReactElement } from "react";
import type { IconType     } from "react-icons";
import      { LuChevronDown, LuChevronLeft, LuChevronRight, LuChevronUp, LuLocateFixed } from "react-icons/lu";

// From this project
import type { HeadDirection, HeadDrive, RobotHead     } from "../mediaFrames";
import      { formatValue                             } from "../mediaFrames";
import      { isMoving, useHeldKeys                   } from "../useHeldKeys";
import type { CommandState, SendHeld                  } from "../useMediaViewer";
import      { LOOK_LABEL                              } from "../useMediaViewer";
import type { PadCell, PadStatus                      } from "./ControlPad";
import        ControlPad                                from "./ControlPad";
import      { CELL_DISABLED, CELL_READY, CELL_SENDING } from "./ControlPad";
import        HeadMap                                   from "./HeadMap";

// Size of one step (`LOOK_STEP_DEG` in the robot app's `HeadMotors`)
const HEAD_STEP_DEG = 15;

// One step button: its direction, the word under its icon, the icon, its key (as shown, and by its place on the keyboard), and its hover text
type HeadButton = {direction: HeadDirection; label: string; icon: IconType; shortcut: string; code: string; hint: string};

// Look pad, row by row: the four steps around Stop, and Center in a corner
// (only the dark pad draws it there; the light one has it under the head map)
const HEAD_PAD: (HeadButton | "stop" | "center" | null)[] = [
    null,
    {direction: "up",    label: "Up",    icon: LuChevronUp,    shortcut: "↑", code: "ArrowUp",    hint: `One ${HEAD_STEP_DEG}° step up (hold ↑ to keep turning)`   },
    null,
    {direction: "left",  label: "Left",  icon: LuChevronLeft,  shortcut: "←", code: "ArrowLeft",  hint: `One ${HEAD_STEP_DEG}° step left (hold ← to keep turning)` },
    "stop",
    {direction: "right", label: "Right", icon: LuChevronRight, shortcut: "→", code: "ArrowRight", hint: `One ${HEAD_STEP_DEG}° step right (hold → to keep turning)`},
    null,
    {direction: "down",  label: "Down",  icon: LuChevronDown,  shortcut: "↓", code: "ArrowDown",  hint: `One ${HEAD_STEP_DEG}° step down (hold ↓ to keep turning)` },
    "center",
];

// Which way each arrow key turns the head while held, by its place on the keyboard (1 is up or right)
const LOOK_KEYS: Record<string, HeadDrive> = {
    ArrowUp    : {pitch:  1, yaw:  0},
    ArrowDown  : {pitch: -1, yaw:  0},
    ArrowLeft  : {pitch:  0, yaw: -1},
    ArrowRight : {pitch:  0, yaw:  1},
};

// The head held still
const NO_LOOK: HeadDrive = {pitch: 0, yaw: 0};


// ================================================================================
// Head Controls
// ================================================================================
// The step buttons around Stop, with Buddy's answer to the last press, beside the head map over Center
export default function HeadControls({tone, disabled, keys, head, command, onMove, onLook, onStop}: {
    // Look and state
    tone     : "light" | "dark";        // Light in Robot Controls, dark in the camera's column (the max display mode)
    disabled : boolean;                 // No command can go out (the viewer socket or Video is off)
    keys     : boolean;                 // The keyboard is switched on (only while commands can go out)
    head     : RobotHead | undefined;   // Flags and angles from Buddy's newest state (undefined before the first)

    // Commands
    command : CommandState;                         // The move waiting for its ack, and Buddy's answer to the last press
    onMove  : (direction: HeadDirection) => void;   // One step, or straighten the head
    onLook  : SendHeld<HeadDrive>;                  // Send one held arrow key's command
    onStop  : () => void;                           // Stop the head now
}): ReactElement {
    // The arrow keys turn the head while held, and C straightens it, while the keyboard is switched on
    const {pending, last}        = command;
    const waiting                = disabled || (pending !== null);
    const {way, stages, release} = useHeldKeys(keys, LOOK_KEYS, NO_LOOK, {KeyC: (): void => onMove("center")}, command, LOOK_LABEL, onLook);

    // A step waits for Buddy's ack of the last press; Stop needs only the socket, and lets go of the keys too
    const cells = HEAD_PAD.map((button: HeadButton | "stop" | "center" | null): PadCell | null => {
        if (button === null)     return null;
        if (button === "stop")   return {id: "stop", label: "Stop", icon: null, hint: "Stop the head now, where it is", disabled, onPress: (): void => { release(); onStop(); }};
        if (button === "center") return (tone === "dark") ? {id: "center", label: "Center", icon: LuLocateFixed, shortcut: {key: "C", live: keys}, hint: "Straighten the head (C)", disabled: waiting, onPress: (): void => onMove("center")} : null;
        return {id: button.direction, label: button.label, icon: button.icon, shortcut: {key: button.shortcut, live: keys}, stage: stages[button.code] ?? null, hint: button.hint, disabled: waiting, onPress: (): void => onMove(button.direction)};
    });

    // The line under the pad (an accepted step has only started; a refusal says why)
    let status: PadStatus;
    if      (pending !== null)                                       status = {tone: "sending", what: pending,    text: "sending…"               };
    else if (isMoving(way))                                          status = {tone: "ok",      what: LOOK_LABEL, text: lookText(way)            };
    else if (last === null)                                          status = {tone: "idle",    what: null,       text: "No move yet"            };
    else if (!last.ok)                                               status = {tone: "refused", what: last.label, text: formatValue(last.message)};
    else if ((last.label === "stop") || (last.label === LOOK_LABEL)) status = {tone: "ok",      what: last.label, text: "stopped"                };
    else                                                             status = {tone: "ok",      what: last.label, text: "started"                };

    // What the head is doing when a press would be refused for it, else that its keys work
    let tag: string | null;
    if      (head === undefined) tag = null;
    else if (!head.available)    tag = "unavailable";
    else if (head.busy)          tag = "moving";
    else if (keys)               tag = "hold keys to turn";
    else                         tag = null;

    // Dark: the pad alone (the camera's column above it has the head map)
    const pad = <ControlPad tone={tone} title="Head" tag={tag} cells={cells} command={command} status={status} />;
    if (tone === "dark") return pad;

    // Light: the map sits right of the pad, over Center (under it where the half is too narrow)
    const centerLook = (pending === "center") ? CELL_SENDING : (waiting ? CELL_DISABLED : CELL_READY);
    return (
        <div className="min-w-0 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
            {pad}
            <div className="flex flex-col items-center gap-2">
                <HeadMap head={head} tone="light" />
                <button type="button" title="Straighten the head (C)" disabled={waiting} onClick={(): void => onMove("center")} className={`flex items-center gap-1.5 rounded-lg! border px-3 py-1 transition-colors ${centerLook}`}>
                    <LuLocateFixed className="text-sm" />
                    <span className="text-xs font-medium">Center</span>
                    <span className={`text-[9px] font-semibold ${keys ? "text-admin-subtext" : "text-admin-borderStrong"}`}>C</span>
                </button>
            </div>
        </div>
    );
}


// The way held arrow keys turn the head, in words ("up and left")
function lookText(look: HeadDrive): string {
    const words: string[] = [];
    if (look.pitch !== 0) words.push((look.pitch > 0) ? "up"    : "down");
    if (look.yaw   !== 0) words.push((look.yaw   > 0) ? "right" : "left");
    return words.join(" and ");
}
