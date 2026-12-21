/* The robot page's control panel: the wheel pad and the head pad.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/RobotControls`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
The panel runs the whole width under the camera. Its header holds what is set
once and then left alone: the camera's frame rate, and a pill that says whether
the wheels are unlocked. The wheel pad and the head pad sit side by side under
it, so both are in view while Buddy is being moved: the wheels on the left, as
W A S D sit on the left of a keyboard, and the head on the right, as the arrow
keys do, each with its map on the panel's outer edge. Commands go to Buddy's
media socket, so every button needs Video on. The panel is redrawn only when
its own inputs change, not for every camera image, though the body readings its
area map draws change with each telemetry message, five times a second, and the
path it draws with each image while Buddy moves.

In the max display mode the panel is not drawn: its pads are in the camera's
columns, and its frame rate switch is in the camera's header (`RobotConsole`).

*/
import type { ReactElement } from "react";
import      { memo         } from "react";

// From this project
import type { PillVariant                                                      } from "@/pages/admin/components/ui/Pill";
import      { Pill                                                             } from "@/pages/admin/components/ui/Pill";
import type { DrivenPath                                                       } from "../drivenPath";
import type { HeadDirection, HeadDrive, RobotState, WheelDirection, WheelDrive } from "../mediaFrames";
import type { CommandStates, SendHeld                                          } from "../useMediaViewer";
import        CameraControls                                                     from "./CameraControls";
import        HeadControls                                                       from "./HeadControls";
import type { WheelStatus                                                      } from "./WheelControls";
import      { wheelStatus                                                      } from "./WheelControls";
import        WheelControls                                                      from "./WheelControls";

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
// The frame rate and the wheels' lock in the header, over the wheel pad and the head pad
export default memo(function RobotControls({disabled, keys, robotState, body, path, commands, moveHead, stepWheels, setFps, driveWheels, driveHead, stopWheels, stopHead}: {
    // What Buddy and the sockets report
    disabled   : boolean;                               // No command can go out (the viewer socket or Video is off)
    keys       : boolean;                               // The keyboard is switched on (only while commands can go out)
    robotState : RobotState | null;                     // Buddy's newest state
    body       : Record<string, unknown> | undefined;   // Newest body reading's fields (undefined before the first)
    path       : DrivenPath | null;                     // Where Buddy is and the way it came (null when it does not say)

    // Commands
    commands    : CommandStates;                         // Each group's waiting command and last answer
    moveHead    : (direction: HeadDirection) => void;    // One head step, or straighten it
    stepWheels  : (direction: WheelDirection) => void;   // One wheel step
    setFps      : (fps: number) => void;                 // The camera's frame rate
    driveWheels : SendHeld<WheelDrive>;                  // Send one held drive key's command
    driveHead   : SendHeld<HeadDrive>;                   // Send one held arrow key's command
    stopWheels  : () => void;                            // Stop the wheels now
    stopHead    : () => void;                            // Stop the head now
}): ReactElement {
    // The wheels' lock, for the header's pill
    const pill = WHEEL_PILL[wheelStatus(robotState)];

    return (
        <section className="min-h-0 flex flex-col rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden">
            {/* Title, the camera's frame rate, and the wheels' lock */}
            <header className="shrink-0 flex items-center justify-between gap-3 px-3 py-1.5 border-b border-admin-border bg-admin-muted flex-wrap">
                <div className="text-sm font-semibold text-admin-text">Robot Controls</div>
                <div className="flex items-center gap-4 flex-wrap justify-end">
                    <CameraControls look="segments" disabled={disabled} video={robotState?.video} command={commands.camera} onSetFps={setFps} />
                    <Pill dot variant={pill.variant} value={pill.text} />
                </div>
            </header>

            {/* Wheels left, head right, maps on the outer edges (one under the other where the panel is narrow) */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain grid grid-cols-1 sm:grid-cols-2 gap-y-4 px-4 pt-2.5 pb-3 sm:divide-x divide-admin-border">
                <WheelControls
                    tone       = "light"
                    disabled   = {disabled}
                    keys       = {keys}
                    robotState = {robotState}
                    body       = {body}
                    path       = {path}
                    command    = {commands.wheels}
                    onStep     = {stepWheels}
                    onDrive    = {driveWheels}
                    onStop     = {stopWheels}
                />
                <HeadControls
                    tone     = "light"
                    disabled = {disabled}
                    keys     = {keys}
                    head     = {robotState?.head}
                    command  = {commands.head}
                    onMove   = {moveHead}
                    onLook   = {driveHead}
                    onStop   = {stopHead}
                />
            </div>
        </section>
    );
});
