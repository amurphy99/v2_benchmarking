/* Step and stop buttons for the robot's wheels, with the last one's answer.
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
grayed out. The map to the right of the pad (`AreaMap`) shows what the distance
and ledge sensors report around Buddy.

`wheelStatus` reads the wheels' status from Buddy's state. The pad uses it for
its buttons and its line, and `RobotControls` for the pill in its header.

*/
import type { ReactElement } from "react";
import type { IconType     } from "react-icons";
import      { LuArrowDown, LuArrowUp, LuRotateCcw, LuRotateCw } from "react-icons/lu";

// From this project
import type { RobotState, WheelDirection } from "../mediaFrames";
import      { formatValue                } from "../mediaFrames";
import type { CommandState               } from "../useMediaViewer";
import        AreaMap                      from "./AreaMap";
import type { PadCell, PadStatus         } from "./ControlPad";
import        ControlPad                   from "./ControlPad";

// Size of one step (`STEP_DISTANCE_M` and `TURN_ANGLE_DEG` in the robot app's `WheelMotors`)
const WHEEL_STEP_CM  = 10;
const WHEEL_TURN_DEG = 15;

// What the wheels are doing ("unknown" before Buddy's first state, "unsupported" from an older robot build)
export type WheelStatus = "unknown" | "unsupported" | "moving" | "locked" | "unlocked";

// One step button: its direction, the word under its icon, the icon, and its hover text
type WheelButton = {direction: WheelDirection; label: string; icon: IconType; hint: string};

// Step pad, row by row: forward, the two turns beside Stop, and backward (null cells stay empty)
const WHEEL_PAD: (WheelButton | "stop" | null)[] = [
    null,
    {direction: "forward",    label: "Forward",  icon: LuArrowUp,   hint: `One slow step forward, about ${WHEEL_STEP_CM} cm` },
    null,
    {direction: "turn_left",  label: "Left",     icon: LuRotateCcw, hint: `Turn left in place, about ${WHEEL_TURN_DEG}°`     },
    "stop",
    {direction: "turn_right", label: "Right",    icon: LuRotateCw,  hint: `Turn right in place, about ${WHEEL_TURN_DEG}°`    },
    null,
    {direction: "backward",   label: "Backward", icon: LuArrowDown, hint: `One slow step backward, about ${WHEEL_STEP_CM} cm`},
    null,
];


// ================================================================================
// Wheel Controls
// ================================================================================
// Forward, Backward, the two turns, and Stop, with Buddy's answer to the last press, beside the area map
export default function WheelControls({disabled, robotState, body, command, onStep, onStop}: {
    disabled   : boolean;                               // No command can go out (the viewer socket or Video is off)
    robotState : RobotState | null;                     // Buddy's newest state (null before the first; an older robot build reports no wheels)
    body       : Record<string, unknown> | undefined;   // Newest body reading's fields, for the map (undefined before the first)
    command    : CommandState;                          // The step waiting for its ack, and Buddy's answer to the last one
    onStep     : (direction: WheelDirection) => void;   // Send one step
    onStop     : () => void;                            // Stop the wheels now
}): ReactElement {
    // A step can go out only while the wheels are unlocked and still; Stop needs only the socket
    const {pending, last} = command;
    const wheels          = wheelStatus(robotState);
    const cannotStep      = disabled || (pending !== null) || (wheels !== "unlocked");
    const cells           = WHEEL_PAD.map((button: WheelButton | "stop" | null): PadCell | null => {
        if (button === null)   return null;
        if (button === "stop") return {id: "stop", label: "Stop", icon: null, hint: "Stop the wheels now", disabled, onPress: onStop};
        return {id: button.direction, label: button.label, icon: button.icon, hint: button.hint, disabled: cannotStep, onPress: (): void => onStep(button.direction)};
    });

    // Why the last step ended early (null when it finished, or before any step)
    const cutShort = robotState?.wheels?.last_stop ?? null;

    // The line under the pad: why no step can go out, else what came of the last press
    let status: PadStatus;
    if      (wheels === "unknown")     status = {tone: "idle",    what: null,       text: "Waiting for Buddy's state"            };
    else if (wheels === "unsupported") status = {tone: "idle",    what: null,       text: "This robot build has no wheel control"};
    else if (pending !== null)         status = {tone: "sending", what: pending,    text: "sending…"                             };
    else if (wheels === "locked")      status = {tone: "locked",  what: null,       text: "Locked. Tap Wheels on Buddy's screen."};
    else if (last === null)            status = {tone: "idle",    what: null,       text: "No move yet"                          };
    else if (!last.ok)                 status = {tone: "refused", what: last.label, text: formatValue(last.message)              };
    else if (last.label === "stop")    status = {tone: "ok",      what: last.label, text: "stopped"                              };
    else if (cutShort !== null)        status = {tone: "warning", what: last.label, text: `cut short: ${cutShort}`               };
    else                               status = {tone: "ok",      what: last.label, text: "started"                              };

    // A turn's label reads "turn left" in the line, not `turn_left`
    if (status.what !== null) status = {...status, what: status.what.replace("_", " ")};

    // The map sits right of the pad (below it where the column is too narrow for both)
    return (
        <div className="min-w-0 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
            <ControlPad title="Wheels" tag={null} cells={cells} command={command} status={status} />
            <AreaMap body={body} tone="light" />
        </div>
    );
}


// Read the wheels' status from Buddy's newest state
export function wheelStatus(robotState: RobotState | null): WheelStatus {
    if (robotState === null)             return "unknown";
    if (robotState.wheels === undefined) return "unsupported";
    if (robotState.wheels.moving)        return "moving";
    return robotState.wheels.unlocked ? "unlocked" : "locked";
}
