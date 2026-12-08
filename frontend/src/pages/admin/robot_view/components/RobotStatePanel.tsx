/* Robot connection details: sockets, input mode, last error, and raw state.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/RobotStatePanel`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Built for informal testing on the robot. It sits at the bottom of the Telemetry
tab, closed until it is needed. Its rows say which part of the setup a failure
points to: this page's socket, the robot's media socket, or the chat's input
mode. The full state Buddy sent is below them as raw JSON. The head's pose, the
wheels, and the camera numbers have their own places on the page.

*/
import type { ReactElement } from "react";

// From this project
import type { MediaSession, RobotState } from "../mediaFrames";
import      { formatValue              } from "../mediaFrames";

// Input mode the primary chat socket reported (null until the robot's probe)
export type InputModeState = {
    mode     : string;
    revision : number;
};


// ================================================================================
// Robot State Panel
// ================================================================================
// Connection rows and the raw state, folded away under one line
export default function RobotStatePanel({connected, session, robotState, inputMode}: {
    connected  : boolean;                  // Viewer socket is open
    session    : MediaSession;             // Robot media socket's lifecycle
    robotState : RobotState     | null;    // State from Buddy's newest ack (null until the first heartbeat)
    inputMode  : InputModeState | null;    // From the primary chat socket's control state
}): ReactElement {
    const rows: [string, string][] = [
        ["Viewer socket",             connected ? "open" : "closed"                                                               ],
        ["Robot media",               session.status                                                                              ],
        ["Media session",             formatValue(session.media_session_id)                                                       ],
        ["Input mode",                (inputMode !== null) ? `${inputMode.mode} (revision ${inputMode.revision})` : "not reported yet"],
        ["Last dropped-frame reason", formatValue(robotState?.last_error)                                                         ],
    ];

    return (
        <details className="rounded-lg border border-admin-border bg-admin-muted2 px-3 py-2 text-xs">
            <summary className="cursor-pointer font-semibold text-admin-subtext">Connection details and raw state</summary>

            {/* Which part of the setup is up */}
            <div className="mt-2">
                {rows.map(([label, value]: [string, string]): ReactElement => (
                    <div key={label} className="flex items-baseline justify-between gap-3 py-0.5">
                        <span className="shrink-0 text-admin-subtext">{label}</span>
                        <span className="text-admin-text font-mono text-right break-all">{value}</span>
                    </div>
                ))}
            </div>

            {/* Raw JSON the robot sent */}
            <pre className="m-0 mt-2 whitespace-pre-wrap break-all font-mono text-admin-text">{JSON.stringify(robotState, null, 2)}</pre>
        </details>
    );
}
