/* Frame-rate switch for the robot's camera, in a panel's header.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/CameraControls`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
It sits in the Robot Controls header as a row of segments, and in the max
display mode, where Robot Controls is not drawn, in the camera's header as a
dropdown, which takes less of that row. Each pick sends one `set_video_config`
with that frame rate. Buddy starts every Video session at 5 frames a second and
keeps a new rate until Video turns off. The switch shows the rate Buddy says it
was asked for (the filled-in segment, or the dropdown's value), so it shows
what Buddy is doing, not what was last clicked; the dropdown shows a rate that
waits for its ack in blue. Whether Buddy and the network keep up with a rate
shows in the FPS beside the image, and in the Telemetry tab's video stream
numbers.

*/
import type { ChangeEvent, ReactElement } from "react";

// From this project
import type { RobotVideo   } from "../mediaFrames";
import type { CommandState } from "../useMediaViewer";

// Frame rates on offer (Buddy accepts 1 to 20: `MIN_FPS` and `MAX_FPS` in its `MediaSocketManager`)
const CAMERA_FPS_CHOICES = [5, 10, 15, 20];


// ================================================================================
// Camera Controls
// ================================================================================
// The segments or the dropdown, and Buddy's refusal when it gives one
export default function CameraControls({look, disabled, video, command, onSetFps}: {
    look     : "segments" | "dropdown";   // A segment per rate, or one dropdown (the camera's header)
    disabled : boolean;                   // No command can go out (the viewer socket or Video is off)
    video    : RobotVideo | undefined;    // Buddy's camera counters (undefined before its first state)
    command  : CommandState;              // The rate change waiting for its ack, and Buddy's answer to the last one
    onSetFps : (fps: number) => void;
}): ReactElement {
    const waiting = disabled || (command.pending !== null);
    const refusal = ((command.last !== null) && !command.last.ok) ? command.last.message : null;
    const refused = (refusal !== null) ? <span className="text-status-error" title={refusal}>refused</span> : null;

    // --------------------------------------------------------------------------------
    // Dropdown
    // --------------------------------------------------------------------------------
    // It shows the rate waiting for its ack, else Buddy's, else "FPS" (before Buddy's first state)
    if (look === "dropdown") {
        const asked = CAMERA_FPS_CHOICES.find((fps: number): boolean => command.pending === `${fps} fps`);
        const shown = asked ?? video?.requested_fps;
        const tone  = (asked !== undefined) ? "text-admin-accent2" : "text-admin-text";

        // The text size has a `!`, as Bootstrap's reset makes a select inherit its parent's
        return (
            <div className="flex items-center gap-2 text-xs">
                <select aria-label="Camera frame rate" title="Images Buddy's camera sends a second" disabled={waiting} value={shown ?? ""} onChange={(event: ChangeEvent<HTMLSelectElement>): void => onSetFps(Number(event.target.value))} className={`h-[26px] rounded-lg! border border-admin-border bg-admin-panel pl-2 pr-1 text-xs! leading-4! tabular-nums ${tone} ${waiting ? "cursor-not-allowed" : "cursor-pointer"} ${disabled ? "opacity-50" : ""}`}>
                    {(shown === undefined) ? <option value="" disabled hidden>FPS</option> : null}
                    {CAMERA_FPS_CHOICES.map((fps: number) => <option key={fps} value={fps}>{fps} FPS</option>)}
                </select>
                {refused}
            </div>
        );
    }

    // --------------------------------------------------------------------------------
    // Segments
    // --------------------------------------------------------------------------------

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
            <span className="text-admin-subtext">FPS</span>

            {/* The segments take their text size from this group (the Bootstrap reset makes a button inherit it) */}
            <div className={`inline-flex items-center rounded-lg border border-admin-border bg-admin-panel p-0.5 leading-4 ${disabled ? "opacity-60" : ""}`}>{CAMERA_FPS_CHOICES.map(segment)}</div>
            {refused}
        </div>
    );
}
