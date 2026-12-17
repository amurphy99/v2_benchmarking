/* Where Buddy is and the way it came, from the position in each camera image.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/drivenPath`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Buddy adds up its wheel movements since the app started, and puts the sum in
every image's header. A robot build older than that sends none, and there is no
path then.

The path object is replaced only when Buddy has moved, so what draws it is left
alone while Buddy stands still.

*/

// From this project
import type { RobotPose } from "./mediaFrames";

// Smallest change that counts as a move
const MOVED_M   = 0.005;
const MOVED_DEG = 0.5;

// Distance between two points kept, and how many (10 m of driving)
const POINT_GAP_M = 0.02;
const POINTS_KEPT = 500;

// A spot on the floor, in meters ahead and to the left of where the app started
export type FloorPoint = {x_m: number; y_m: number};

// Buddy's position, and the spots it came through (oldest first)
export type DrivenPath = {now: RobotPose; points: FloorPoint[]};


// --------------------------------------------------------------------------------
// Path
// --------------------------------------------------------------------------------
// Add the newest position (the same path comes back when Buddy has not moved)
export function extendPath(path: DrivenPath | null, pose: RobotPose): DrivenPath {
    if (path === null) return {now: pose, points: [pose]};
    if ((distanceM(path.now, pose) < MOVED_M) && (Math.abs(path.now.heading_deg - pose.heading_deg) < MOVED_DEG)) return path;

    const last = path.points[path.points.length - 1];
    return {now: pose, points: (distanceM(last, pose) < POINT_GAP_M) ? path.points : [...path.points, pose].slice(-POINTS_KEPT)};
}

// A spot as Buddy sees it: meters ahead of it, and meters to its left
export function fromBuddy(pose: RobotPose, point: FloorPoint): {aheadM: number; leftM: number} {
    const heading = pose.heading_deg * Math.PI / 180;
    const x       = point.x_m - pose.x_m;
    const y       = point.y_m - pose.y_m;
    return {aheadM: (x * Math.cos(heading)) + (y * Math.sin(heading)), leftM: (y * Math.cos(heading)) - (x * Math.sin(heading))};
}

// How far apart two spots are
function distanceM(from: FloorPoint, to: FloorPoint): number {
    return Math.hypot(to.x_m - from.x_m, to.y_m - from.y_m);
}
