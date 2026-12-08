/* Frame-rate switch for the robot's camera, in the Robot Controls header.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/CameraControls`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Each segment sends one `set_video_config` with that frame rate. Buddy starts
every Video session at 5 frames a second and keeps a new rate until Video turns
off. The segment for the rate Buddy says it was asked for is filled in, so the
switch shows what Buddy is doing, not what was last clicked. Whether Buddy and
the network keep up with a rate shows in the FPS beside the image, and in the
Telemetry tab's video stream numbers.

*/
import type { ReactElement } from "react";

// From this project
import type { RobotVideo   } from "../mediaFrames";
import type { CommandState } from "../useMediaViewer";

// Frame rates on offer (Buddy accepts 1 to 20: `MIN_FPS` and `MAX_FPS` in its `MediaSocketManager`)
const CAMERA_FPS_CHOICES = [5, 10, 15, 20];


// ================================================================================
// Camera Controls
// ================================================================================
// One segment per frame rate, and Buddy's refusal when it gives one
export default function CameraControls({disabled, video, command, onSetFps}: {
    disabled : boolean;                  // No command can go out (the viewer socket or Video is off)
    video    : RobotVideo | undefined;   // Buddy's camera counters (undefined before its first state)
    command  : CommandState;             // The rate change waiting for its ack, and Buddy's answer to the last one
    onSetFps : (fps: number) => void;
}): ReactElement {
    const waiting = disabled || (command.pending !== null);
    const refusal = ((command.last !== null) && !command.last.ok) ? command.last.message : null;

    // One segment: filled in for Buddy's rate, tinted while its change waits for the ack
    const segment = (fps: number): ReactElement => {
        let look: string;
        if      (video?.requested_fps ===    fps      ) { look = "bg-admin-accent font-semibold text-white shadow-sm";           }
        else if (command.pending      === `${fps} fps`) { look = "bg-admin-accentSoft text-admin-accent2";                       }
        else                                            { look = `text-admin-subtext ${waiting ? "" : "hover:text-admin-text"}`; }

        return (
            <button key={fps} type="button" className={`rounded-md! px-2.5 py-0.5 tabular-nums transition-colors ${look} ${waiting ? "cursor-not-allowed" : ""}`} disabled={waiting} onClick={(): void => onSetFps(fps)}>
                {fps}
            </button>
        );
    };

    return (
        <div className="flex items-center gap-2 text-xs">
            <span className="text-admin-subtext">Camera FPS</span>

            {/* The segments take their text size from this group (the Bootstrap reset makes a button inherit it) */}
            <div className={`inline-flex items-center rounded-lg border border-admin-border bg-admin-panel p-0.5 leading-4 ${disabled ? "opacity-60" : ""}`}>{CAMERA_FPS_CHOICES.map(segment)}</div>
            {(refusal !== null) ? <span className="text-status-error" title={refusal}>refused</span> : null}
        </div>
    );
}
