/* Step and stop buttons for the robot's wheels, with the lock and last answer.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/WheelControls`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Forward, Backward, and the two turn buttons each send one `move_wheels`, and
Buddy takes one short, slow step, straight or turning in place, then stops by
itself. Buddy refuses a step while its wheels are locked, while one is running,
or when a distance or ledge sensor blocks it, and its answer says which. The
wheels can only be unlocked on Buddy's own screen, by whoever is standing
beside it; this page cannot unlock them. Stop sends `stop_wheels` at once,
whatever else is waiting.

*/
import type { ReactElement } from "react";

// From this project
import      { btnClass                   } from "@/hooks/chat-listener/chat-controls/styles";
import type { PillVariant                } from "@/pages/admin/components/ui/Pill";
import      { Pill                       } from "@/pages/admin/components/ui/Pill";
import type { RobotState, WheelDirection } from "../mediaFrames";
import type { CommandState               } from "../useMediaViewer";

// Size of one step (`STEP_DISTANCE_M` and `TURN_ANGLE_DEG` in the robot app's `WheelMotors`)
const WHEEL_STEP_CM  = 10;
const WHEEL_TURN_DEG = 15;

// The wheels' state in a word, its pill color, and what to do next
type WheelStatus = {variant: PillVariant; text: string; hint: string};


// ================================================================================
// Wheel Controls
// ================================================================================
// Forward, Backward, the two turns, and Stop, with the wheels' lock and Buddy's answer to the last step
export default function WheelControls({disabled, robotState, command, onStep, onStop}: {
    disabled   : boolean;             // No command can go out (the viewer socket or Video is off)
    robotState : RobotState | null;   // Buddy's newest state (null before the first; an older robot build reports no wheels)
    command    : CommandState;        // The step waiting for its ack, and Buddy's answer to the last one
    onStep     : (direction: WheelDirection) => void;
    onStop     : () => void;
}): ReactElement {
    const wheels = robotState?.wheels;

    // What the wheels are doing, and what to do about it
    let status: WheelStatus;
    if      (robotState === null)  status = {variant: "offline", text: "no state yet",  hint: "Waiting for Buddy's state."                                        };
    else if (wheels === undefined) status = {variant: "offline", text: "not supported", hint: "This robot build has no wheel control."                            };
    else if (wheels.moving)        status = {variant: "accent",  text: "moving",        hint: "Buddy is taking a step."                                           };
    else if (!wheels.unlocked)     status = {variant: "paused",  text: "locked",        hint: "Locked. Tap the Wheels button on Buddy's screen to unlock them."   };
    else                           status = {variant: "live",    text: "unlocked",      hint: `Each press is one slow step: about ${WHEEL_STEP_CM} cm, or a turn of about ${WHEEL_TURN_DEG}°.`};

    // A step can go out only while the wheels are unlocked and still
    const cannotStep = disabled || (command.pending !== null) || (wheels === undefined) || !wheels.unlocked || wheels.moving;

    // Buddy's answer to the last step or stop, and why the last step ended early
    const last     = command.last;
    const lastMove = (last === null) ? "—" : `${last.label.replace("_", " ")}: ${last.ok ? ((last.label === "stop") ? "stopped" : "started") : last.message}`;
    const rows: [string, string][] = [
        ["Last move",    lastMove                                                                        ],
        ["Cut short by", ((wheels !== undefined) && (wheels.last_stop !== null)) ? wheels.last_stop : "—"],
    ];

    // One step button, full width for a straight step and a third for a turn
    const stepButton = (direction: WheelDirection, label: string, wide: boolean): ReactElement => (
        <button type="button" className={`${btnClass(cannotStep, "secondary")} px-1! whitespace-nowrap ${wide ? "col-span-3" : ""}`} disabled={cannotStep} onClick={(): void => onStep(direction)}>
            {(command.pending === direction) ? "Sending…" : label}
        </button>
    );

    return (
        <div className="min-w-0">
            <div className="flex items-center justify-between gap-2 min-h-[26px]">
                <div className="text-xs font-semibold uppercase tracking-wide text-admin-subtext">Wheels</div>
                <Pill dot variant={status.variant} value={status.text} />
            </div>

            {/* The pad, with the hint and rows beside it (under it where the panel is narrow) */}
            <div className="mt-2 flex flex-wrap items-start gap-x-4 gap-y-2">
                {/* Step pad: forward on top, the two turns beside Stop, backward below */}
                <div className="shrink-0 w-[220px] max-w-full grid grid-cols-3 gap-1.5">
                    {stepButton("forward",    "↑ Forward",  true )}
                    {stepButton("turn_left",  "↺ Left",     false)}
                    <button type="button" className={`btn btn-sm btn-danger font-semibold px-1! whitespace-nowrap ${disabled ? "opacity-50 cursor-not-allowed" : ""}`} disabled={disabled} onClick={onStop}>
                        ■ Stop
                    </button>
                    {stepButton("turn_right", "Right ↻",    false)}
                    {stepButton("backward",   "↓ Backward", true )}
                </div>

                {/* What to do next, the last answer, and why the last step ended early */}
                <div className="flex-1 min-w-[140px] max-w-[300px]">
                    <p className="m-0 text-[11px] leading-snug text-admin-subtext">{status.hint}</p>
                    <div className="mt-1">
                        {rows.map(([label, value]: [string, string]): ReactElement => (
                            <div key={label} className="flex items-baseline justify-between gap-3 py-0.5 text-xs">
                                <span className="shrink-0 text-admin-subtext">{label}</span>
                                <span className="text-admin-text font-mono text-right">{value}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
