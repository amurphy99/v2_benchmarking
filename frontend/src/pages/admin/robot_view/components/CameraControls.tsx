/* Frame-rate buttons for the robot's camera, in Robot Controls' footer row.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/CameraControls`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Each button sends one `set_video_config` with that frame rate. Buddy starts
every Video session at 5 frames a second and keeps a new rate until Video turns
off. The button for the rate Buddy says it was asked for is highlighted, so the
row shows what Buddy is doing, not what was last clicked. Whether Buddy and the
network keep up with a rate shows in the stream numbers beside the image.

*/
import type { ReactElement } from "react";

// From this project
import      { btnClass     } from "@/hooks/chat-listener/chat-controls/styles";
import type { RobotVideo   } from "../mediaFrames";
import type { CommandState } from "../useMediaViewer";

// Frame rates on offer (Buddy accepts 1 to 20: `MIN_FPS` and `MAX_FPS` in the robot app's `MediaSocketManager`)
const CAMERA_FPS_CHOICES = [5, 10, 15, 20];


// ================================================================================
// Camera Controls
// ================================================================================
// One button per frame rate, and Buddy's refusal when it gives one
export default function CameraControls({disabled, video, command, onSetFps}: {
    disabled : boolean;                  // No command can go out (the viewer socket or Video is off)
    video    : RobotVideo | undefined;   // Buddy's camera counters (undefined before its first state)
    command  : CommandState;             // The rate change waiting for its ack, and Buddy's answer to the last one
    onSetFps : (fps: number) => void;
}): ReactElement {
    const waiting = disabled || (command.pending !== null);
    const refusal = ((command.last !== null) && !command.last.ok) ? command.last.message : null;

    return (
        <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-admin-subtext">Camera FPS</span>
            {CAMERA_FPS_CHOICES.map((fps: number): ReactElement => (
                <button
                    key       = {fps}
                    type      = "button"
                    className = {`${btnClass(waiting, (video?.requested_fps === fps) ? "primary" : "secondary")} px-2! py-0!`}
                    disabled  = {waiting}
                    onClick   = {(): void => onSetFps(fps)}
                >
                    {fps}
                </button>
            ))}
            {(refusal !== null) ? <span className="text-xs text-status-error" title={refusal}>refused</span> : null}
        </div>
    );
}
