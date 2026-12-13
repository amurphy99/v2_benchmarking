/* The prop preview page's boxes and the looks to start from.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/utils/propPresets`

The avatar's box on the chat page comes in three shapes, by what sits beside
it: nothing in a conversation, a planning chat's card, or the Map Task's map.
A prop has to work in all three (the hologram screens are sized to the room
beside the avatar), so the page can show the avatar in each.

A preset is a place to start from: it changes where a prop sits and leaves the
rest of its look as it is. There are only a few of each, for the places the
sliders would take longest to reach.

*/
import type { LookProp            } from "@/pages/avatar_demo/utils/robotPropLookSettings";
import type { RobotHologramLook   } from "@/pages/common/avatar/robot/props/hologramLook";
import      { ROBOT_HOLOGRAM_LOOK } from "@/pages/common/avatar/robot/props/hologramLook";
import type { RobotLaptopLook     } from "@/pages/common/avatar/robot/props/laptopLook";
import      { ROBOT_LAPTOP_LOOK   } from "@/pages/common/avatar/robot/props/laptopLook";
import type { RobotPropLooks      } from "@/pages/common/avatar/robot/props/robotPropLooks";


// --------------------------------------------------------------------------------
// The Avatar's Box
// --------------------------------------------------------------------------------
// One of the chat page's shapes for the avatar's box
export type PreviewBox = "wide" | "medium" | "narrow";

// Each shape as the chat page draws it in a 1440 x 900 window, in pixels (only the proportions matter here)
export const PREVIEW_BOXES: Record<PreviewBox, {label: string; width: number; height: number}> = {
    wide   : {label: "Conversation", width: 1_150, height: 504},   // Nothing beside it
    medium : {label: "Planning",     width: 740,   height: 504},   // The planning card beside it
    narrow : {label: "Map Task",     width: 546,   height: 504},   // The map beside it
};

// Each box's name, in the order the page offers them
export const PREVIEW_BOX_OPTIONS: [PreviewBox, string][] = [["wide", PREVIEW_BOXES.wide.label], ["medium", PREVIEW_BOXES.medium.label], ["narrow", PREVIEW_BOXES.narrow.label]];


// --------------------------------------------------------------------------------
// Presets
// --------------------------------------------------------------------------------
// A place to start from: its button, and the looks with it applied
export type LookPreset = {name: string; apply: (looks: RobotPropLooks) => RobotPropLooks};

// How far a preset moves the hologram screens out or in, in face units
const PREVIEW_HOLOGRAM_SHIFT = 16;

// The laptop back where the Robot keeps it, with part of its place changed
function laptopPlace(name: string, change: Partial<RobotLaptopLook>): LookPreset {
    const {x, hingeY, yawDeg, pitchDeg} = ROBOT_LAPTOP_LOOK;
    return {name, apply: (looks: RobotPropLooks): RobotPropLooks => ({...looks, laptop: {...looks.laptop, x, hingeY, yawDeg, pitchDeg, ...change}})};
}

// The screens back where the Robot keeps them, with part of their place changed
function hologramPlace(name: string, change: Partial<RobotHologramLook>): LookPreset {
    const {angleDeg, y, behind, adjust} = ROBOT_HOLOGRAM_LOOK;
    return {name, apply: (looks: RobotPropLooks): RobotPropLooks => ({...looks, hologram: {...looks.hologram, angleDeg, y, behind, adjust, ...change}})};
}

// Each prop's presets, the Robot's own place first
export const PREVIEW_LOOK_PRESETS: Record<LookProp, LookPreset[]> = {
    laptop : [
        laptopPlace("To the side (its own)",      {}),
        laptopPlace("In the middle",              {x: 12}),
        laptopPlace("Straight on, in the middle", {yawDeg: 0, pitchDeg: 14, x: 0, hingeY: 114}),
        laptopPlace("Mirrored, on the left",      {yawDeg: -ROBOT_LAPTOP_LOOK.yawDeg, x: -ROBOT_LAPTOP_LOOK.x}),
    ],
    hologram : [
        hologramPlace("Close (its own)", {}),
        hologramPlace("Further apart",   {adjust: {w: 0, h: 0, gap:  PREVIEW_HOLOGRAM_SHIFT}}),
        hologramPlace("Closer, behind",  {adjust: {w: 0, h: 0, gap: -PREVIEW_HOLOGRAM_SHIFT}, behind: true}),
        hologramPlace("Angled more",     {angleDeg: 50}),
    ],
};
