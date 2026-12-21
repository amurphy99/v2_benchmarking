/* Step and stop buttons for the robot's wheels, and driving by keyboard.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/WheelControls`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Forward, Backward, and the two turn buttons each send one `move_wheels`, and
Buddy takes one short, slow step, straight or turning in place, then stops by
itself. Buddy refuses a step while its wheels are locked, while one is running,
or when a distance or ledge sensor blocks it, and the line under the pad says
which. The wheels can only be unlocked on Buddy's own screen, by whoever is
standing beside it; this page cannot unlock them. Stop sends `stop_wheels` at
once, whatever else is waiting, so it stays live while the step buttons are
grayed out. Holding W, A, S, or D drives Buddy instead, at the steps' own
speeds, until the keys are let go (`useHeldKeys`); each button shows its key in
its corner. The keys work only while the keyboard is switched on
(`KeyboardSwitch`). The map to the left of the pad (`AreaMap`) shows what the
distance and ledge sensors report around Buddy. In the camera's column (the max
display mode) the pad is drawn dark and alone, as the column has that map.

`wheelStatus` reads the wheels' status from Buddy's state. The pad uses it for
its buttons and its line, and `RobotControls` for the pill in its header.

*/
import type { ReactElement } from "react";
import type { IconType     } from "react-icons";
import      { LuArrowDown, LuArrowUp, LuRotateCcw, LuRotateCw } from "react-icons/lu";

// From this project
import type { DrivenPath                             } from "../drivenPath";
import type { RobotState, WheelDirection, WheelDrive } from "../mediaFrames";
import      { formatValue                            } from "../mediaFrames";
import      { isMoving, useHeldKeys                  } from "../useHeldKeys";
import type { CommandState, SendHeld                 } from "../useMediaViewer";
import      { DRIVE_LABEL                            } from "../useMediaViewer";
import        AreaMap                                  from "./AreaMap";
import type { PadCell, PadStatus                     } from "./ControlPad";
import        ControlPad                               from "./ControlPad";

// Size of one step (`STEP_DISTANCE_M` and `TURN_ANGLE_DEG` in the robot app's `WheelMotors`)
const WHEEL_STEP_CM  = 10;
const WHEEL_TURN_DEG = 15;

// What the wheels are doing ("unknown" before Buddy's first state, "unsupported" from an older robot build)
export type WheelStatus = "unknown" | "unsupported" | "moving" | "locked" | "unlocked";

// One step button: its direction, the word under its icon, the icon, its key (as shown, and by its place on the keyboard), and its hover text
type WheelButton = {direction: WheelDirection; label: string; icon: IconType; shortcut: string; code: string; hint: string};

// Which way each drive key points while held, by its place on the keyboard (1 is forward or left)
const DRIVE_KEYS: Record<string, WheelDrive> = {
    KeyW : {forward:  1, left:  0},
    KeyS : {forward: -1, left:  0},
    KeyA : {forward:  0, left:  1},
    KeyD : {forward:  0, left: -1},
};

// The wheels held still, and the drive keys' once-per-press keys (none)
const NO_DRIVE     : WheelDrive                 = {forward: 0, left: 0};
const DRIVE_PRESSES: Record<string, () => void> = {};

// Step pad, row by row: forward, the two turns beside Stop, and backward (null cells stay empty)
const WHEEL_PAD: (WheelButton | "stop" | null)[] = [
    null,
    {direction: "forward",    label: "Forward",  icon: LuArrowUp,   shortcut: "W", code: "KeyW", hint: `One slow step forward, about ${WHEEL_STEP_CM} cm (hold W to keep driving)` },
    null,
    {direction: "turn_left",  label: "Left",     icon: LuRotateCcw, shortcut: "A", code: "KeyA", hint: `Turn left in place, about ${WHEEL_TURN_DEG}° (hold A to keep turning)`      },
    "stop",
    {direction: "turn_right", label: "Right",    icon: LuRotateCw,  shortcut: "D", code: "KeyD", hint: `Turn right in place, about ${WHEEL_TURN_DEG}° (hold D to keep turning)`     },
    null,
    {direction: "backward",   label: "Backward", icon: LuArrowDown, shortcut: "S", code: "KeyS", hint: `One slow step backward, about ${WHEEL_STEP_CM} cm (hold S to keep driving)`},
    null,
];


// ================================================================================
// Wheel Controls
// ================================================================================
// Forward, Backward, the two turns, Stop, and W A S D, with Buddy's last answer, beside the area map
export default function WheelControls({tone, disabled, keys, robotState, body, path, command, onStep, onDrive, onStop}: {
    // Look and state
    tone       : "light" | "dark";                      // Light in Robot Controls, dark in the camera's column (the max display mode)
    disabled   : boolean;                               // No command can go out (the viewer socket or Video is off)
    keys       : boolean;                               // The keyboard is switched on (only while commands can go out)
    robotState : RobotState | null;                     // Buddy's newest state (null before the first; an older robot build reports no wheels)
    body       : Record<string, unknown> | undefined;   // Newest body reading's fields, for the light pad's map (undefined before the first)
    path       : DrivenPath | null;                     // Where Buddy is and the way it came, for the light pad's map (null when it does not say)

    // Commands
    command : CommandState;                          // The step waiting for its ack, and Buddy's answer to the last step, drive, or stop
    onStep  : (direction: WheelDirection) => void;   // Send one step
    onDrive : SendHeld<WheelDrive>;                  // Send one drive command
    onStop  : () => void;                            // Stop the wheels now
}): ReactElement {
    // A step can go out only while the wheels are unlocked and still; Stop needs only the socket
    const {pending, last} = command;
    const wheels          = wheelStatus(robotState);
    const cannotStep      = disabled || (pending !== null) || (wheels !== "unlocked");

    // The drive keys work while the keyboard is on and the wheels are unlocked, moving or not
    // (Buddy refuses a drive during a step)
    const canDrive                      = keys && ((wheels === "unlocked") || (wheels === "moving"));
    const {way: drive, stages, release} = useHeldKeys(canDrive, DRIVE_KEYS, NO_DRIVE, DRIVE_PRESSES, command, DRIVE_LABEL, onDrive);

    // Stop lets go of the keys too, so a key still held does not start Buddy again
    const cells = WHEEL_PAD.map((button: WheelButton | "stop" | null): PadCell | null => {
        if (button === null)   return null;
        if (button === "stop") return {id: "stop", label: "Stop", icon: null, hint: "Stop the wheels now", disabled, onPress: (): void => { release(); onStop(); }};
        return {id: button.direction, label: button.label, icon: button.icon, shortcut: {key: button.shortcut, live: canDrive}, stage: stages[button.code] ?? null, hint: button.hint, disabled: cannotStep, onPress: (): void => onStep(button.direction)};
    });

    // Why the last step or drive ended early (null when it finished, or before any)
    const cutShort = robotState?.wheels?.last_stop ?? null;

    // The line under the pad: why no step can go out, else what came of the last press
    let status: PadStatus;
    if      (wheels === "unknown")       status = {tone: "idle",    what: null,        text: "Waiting for Buddy's state"            };
    else if (wheels === "unsupported")   status = {tone: "idle",    what: null,        text: "This robot build has no wheel control"};
    else if (pending !== null)           status = {tone: "sending", what: pending,     text: "sending…"                             };
    else if (wheels === "locked")        status = {tone: "locked",  what: null,        text: "Locked. Tap Wheels on Buddy's screen."};
    else if (isMoving(drive))            status = {tone: "ok",      what: DRIVE_LABEL, text: wayText(drive)                         };
    else if (last === null)              status = {tone: "idle",    what: null,        text: "No move yet"                          };
    else if (!last.ok)                   status = {tone: "refused", what: last.label,  text: formatValue(last.message)              };
    else if (last.label === "stop")      status = {tone: "ok",      what: last.label,  text: "stopped"                              };
    else if (cutShort !== null)          status = {tone: "warning", what: last.label,  text: `cut short: ${cutShort}`               };
    else if (last.label === DRIVE_LABEL) status = {tone: "ok",      what: last.label,  text: "stopped"                              };
    else                                 status = {tone: "ok",      what: last.label,  text: "started"                              };

    // A turn's label reads "turn left" in the line, not `turn_left`
    if (status.what !== null) status = {...status, what: status.what.replace("_", " ")};

    // Dark: the pad alone (the camera's column above it has the area map)
    const pad = <ControlPad tone={tone} title="Wheels" tag={canDrive ? "hold keys to drive" : null} cells={cells} command={command} status={status} />;
    if (tone === "dark") return pad;

    // Light: the map sits left of the pad (under it where the half is too narrow, as the wrap runs up)
    return (
        <div className="min-w-0 flex flex-wrap-reverse items-center justify-center gap-x-6 gap-y-3">
            <AreaMap body={body} path={path} tone="light" />
            {pad}
        </div>
    );
}


// The way a drive goes, in words ("forward and left")
function wayText(drive: WheelDrive): string {
    const words: string[] = [];
    if (drive.forward !== 0) words.push((drive.forward > 0) ? "forward" : "backward");
    if (drive.left    !== 0) words.push((drive.left    > 0) ? "left"    : "right"   );
    return words.join(" and ");
}

// Read the wheels' status from Buddy's newest state
export function wheelStatus(robotState: RobotState | null): WheelStatus {
    if (robotState === null)             return "unknown";
    if (robotState.wheels === undefined) return "unsupported";
    if (robotState.wheels.moving)        return "moving";
    return robotState.wheels.unlocked ? "unlocked" : "locked";
}
