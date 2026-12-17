/* The Robot's hologram screens: how they look, and how they fit beside it.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/robot/props/hologramLook`

A screen is a see-through panel that hangs beside the avatar, turned in depth:
a tint, a brighter border, and content in the border's color (scribbled text
and image squares, `hologramContent`). `render_2d/RobotHologram2D` places the
screens and `render_2d/RobotHologramPanel2D` draws each one.

The screens are taller than wide and sit close beside the head. How much room
there is beside it depends on the shape of the avatar's box, so their size and
distance come from the room (`hologramFit`): full size in a wide box, smaller
and nearer in a narrow one, where they end up overlapping the head. A look can
add to that fit (`adjust`), which keeps following the room.

*/
// The glass, how the content moves while it is looked at, how a screen opens and closes, and the color of its light
export type RobotHologramGlass  = "console" | "glass" | "frame";
export type RobotHologramScroll = "slide" | "page" | "up";
export type RobotHologramOpen   = "scan" | "unfold" | "pop";
export type RobotHologramColor  = "blue" | "cyan" | "lilac";

// How the screens look
export type RobotHologramLook = {
    angleDeg : number;                                                  // Turn in depth (positive: the outer edges go back, as if they wrapped around the avatar)
    y        : number;                                                  // Height of their middles, in face units
    behind   : boolean;                                                 // Drawn behind the head where they overlap it (else in front)
    glass    : RobotHologramGlass;
    color    : RobotHologramColor;
    open     : RobotHologramOpen;
    scroll   : {left: RobotHologramScroll; right: RobotHologramScroll};   // Each screen's content moves its own way
    adjust   : RobotHologramFit;                                        // Added to the room's fit, in face units (zeros for the fit alone)
};

// One screen's size and distance: its width and height, and how far out its middle is, in face units
export type RobotHologramFit = {w: number; h: number; gap: number};

// One color: the bright line (border and content), the glow around it, and the tint of the glass
export type RobotHologramColors = {line: string; glow: string; tint: [number, number, number]};

// The screens as the Robot uses them: dark consoles beside it, angled back, opened and closed by a scan line. The
// right one's content moves upward and the left one's sideways (a plan says whether one opens or both)
export const ROBOT_HOLOGRAM_LOOK: RobotHologramLook = {
    angleDeg : 35,
    y        : -10,
    behind   : false,
    glass    : "console",
    color    : "blue",
    open     : "scan",
    scroll   : {left: "slide", right: "up"},
    adjust   : {w: 0, h: 0, gap: 0},
};

// Every color
export const ROBOT_HOLOGRAM_COLORS: Record<RobotHologramColor, RobotHologramColors> = {
    blue  : {line: "#a9dcff", glow: "#3f9cff", tint: [ 64, 148, 255]},
    cyan  : {line: "#b4f4ff", glow: "#22cdee", tint: [ 40, 196, 236]},
    lilac : {line: "#ddd1ff", glow: "#9c7dff", tint: [150, 122, 255]},
};

// The fit at three amounts of room beside the avatar's center line (half its box's width, in face units): the chat
// page's narrowest box (the Map Task's), its middle one (a planning chat's), and its widest
const ROBOT_HOLOGRAM_FITS: (RobotHologramFit & {room: number})[] = [
    {room: 155.4, w: 66,  h: 140, gap: 124},
    {room: 210.7, w: 90,  h: 150, gap: 158},
    {room: 327.4, w: 104, h: 156, gap: 174},
];


// --------------------------------------------------------------------------------
// Fitting the Screens
// --------------------------------------------------------------------------------
// The screens' size and distance for the room beside the avatar, with a look's adjustment added
export function hologramFit(room: number, adjust: RobotHologramFit): RobotHologramFit {
    const fit = roomFit(room);
    return {w: fit.w + adjust.w, h: fit.h + adjust.h, gap: fit.gap + adjust.gap};
}

// The fit for the room alone: between the fits on either side of it, and the narrowest or widest fit past the ends
function roomFit(room: number): RobotHologramFit {
    const fits = ROBOT_HOLOGRAM_FITS;
    if (room <= fits[0].room) return fits[0];
    for (let i = 1; i < fits.length; i++) {
        const [low, high] = [fits[i - 1], fits[i]];
        if (room > high.room) continue;
        const t = (room - low.room) / (high.room - low.room);
        return {w: low.w + ((high.w - low.w) * t), h: low.h + ((high.h - low.h) * t), gap: low.gap + ((high.gap - low.gap) * t)};
    }
    return fits[fits.length - 1];
}
