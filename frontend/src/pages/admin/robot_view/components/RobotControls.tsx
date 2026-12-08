/* The robot page's control panel: head, wheels, frame rate, and details.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/RobotControls`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
The panel runs the whole width under the camera. Head and wheels sit side by
side, so both are in view while Buddy is being moved. A footer row holds what
is needed less often: the camera's frame rate, and the folded connection
details. Commands go to Buddy's media socket, so every button needs Video on.
The panel is redrawn only when its own inputs change, not for every camera
image.

*/
import type { ReactElement } from "react";
import      { memo         } from "react";

// From this project
import type { HeadDirection, MediaSession, RobotState, WheelDirection } from "../mediaFrames";
import type { CommandStates, SendCommand                              } from "../useMediaViewer";
import        CameraControls                                            from "./CameraControls";
import        HeadControls                                              from "./HeadControls";
import type { InputModeState                                          } from "./RobotStatePanel";
import        RobotStatePanel                                           from "./RobotStatePanel";
import        WheelControls                                             from "./WheelControls";


// ================================================================================
// Robot Controls
// ================================================================================
// Head pad and wheel pad, over a footer row with the frame rate and the connection details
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
        <section className="min-h-0 flex flex-col rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden">
            <header className="shrink-0 px-3 py-2 border-b border-admin-border bg-admin-muted text-sm font-semibold text-admin-text">Robot Controls</header>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-3">
                {/* Head and wheels, side by side */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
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

                {/* Footer row: the camera's frame rate, and the connection details */}
                <div className="flex flex-wrap items-start gap-x-6 gap-y-2 border-t border-admin-border pt-2.5">
                    <div className="shrink-0 py-1">
                        <CameraControls
                            disabled = {disabled}
                            video    = {robotState?.video}
                            command  = {commands.camera}
                            onSetFps = {(fps: number): void => sendCommand("camera", "set_video_config", {fps}, `${fps} fps`)}
                        />
                    </div>
                    <div className="flex-1 min-w-[260px]">
                        <RobotStatePanel connected={connected} session={session} robotState={robotState} inputMode={inputMode} />
                    </div>
                </div>
            </div>
        </section>
    );
});
