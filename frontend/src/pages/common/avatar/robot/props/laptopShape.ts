/* The Robot's laptop, flattened onto the screen: its hinge and its planes.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/robot/props/laptopShape`

The laptop is a small 3D model: a deck lying flat and a lid hinged to its far
edge. It is turned about its upright axis, looked down on, and then drawn with
depth dropped, so one set of numbers gives every view from straight on to
turned far enough for the keyboard and a typing hand to show beside the lid.

Each flat part is drawn in its own plane's coordinates and placed with a matrix
(`planeMatrix`), so its rounded corners, keys, and logo foreshorten with it.

*/
import      { smoothstep      } from "@/pages/common/avatar/smiley/actions/faceMotions";
import type { Point           } from "@/pages/common/avatar/smiley/render_2d/faceDrawing2D";
import type { RobotLaptopLook } from "./laptopLook";

// How far below its place it waits while put away (below the frame), and the lid's angle when shut (a little open,
// so it never lies exactly flat)
const ROBOT_LAPTOP_AWAY_DROP = 150;
const ROBOT_LAPTOP_SHUT_DEG  = 3;

// The keyboard: its rows and columns, and the well they sit in (left edge and width as shares of the laptop's width,
// top edge and height as shares of the deck's depth)
export const ROBOT_LAPTOP_KEY_ROWS = 4;
export const ROBOT_LAPTOP_KEY_COLS = 12;
export const ROBOT_LAPTOP_WELL     = {x: -0.44, w: 0.88, y: 0.12, h: 0.52};

// Where each hand rests on the keys: out from the middle (as a share of the width)
export const ROBOT_LAPTOP_HAND_OUT = 0.26;


// --------------------------------------------------------------------------------
// Laptop Shape
// --------------------------------------------------------------------------------
// Where the laptop's parts land this frame: its hinge, and the on-screen directions of its planes
export type RobotLaptopShape = {
    origin : Point;   // The middle of the hinge
    across : Point;   // One unit along the hinge
    deck   : Point;   // One unit across the deck, hinge to front edge
    lid    : Point;   // One unit up the lid
    lidOut : Point;   // One unit out of the lid's back
    down   : Point;   // One unit straight down (the base's thickness)
};

// Flatten the laptop: turn it, look down on it, and drop depth (`held`: how far out it is; `open`: how far its lid is)
export function laptopShape(look: RobotLaptopLook, held: number, open: number): RobotLaptopShape {
    const yaw   = radians(look.yawDeg);
    const pitch = radians(look.pitchDeg);
    const theta = radians(ROBOT_LAPTOP_SHUT_DEG + ((look.openDeg - ROBOT_LAPTOP_SHUT_DEG) * smoothstep(open)));

    // The model's three axes on screen (x along the hinge, y up, z toward the viewer)
    const ex: Point = [ Math.cos(yaw), Math.sin(yaw) * Math.sin(pitch)];
    const ey: Point = [ 0,             -Math.cos(pitch)               ];
    const ez: Point = [-Math.sin(yaw), Math.cos(yaw) * Math.sin(pitch)];
    return {
        origin : [look.x, look.hingeY + ((1 - smoothstep(held)) * ROBOT_LAPTOP_AWAY_DROP)],
        across : ex,
        deck   : [-ez[0], -ez[1]],
        lid    : [(Math.sin(theta) * ey[0]) - (Math.cos(theta) * ez[0]), (Math.sin(theta) * ey[1]) - (Math.cos(theta) * ez[1])],
        lidOut : [(Math.cos(theta) * ey[0]) + (Math.sin(theta) * ez[0]), (Math.cos(theta) * ey[1]) + (Math.sin(theta) * ez[1])],
        down   : [0, Math.cos(pitch)],
    };
}

// The middle of the lid's back on screen (the avatar's look at its screen is aimed at it)
export function lidCenter(look: RobotLaptopLook, shape: RobotLaptopShape): Point {
    return movedPoint(shape.origin, shape.lid, look.lidH / 2);
}

// A plane's matrix: its two directions and where its origin is
export function planeMatrix(u: Point, v: Point, origin: Point): string {
    return `matrix(${u[0]} ${u[1]} ${v[0]} ${v[1]} ${origin[0]} ${origin[1]})`;
}

// A point moved along a direction
export function movedPoint(point: Point, direction: Point, amount: number): Point {
    return [point[0] + (direction[0] * amount), point[1] + (direction[1] * amount)];
}

// Degrees as radians
function radians(degrees: number): number {
    return (degrees * Math.PI) / 180;
}
