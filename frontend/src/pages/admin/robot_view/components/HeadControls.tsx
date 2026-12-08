/* Look buttons for the robot's head, with its pose and last answer.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/HeadControls`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Each button sends one `move_head`. Buddy turns to a fixed angle (up and down are
pitch +15° and −15°, left and right are yaw −30° and +30°, center is both 0) at
10°/s, one move at a time. The buttons wait for Buddy's ack and then show what it
said, such as "Head is busy" when an earlier move was still running. The angle
signs are not yet checked on the robot.

*/
import type { ReactElement } from "react";

// From this project
import      { btnClass                 } from "@/hooks/chat-listener/chat-controls/styles";
import type { HeadDirection, RobotHead } from "../mediaFrames";
import      { formatValue              } from "../mediaFrames";
import type { CommandState             } from "../useMediaViewer";

// Look pad, row by row (null cells stay empty)
const HEAD_PAD: (HeadDirection | null)[] = [
    null,   "up",     null,
    "left", "center", "right",
    null,   "down",   null,
];

// Button text for each direction
const HEAD_LABEL: Record<HeadDirection, string> = {
    up     : "↑ Up",
    down   : "↓ Down",
    left   : "← Left",
    right  : "Right →",
    center : "Center",
};


// ================================================================================
// Head Controls
// ================================================================================
// Five look buttons, the pose Buddy last reported, and its answer to the last move
export default function HeadControls({disabled, head, command, onMove}: {
    disabled : boolean;                 // No command can go out (the viewer socket or Video is off)
    head     : RobotHead | undefined;   // Pose and busy flag from Buddy's newest state (undefined before the first)
    command  : CommandState;            // The move waiting for its ack, and Buddy's answer to the last one
    onMove   : (direction: HeadDirection) => void;
}): ReactElement {
    const waiting = disabled || (command.pending !== null);

    // Buddy's answer to the last move (an accepted move has only started; a refusal says why)
    const last     = command.last;
    const lastMove = (last === null) ? "—" : `${last.label}: ${last.ok ? "started" : last.message}`;

    // Pose rows, read from Buddy's newest state
    const rows: [string, string][] = [
        ["Available / busy", `${formatValue(head?.available)} / ${formatValue(head?.busy   )}`],
        ["Pitch / yaw (°)",  `${formatValue(head?.pitch_deg)} / ${formatValue(head?.yaw_deg)}`],
        ["Last move",        lastMove                                                         ],
    ];

    return (
        <div className="min-w-0">
            <div className="flex items-center min-h-[26px] text-xs font-semibold uppercase tracking-wide text-admin-subtext">Head</div>

            {/* The pad, with the rows beside it (under it where the panel is narrow) */}
            <div className="mt-2 flex flex-wrap items-start gap-x-4 gap-y-2">
                {/* Look pad: up on top, then left / center / right, then down */}
                <div className="shrink-0 w-[220px] max-w-full grid grid-cols-3 gap-1.5">
                    {HEAD_PAD.map((direction: HeadDirection | null, index: number): ReactElement => (direction === null) ? <div key={index} /> : (
                        <button
                            key       = {direction}
                            type      = "button"
                            className = {`${btnClass(waiting, "secondary")} px-1! whitespace-nowrap`}
                            disabled  = {waiting}
                            onClick   = {(): void => onMove(direction)}
                        >
                            {(command.pending === direction) ? "Sending…" : HEAD_LABEL[direction]}
                        </button>
                    ))}
                </div>

                {/* Pose and the last answer */}
                <div className="flex-1 min-w-[140px] max-w-[300px]">
                    {rows.map(([label, value]: [string, string]): ReactElement => (
                        <div key={label} className="flex items-baseline justify-between gap-3 py-0.5 text-xs">
                            <span className="shrink-0 text-admin-subtext">{label}</span>
                            <span className="text-admin-text font-mono text-right">{value}</span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}
