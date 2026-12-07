/* The robot page's control panel: head looks, wheel steps, and details.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/RobotControls`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Head and wheels sit side by side, so both are in view under the camera while
Buddy is being moved. Commands go to Buddy's media socket, so every button
needs Video on. The panel is redrawn only when its own inputs change, not for
every camera image.

*/
import type { ReactElement } from "react";
import      { memo         } from "react";

// From this project
import type { HeadDirection, MediaSession, RobotState, WheelDirection } from "../mediaFrames";
import type { CommandStates, SendCommand                              } from "../useMediaViewer";
import        HeadControls                                              from "./HeadControls";
import type { InputModeState                                          } from "./RobotStatePanel";
import        RobotStatePanel                                           from "./RobotStatePanel";
import        WheelControls                                             from "./WheelControls";


// ================================================================================
// Robot Controls
// ================================================================================
// Head pad, wheel pad, and the connection details, in one scrolling panel
export default memo(function RobotControls({connected, session, robotState, inputMode, commands, sendCommand, stopWheels}: {
    // What Buddy and the sockets report
    connected  : boolean;                 // Viewer socket is open
    session    : MediaSession;            // Robot media socket's lifecycle
    robotState : RobotState     | null;   // Buddy's newest state
    inputMode  : InputModeState | null;   // From the primary chat socket's control state

    // Commands
    commands    : CommandStates;   // Each group's waiting command and last answer
    sendCommand : SendCommand;     // Send one command in its group
    stopWheels  : () => void;      // Stop the wheels now
}): ReactElement {
    // Commands go to Buddy's media socket, which exists only while Video is on
    const disabled = !connected || (session.status !== "ready");

    return (
        <section className="h-full min-h-0 flex flex-col rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden">
            <header className="shrink-0 px-3 py-2 border-b border-admin-border bg-admin-muted text-sm font-semibold text-admin-text">Robot Controls</header>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-3">
                <div className="grid grid-cols-2 gap-4">
                    <HeadControls
                        disabled = {disabled}
                        head     = {robotState?.head}
                        command  = {commands.head}
                        onMove   = {(direction: HeadDirection): void => sendCommand("head", "move_head", {direction}, direction)}
                    />
                    <WheelControls
                        disabled   = {disabled}
                        robotState = {robotState}
                        command    = {commands.wheels}
                        onStep     = {(direction: WheelDirection): void => sendCommand("wheels", "move_wheels", {direction}, direction)}
                        onStop     = {stopWheels}
                    />
                </div>
                <RobotStatePanel connected={connected} session={session} robotState={robotState} inputMode={inputMode} />
            </div>
        </section>
    );
});
