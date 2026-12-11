/* The robot's own colors, and how an emotion or a light changes them.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/robot/render_2d/robotColors`

The robot has two colors of its own: the silver of its shell, and one light
color for the face on its screen and its antenna tips. Change either here and
every part follows, since the shading, the glow, the hands, and the eyes are all
mixed from these two each frame.

An emotion that colors the smiley's whole face (angry, cold, sick) tints the
robot instead: its lights take the emotion's color, and its shell only a little
of it. `faceTint` says how much of the face state's `faceRgb` is such a color.

Its lights are three zones: the antenna tips, the face on the screen, and the
glow that face throws on the glass. The conversation state's light and a plan's
`light` action each put a color on some of them (`smiley/behavior/lights.ts`),
over an emotion's tint. A color name means the robot's own shade of it, in
`ROBOT_LIGHT_COLORS`. Some lights also swell: the antenna halos and the glow on
the glass each alternate between a low and a high, with the breath or with a
pulsing light's pulse while one shows (`swellBetween`).

*/
import type { LightState, LightZone     } from "@/hooks/live-chat/avatarPlanFrames";
import      { clampRange                } from "@/pages/common/avatar/smiley/actions/faceMotions";
import      { SMILEY_BREATH_AWAKE       } from "@/pages/common/avatar/smiley/behavior/breathing";
import type { LightPalette              } from "@/pages/common/avatar/smiley/behavior/lights";
import      { mixRgb                    } from "@/pages/common/avatar/smiley/render_2d/gradients2D";
import type { FaceState, PulsePoint     } from "@/pages/common/avatar/smiley/state/faceState";
import type { RGB, ZoneLight            } from "@/pages/common/avatar/smiley/state/faceState";
import      { SMILEY_BASE_FACE          } from "@/pages/common/avatar/smiley/state/faceState";

// Shell: silver, shaded like the smiley's face (the edge keeps a cool share of each red, green, and blue channel)
const ROBOT_SHELL_RGB      = [200, 206, 216] as const;
const ROBOT_SHELL_TOP_MIX  = 0.72;                         // How far the top of the shell mixes toward white
const ROBOT_SHELL_EDGE     = [0.60, 0.64, 0.71] as const;  // Channel shares kept at the edge
const ROBOT_SHELL_DEEP_RGB = [8, 12, 22] as const;         // Outline color the edge darkens toward
const ROBOT_SHELL_DEEP_MIX = 0.3;
const ROBOT_SHELL_TINT     = 0.2;                          // Share of an emotion's color the shell takes

// Lights: the face on the screen and the antenna tips (lilac)
const ROBOT_LIGHT_RGB = [192, 170, 255] as const;

// The deepest breath the lights follow, as a size change (a sleeping breath; one deeper, like a yawn's, moves them no further)
const ROBOT_BREATH_FULL = 0.03;

// The robot's shade of each color a light can name (bright enough to read as light on the dark glass);
// lilac is its own color
export const ROBOT_LIGHT_COLORS: LightPalette = {
    red    : [255,  98,  98],
    orange : [255, 160,  72],
    yellow : [255, 216,  86],
    green  : [112, 232, 140],
    teal   : [ 80, 222, 214],
    blue   : [ 98, 168, 255],
    purple : [168, 118, 255],
    lilac  : [...ROBOT_LIGHT_RGB],
    pink   : [255, 130, 190],
    white  : [240, 244, 255],
};


// --------------------------------------------------------------------------------
// Color Types
// --------------------------------------------------------------------------------
// Shades of the shell's color, from its lit top to its outline
export type ShellShades = {top: RGB; base: RGB; edge: RGB; deep: RGB};

// What a light that swells has a [low, high] pair for: following the breath, and each conversation state's pulsing light
export type SwellMode   = "breath" | LightState;
export type SwellRanges = Record<SwellMode, readonly [number, number]>;

// The robot's colors for one frame
export type RobotColors = {
    lights : Record<LightZone, RGB>;   // Each zone of lights: the antenna tips, the face on the screen, and its glow on the glass
    shell  : ShellShades;              // The shell, ear pads, and hands
};


// --------------------------------------------------------------------------------
// Robot Colors
// --------------------------------------------------------------------------------
// This frame's colors: the robot's own, with the face's emotion color and the lights' colors mixed in
export function robotColors(face: FaceState): RobotColors {
    // The lights take all of an emotion's color, the shell a little
    const light = tintedRgb(ROBOT_LIGHT_RGB, face, 1);
    const base  = tintedRgb(ROBOT_SHELL_RGB, face, ROBOT_SHELL_TINT);

    // A light's color takes over each zone by that zone's amount (its `rgb` is already scaled by it)
    const zone = ({rgb, amount}: ZoneLight): RGB => [(light[0] * (1 - amount)) + rgb[0], (light[1] * (1 - amount)) + rgb[1], (light[2] * (1 - amount)) + rgb[2]];

    // Shell shading: a near-white top, and a cool edge darkening to the outline color
    const edge: RGB = [base[0] * ROBOT_SHELL_EDGE[0], base[1] * ROBOT_SHELL_EDGE[1], base[2] * ROBOT_SHELL_EDGE[2]];
    return {
        lights : {antennas: zone(face.lights.antennas), face: zone(face.lights.face), glow: zone(face.lights.glow)},
        shell  : {
            top  : mixRgb(base, [255, 255, 255], ROBOT_SHELL_TOP_MIX),
            base : base,
            edge : edge,
            deep : mixRgb(edge, [...ROBOT_SHELL_DEEP_RGB], ROBOT_SHELL_DEEP_MIX),
        },
    };
}

// Where a light that swells is this frame, between the lows and highs it is given
export function swellBetween(face: FaceState, ranges: SwellRanges): number {
    /*
    With no pulsing light it follows the breath: the `breath` pair's low at the bottom of a waking breath and its
    high at the top. A deeper breath (asleep, a yawn, the breath before speaking) goes proportionally past them.
    While a conversation state's light pulses it follows the pulse instead: that state's low at the pulse's
    dimmest and its high at its fullest. `pulseSwell.share` eases between the two, and `mix` from one pulse to the
    next, so nothing takes over at a jump.
    */
    // 1) With the breath (-1 at the bottom of a waking breath, 1 at its top)
    const [breathLow, breathHigh] = ranges.breath;
    const breath    = clampRange(face.breath, -ROBOT_BREATH_FULL, ROBOT_BREATH_FULL) / SMILEY_BREATH_AWAKE.depth;
    const breathing = ((breathLow + breathHigh) / 2) + (((breathHigh - breathLow) / 2) * breath);

    // 2) With a pulsing light's pulse, in the state it pulses in (easing over from a pulse it took over from)
    const {share, from, mix} = face.pulseSwell;
    const at      = ({level, state}: PulsePoint): number => ranges[state][0] + ((ranges[state][1] - ranges[state][0]) * level);
    const pulsing = (at(from) * (1 - mix)) + (at(face.pulseSwell) * mix);

    return (breathing * (1 - share)) + (pulsing * share);
}

// One of the robot's own colors with `share` of the face's emotion color mixed in
function tintedRgb(own: readonly [number, number, number], face: FaceState, share: number): RGB {
    /*
    An emotion's face moves `faceRgb` from the face's own yellow toward its color while
    `faceTint` goes from 0 to 1, so its color is yellow + (faceRgb - yellow) / faceTint.
    Mixing that into `own` by `faceTint * share` cancels the division, which leaves this.
    */
    const yellow  = SMILEY_BASE_FACE.faceRgb;
    const channel = (i: number): number => own[i] + (share * ((face.faceRgb[i] - yellow[i]) + (face.faceTint * (yellow[i] - own[i]))));
    return [channel(0), channel(1), channel(2)];
}
