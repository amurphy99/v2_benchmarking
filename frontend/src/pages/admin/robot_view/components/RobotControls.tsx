/* The robot page's control panel: the head pad and the wheel pad.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/RobotControls`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
The panel runs the whole width under the camera. Its header holds what is set
once and then left alone: the camera's frame rate, and a pill that says whether
the wheels are unlocked. The head pad and the wheel pad sit side by side under
it, so both are in view while Buddy is being moved. Commands go to Buddy's media
socket, so every button needs Video on. The panel is redrawn only when its own
inputs change, not for every camera image, though the body readings its area
map draws change with each telemetry message, five times a second, and the path
it draws with each image while Buddy moves.

*/
import type { ReactElement } from "react";
import      { memo         } from "react";

// From this project
import type { PillVariant                                                                    } from "@/pages/admin/components/ui/Pill";
import      { Pill                                                                           } from "@/pages/admin/components/ui/Pill";
import type { DrivenPath                                                                     } from "../drivenPath";
import type { HeadDirection, HeadDrive, MediaSession, RobotState, WheelDirection, WheelDrive } from "../mediaFrames";
import type { CommandStates, SendCommand, SendHeld                                           } from "../useMediaViewer";
import        CameraControls                                                                   from "./CameraControls";
import        HeadControls                                                                     from "./HeadControls";
import type { WheelStatus                                                                    } from "./WheelControls";
import      { wheelStatus                                                                    } from "./WheelControls";
import        WheelControls                                                                    from "./WheelControls";

// The header pill for each wheel status
const WHEEL_PILL: Record<WheelStatus, {variant: PillVariant; text: string}> = {
    unknown     : {variant: "offline", text: "Wheels Unknown"      },
    unsupported : {variant: "offline", text: "Wheels Not Supported"},
    moving      : {variant: "accent",  text: "Wheels Moving"       },
    locked      : {variant: "paused",  text: "Wheels Locked"       },
    unlocked    : {variant: "live",    text: "Wheels Unlocked"     },
};


// ================================================================================
// Robot Controls
// ================================================================================
// The frame rate and the wheels' lock in the header, over the head pad and the wheel pad
export default memo(function RobotControls({connected, session, robotState, body, path, commands, sendCommand, driveWheels, driveHead, stopWheels, stopHead}: {
    // What Buddy and the sockets report
    connected  : boolean;                               // Viewer socket is open
    session    : MediaSession;                          // Robot media socket's lifecycle
    robotState : RobotState | null;                     // Buddy's newest state
    body       : Record<string, unknown> | undefined;   // Newest body reading's fields (undefined before the first)
    path       : DrivenPath | null;                     // Where Buddy is and the way it came (null when it does not say)

    // Commands
    commands    : CommandStates;   // Each group's waiting command and last answer
    sendCommand : SendCommand;            // Send one command in its group
    driveWheels : SendHeld<WheelDrive>;   // Send one held drive key's command
    driveHead   : SendHeld<HeadDrive>;    // Send one held arrow key's command
    stopWheels  : () => void;             // Stop the wheels now
    stopHead    : () => void;             // Stop the head now
}): ReactElement {
    // Commands go to Buddy's media socket, which exists only while Video is on
    const disabled = !connected || (session.status !== "ready");
    const pill     = WHEEL_PILL[wheelStatus(robotState)];

    return (
        <section className="min-h-0 flex flex-col rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden">
            {/* Title, the camera's frame rate, and the wheels' lock */}
            <header className="shrink-0 flex items-center justify-between gap-3 px-3 py-1.5 border-b border-admin-border bg-admin-muted flex-wrap">
                <div className="text-sm font-semibold text-admin-text">Robot Controls</div>
                <div className="flex items-center gap-4 flex-wrap justify-end">
                    <CameraControls
                        disabled = {disabled}
                        video    = {robotState?.video}
                        command  = {commands.camera}
                        onSetFps = {(fps: number): void => sendCommand("camera", "set_video_config", {fps}, `${fps} fps`)}
                    />
                    <Pill dot variant={pill.variant} value={pill.text} />
                </div>
            </header>

            {/* Head and wheels, side by side (one under the other where the panel is narrow) */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain grid grid-cols-1 sm:grid-cols-2 gap-y-4 px-4 pt-2.5 pb-3 sm:divide-x divide-admin-border">
                <HeadControls
                    disabled = {disabled}
                    head     = {robotState?.head}
                    command  = {commands.head}
                    onMove   = {(direction: HeadDirection): void => sendCommand("head", "move_head", {direction}, direction)}
                    onLook   = {driveHead}
                    onStop   = {stopHead}
                />
                <WheelControls
                    disabled   = {disabled}
                    robotState = {robotState}
                    body       = {body}
                    path       = {path}
                    command    = {commands.wheels}
                    onStep     = {(direction: WheelDirection): void => sendCommand("wheels", "move_wheels", {direction}, direction)}
                    onDrive    = {driveWheels}
                    onStop     = {stopWheels}
                />
            </div>
        </section>
    );
});
