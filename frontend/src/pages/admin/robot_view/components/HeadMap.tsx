/* Map of where Buddy's head points, with one dot per 15° step.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/HeadMap`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Display only. The box is the head's whole range drawn to scale, 90° left to 90°
right and 45° up to 35° down, so a step looks the same size either way. A faint
dot marks each position the look buttons can reach, a cross marks straight
ahead, and a blue dot shows where the head points in Buddy's newest state. The
line under it says where in steps ("1 right · 2 up") and in degrees. Left is
Buddy's own left, as in the camera image; which way the yaw sign turns is not
yet checked on the robot.

*/
import type { ReactElement } from "react";

// From this project
import type { RobotHead } from "../mediaFrames";

// The head's step and range, up and right positive (copied from `HeadMotors` in the BuddyRobot app)
const HEAD_STEP_DEG       =  15;  // One press of a look button
const HEAD_PITCH_UP_DEG   =  45;  // Highest pitch
const HEAD_PITCH_DOWN_DEG = -35;  // Lowest pitch
const HEAD_YAW_SIDE_DEG   =  90;  // Furthest yaw each way

// Drawing scale (one step is 12 px), and the margin between the box's edge and the range
const HEAD_MAP_PX_PER_DEG = 0.8;
const HEAD_MAP_INSET_PX   = 8;

// Colors on a white panel and on the black camera panel
const HEAD_MAP_TONES = {
    light : {box: "border-admin-border bg-admin-muted2", grid: "bg-admin-subtext/35", cross: "bg-admin-borderStrong", dot: "bg-admin-accent ring-white", steps: "text-admin-text", degrees: "text-admin-subtext"},
    dark  : {box: "border-white/15 bg-white/5",          grid: "bg-white/30",         cross: "bg-white/15",           dot: "bg-blue-400 ring-black/60",  steps: "text-white",      degrees: "text-white/50"     },
} as const;

// One axis of the head's position, in steps and in degrees
type AxisWords = {steps: string; degrees: string};


// --------------------------------------------------------------------------------
// Positions and Words
// --------------------------------------------------------------------------------
// Every step position from `low` to `high` degrees
function stepPositions(low: number, high: number): number[] {
    const first = Math.ceil (low  / HEAD_STEP_DEG);
    const last  = Math.floor(high / HEAD_STEP_DEG);
    return Array.from({length: last - first + 1}, (_: unknown, index: number): number => (first + index) * HEAD_STEP_DEG);
}

// Where a pair of head angles sits in the box, in px from its top-left corner
function boxPoint(yawDeg: number, pitchDeg: number): {left: number; top: number} {
    return {
        left : HEAD_MAP_INSET_PX + ((yawDeg + HEAD_YAW_SIDE_DEG) * HEAD_MAP_PX_PER_DEG),
        top  : HEAD_MAP_INSET_PX + ((HEAD_PITCH_UP_DEG - pitchDeg) * HEAD_MAP_PX_PER_DEG),
    };
}

// One axis in words, such as "2 right" and "30°" (null within half a step of straight)
function axisWords(angleDeg: number, negative: string, positive: string): AxisWords | null {
    const steps = Math.round(angleDeg / HEAD_STEP_DEG);
    if (steps === 0) return null;
    return {steps: `${Math.abs(steps)} ${(steps > 0) ? positive : negative}`, degrees: `${Math.abs(Math.round(angleDeg))}°`};
}

// The positions the look buttons can reach, across and up
const YAW_STEPS   = stepPositions(-HEAD_YAW_SIDE_DEG,  HEAD_YAW_SIDE_DEG);
const PITCH_STEPS = stepPositions(HEAD_PITCH_DOWN_DEG, HEAD_PITCH_UP_DEG);

// The box: the range to scale, with the inset on every side
const HEAD_MAP_WIDTH_PX  = (2 * HEAD_YAW_SIDE_DEG * HEAD_MAP_PX_PER_DEG)                  + (2 * HEAD_MAP_INSET_PX);
const HEAD_MAP_HEIGHT_PX = ((HEAD_PITCH_UP_DEG - HEAD_PITCH_DOWN_DEG) * HEAD_MAP_PX_PER_DEG) + (2 * HEAD_MAP_INSET_PX);


// ================================================================================
// Head Map
// ================================================================================
// Draw the head's range and step positions, mark where it points, and say where in words
export default function HeadMap({head, tone}: {
    head : RobotHead | undefined;   // Angles from Buddy's newest state (undefined before the first)
    tone : "light" | "dark";        // Light on a white panel, dark on the black camera panel
}): ReactElement {
    const colors = HEAD_MAP_TONES[tone];
    const center = boxPoint(0, 0);

    // Where the head points in words, across before up ("Centered" within half a step of straight)
    let steps   = "—";
    let degrees = "";
    if (head !== undefined) {
        const axes = [axisWords(head.yaw_deg, "left", "right"), axisWords(head.pitch_deg, "down", "up")].filter((axis: AxisWords | null): axis is AxisWords => axis !== null);
        steps   = (axes.length > 0) ? axes.map((axis: AxisWords): string => axis.steps).join(" · ") : "Centered";
        degrees = axes.map((axis: AxisWords): string => axis.degrees).join(" · ");
    }

    return (
        <div className="flex shrink-0 flex-col items-center gap-1" title="Where Buddy's head points. Each faint dot is one 15° step, and the cross is straight ahead.">
            {/* The range to scale, crossed at straight ahead */}
            <div className={`relative rounded-lg border ${colors.box}`} style={{width: HEAD_MAP_WIDTH_PX, height: HEAD_MAP_HEIGHT_PX}}>
                <div className={`absolute top-0 h-full w-px ${colors.cross}`} style={{left: center.left}} />
                <div className={`absolute left-0 h-px w-full ${colors.cross}`} style={{top:  center.top }} />

                {/* One faint dot per step position */}
                {PITCH_STEPS.flatMap((pitch: number): ReactElement[] => YAW_STEPS.map((yaw: number): ReactElement => (
                    <span key={`${yaw},${pitch}`} className={`absolute h-[3px] w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full ${colors.grid}`} style={boxPoint(yaw, pitch)} />
                )))}

                {/* Where the head points now (it glides between the once-a-second states) */}
                {(head !== undefined) ? (
                    <span className={`absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 transition-[left,top] duration-700 ${colors.dot}`} style={boxPoint(head.yaw_deg, head.pitch_deg)} />
                ) : null}
            </div>

            {/* Steps from straight, then the same in degrees */}
            <div className="flex items-baseline gap-2 whitespace-nowrap tabular-nums">
                <span className={`text-[12px] font-semibold ${colors.steps}`}>{steps}</span>
                {(degrees !== "") ? <span className={`text-[11px] ${colors.degrees}`}>{degrees}</span> : null}
            </div>
        </div>
    );
}
