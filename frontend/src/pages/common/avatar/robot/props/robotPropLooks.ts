/* The looks of the Robot's props, and how a page changes them.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/robot/props/robotPropLooks`

Everything about the Robot's laptop and hologram screens that could be
otherwise: how each is drawn and placed (`laptopLook`, `hologramLook`), and how
the avatar looks at one (how far its head turns and leans, how far past the
head its eyes go, and what the eyes do once there).

`RobotAvatar` reads the looks from `RobotPropLooksContext`. Nothing in a chat
provides one, so a chat's Robot always has `ROBOT_PROP_LOOKS`. The avatar demo
pages provide the looks set on the prop preview page
(`pages/avatar_demo/prop_preview/`), where a new look is tried out before it
replaces a constant here.

*/
import { createContext } from "react";

// From this project
import type { RobotHologramLook   } from "./hologramLook";
import      { ROBOT_HOLOGRAM_LOOK } from "./hologramLook";
import type { RobotLaptopLook     } from "./laptopLook";
import      { ROBOT_LAPTOP_LOOK   } from "./laptopLook";

// What the eyes do on a prop when a plan's look at it names no other: read it line by line, hop around it, or rest
// on its middle
export type RobotPropEyes = "read" | "hop" | "still";

// How the avatar looks at a prop
export type RobotPropGaze = {
    head     : number;          // Share of a full turn the head makes toward it (a plan's look may say its own)
    leanDeg  : number;          // Lean toward its side at that share, for a prop a full turn to the side
    eyes     : number;          // How far past the head the eyes rest, as a share of the way it faces
    laptop   : RobotPropEyes;   // The eyes on the laptop's screen
    hologram : RobotPropEyes;   // ...and on a hologram screen
};

// Every look
export type RobotPropLooks = {laptop: RobotLaptopLook; hologram: RobotHologramLook; gaze: RobotPropGaze};

// The Robot's own: most of a full turn with a slight lean, the laptop read and the screens hopped around
export const ROBOT_PROP_GAZE: RobotPropGaze = {head: 0.85, leanDeg: 4, eyes: 0.4, laptop: "read", hologram: "hop"};

// The looks a chat's Robot has
export const ROBOT_PROP_LOOKS: RobotPropLooks = {laptop: ROBOT_LAPTOP_LOOK, hologram: ROBOT_HOLOGRAM_LOOK, gaze: ROBOT_PROP_GAZE};

// The looks of the Robot drawn inside a provider (a page that tries out other looks)
export const RobotPropLooksContext = createContext<RobotPropLooks>(ROBOT_PROP_LOOKS);
