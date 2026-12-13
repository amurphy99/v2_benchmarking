/* Each setting of the Robot's prop looks: its control, limits, and storage.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/utils/robotPropLookSettings`

The prop preview page (`prop_preview/`) changes how the Robot's laptop and
hologram screens look and how the avatar looks at them
(`pages/common/avatar/robot/props/robotPropLooks`). Each thing it can change is
one setting here: a slider with its range, a choice with its options, or a
checkbox, with how to read it from the looks and how to write it back. The page
draws its controls from this table: for each prop, the settings of its own
look, and the settings of how the avatar looks at it.

The same table packs the looks for the browser's storage, one value per
setting under the setting's id, and reads them back. A stored value is taken
only if its setting still accepts it (a number inside the slider's range, one
of the choice's options, a boolean); a setting with no such value keeps the
Robot's own. So settings saved before a control changed never reach the avatar
in a shape it can't draw.

*/
import type { RobotHologramColor, RobotHologramGlass, RobotHologramLook } from "@/pages/common/avatar/robot/props/hologramLook";
import type { RobotHologramOpen, RobotHologramScroll                    } from "@/pages/common/avatar/robot/props/hologramLook";
import type { RobotLaptopLogo, RobotLaptopLook, RobotLaptopTheme        } from "@/pages/common/avatar/robot/props/laptopLook";
import type { RobotPropEyes, RobotPropGaze, RobotPropLooks              } from "@/pages/common/avatar/robot/props/robotPropLooks";
import      { ROBOT_PROP_LOOKS                                          } from "@/pages/common/avatar/robot/props/robotPropLooks";


// --------------------------------------------------------------------------------
// Setting Types
// --------------------------------------------------------------------------------
// One setting: where it is stored, what its control says, and how it reads and writes the looks
export type LookSetting =
    | {kind: "slider"; id: string; label: string; min: number; max: number; step: number; get: (looks: RobotPropLooks) => number;  set: (looks: RobotPropLooks, value: number)  => RobotPropLooks}
    | {kind: "choice"; id: string; label: string; options: [string, string][];            get: (looks: RobotPropLooks) => string;  set: (looks: RobotPropLooks, value: string)  => RobotPropLooks}
    | {kind: "check";  id: string; label: string;                                         get: (looks: RobotPropLooks) => boolean; set: (looks: RobotPropLooks, value: boolean) => RobotPropLooks};

// One prop's settings: how it looks itself, and how the avatar looks at it
export type PropLookSettings = {look: LookSetting[]; gaze: LookSetting[]};

// The looks as stored: each setting's value under its id
export type StoredLooks = Record<string, number | string | boolean>;

// The props with looks of their own
export type LookProp = "laptop" | "hologram";


// --------------------------------------------------------------------------------
// Building Settings
// --------------------------------------------------------------------------------
// The looks with part of one changed
function withLaptop  (looks: RobotPropLooks, change: Partial<RobotLaptopLook>  ): RobotPropLooks { return {...looks, laptop:   {...looks.laptop,   ...change}}; }
function withHologram(looks: RobotPropLooks, change: Partial<RobotHologramLook>): RobotPropLooks { return {...looks, hologram: {...looks.hologram, ...change}}; }
function withGaze    (looks: RobotPropLooks, change: Partial<RobotPropGaze>    ): RobotPropLooks { return {...looks, gaze:     {...looks.gaze,     ...change}}; }

// A slider over a range (`range`: its lowest value, its highest, and its step)
function slider(
    id    : string,                                                    // Where it is stored
    label : string,                                                    // What its control says
    range : [number, number, number],                                  // Lowest, highest, step
    get   : (looks: RobotPropLooks) => number,                         // Its value in the looks
    set   : (looks: RobotPropLooks, value: number) => RobotPropLooks,  // The looks with a new value
): LookSetting {
    return {kind: "slider", id, label, min: range[0], max: range[1], step: range[2], get, set};
}

// A choice between named options (a value that is none of them changes nothing, which is how a stored one is checked)
function choice<T extends string>(
    id      : string,                                               // Where it is stored
    label   : string,                                               // What its control says
    options : [T, string][],                                        // Each option's value and its button
    get     : (looks: RobotPropLooks) => T,                         // Its value in the looks
    set     : (looks: RobotPropLooks, value: T) => RobotPropLooks,  // The looks with a new value
): LookSetting {
    return {kind: "choice", id, label, options, get, set: (looks: RobotPropLooks, value: string): RobotPropLooks => {
        const option = options.find(([each]: [T, string]): boolean => each === value);
        return (option === undefined) ? looks : set(looks, option[0]);
    }};
}

// A checkbox
function check(id: string, label: string, get: (looks: RobotPropLooks) => boolean, set: (looks: RobotPropLooks, value: boolean) => RobotPropLooks): LookSetting {
    return {kind: "check", id, label, get, set};
}


// ================================================================================
// The Settings
// ================================================================================
// What the eyes can do on a prop, and how a hologram screen's content can move
const DEMO_EYES_OPTIONS: [RobotPropEyes, string][] = [["read", "Read line by line"], ["hop", "Hop around"], ["still", "Hold still"]];
const DEMO_SCROLL_OPTIONS: [RobotHologramScroll, string][] = [["slide", "Sideways"], ["page", "A page at a time"], ["up", "Upward"]];

// How the head and eyes go to a prop (the same for both props; each prop's own choice of eyes comes before these)
const DEMO_GAZE_SETTINGS: LookSetting[] = [
    slider("gaze.head",    "Head turn toward it (share of a full turn)", [0.1, 1.2, 0.05], (looks: RobotPropLooks) => looks.gaze.head,    (looks: RobotPropLooks, head: number)    => withGaze(looks, {head})),
    slider("gaze.leanDeg", "Lean toward it (degrees)",                   [0,   12,  1   ], (looks: RobotPropLooks) => looks.gaze.leanDeg, (looks: RobotPropLooks, leanDeg: number) => withGaze(looks, {leanDeg})),
    slider("gaze.eyes",    "Eyes go further the same way",               [0,   1,   0.05], (looks: RobotPropLooks) => looks.gaze.eyes,    (looks: RobotPropLooks, eyes: number)    => withGaze(looks, {eyes})),
];

// The laptop's settings: its finish and what it shows, then its place and shape
const DEMO_LAPTOP_LOOK: LookSetting[] = [
    choice<RobotLaptopTheme>("laptop.theme", "Color", [["silver", "Silver"], ["graphite", "Graphite"], ["lilac", "Lilac"], ["white", "White"]], (looks: RobotPropLooks) => looks.laptop.theme, (looks: RobotPropLooks, theme: RobotLaptopTheme) => withLaptop(looks, {theme})),
    choice<RobotLaptopLogo >("laptop.logo",  "Logo",  [["dot", "Light"], ["heart", "Heart"], ["face", "Its own face"], ["none", "None"]],       (looks: RobotPropLooks) => looks.laptop.logo,  (looks: RobotPropLooks, logo: RobotLaptopLogo)   => withLaptop(looks, {logo})),
    check("laptop.hands",      "Typing hands",               (looks: RobotPropLooks) => looks.laptop.hands,      (looks: RobotPropLooks, hands: boolean)      => withLaptop(looks, {hands})),
    check("laptop.ticks",      "Tap marks",                  (looks: RobotPropLooks) => looks.laptop.ticks,      (looks: RobotPropLooks, ticks: boolean)      => withLaptop(looks, {ticks})),
    check("laptop.screenGlow", "Screen's light on its chin", (looks: RobotPropLooks) => looks.laptop.screenGlow, (looks: RobotPropLooks, screenGlow: boolean) => withLaptop(looks, {screenGlow})),
    check("laptop.lidOpens",   "Lid opens and shuts",        (looks: RobotPropLooks) => looks.laptop.lidOpens,   (looks: RobotPropLooks, lidOpens: boolean)   => withLaptop(looks, {lidOpens})),
    slider("laptop.x",        "Left / right",              [-110, 110, 1], (looks: RobotPropLooks) => looks.laptop.x,        (looks: RobotPropLooks, x: number)        => withLaptop(looks, {x})),
    slider("laptop.hingeY",   "Height of its hinge",       [90,   140, 1], (looks: RobotPropLooks) => looks.laptop.hingeY,   (looks: RobotPropLooks, hingeY: number)   => withLaptop(looks, {hingeY})),
    slider("laptop.yawDeg",   "Turn (degrees)",            [-50,  50,  1], (looks: RobotPropLooks) => looks.laptop.yawDeg,   (looks: RobotPropLooks, yawDeg: number)   => withLaptop(looks, {yawDeg})),
    slider("laptop.pitchDeg", "Seen from above (degrees)", [0,    45,  1], (looks: RobotPropLooks) => looks.laptop.pitchDeg, (looks: RobotPropLooks, pitchDeg: number) => withLaptop(looks, {pitchDeg})),
    slider("laptop.openDeg",  "Lid open (degrees)",        [80,   135, 1], (looks: RobotPropLooks) => looks.laptop.openDeg,  (looks: RobotPropLooks, openDeg: number)  => withLaptop(looks, {openDeg})),
    slider("laptop.width",    "Width",                     [80,   200, 2], (looks: RobotPropLooks) => looks.laptop.width,    (looks: RobotPropLooks, width: number)    => withLaptop(looks, {width})),
    slider("laptop.lidH",     "Lid height",                [50,   130, 2], (looks: RobotPropLooks) => looks.laptop.lidH,     (looks: RobotPropLooks, lidH: number)     => withLaptop(looks, {lidH})),
    slider("laptop.deckD",    "Deck depth",                [50,   130, 2], (looks: RobotPropLooks) => looks.laptop.deckD,    (looks: RobotPropLooks, deckD: number)    => withLaptop(looks, {deckD})),
];

// The screens' settings: the glass and what is on it, then their place and size
const DEMO_HOLOGRAM_LOOK: LookSetting[] = [
    choice<RobotHologramGlass >("hologram.glass",        "Glass",                        [["console", "Dark console"], ["glass", "Tinted"], ["frame", "Bare frame"]],  (looks: RobotPropLooks) => looks.hologram.glass,        (looks: RobotPropLooks, glass: RobotHologramGlass)  => withHologram(looks, {glass})),
    choice<RobotHologramColor >("hologram.color",        "Color",                        [["blue", "Blue"], ["cyan", "Cyan"], ["lilac", "Lilac"]],                     (looks: RobotPropLooks) => looks.hologram.color,        (looks: RobotPropLooks, color: RobotHologramColor)  => withHologram(looks, {color})),
    choice<RobotHologramOpen  >("hologram.open",         "Opens and closes by",          [["scan", "A scan line"], ["unfold", "Unfolding"], ["pop", "Popping up"]],    (looks: RobotPropLooks) => looks.hologram.open,         (looks: RobotPropLooks, open: RobotHologramOpen)    => withHologram(looks, {open})),
    choice<RobotHologramScroll>("hologram.scroll.right", "Content moves (right screen)", DEMO_SCROLL_OPTIONS,                                                          (looks: RobotPropLooks) => looks.hologram.scroll.right, (looks: RobotPropLooks, right: RobotHologramScroll) => withHologram(looks, {scroll: {...looks.hologram.scroll, right}})),
    choice<RobotHologramScroll>("hologram.scroll.left",  "Content moves (left screen)",  DEMO_SCROLL_OPTIONS,                                                          (looks: RobotPropLooks) => looks.hologram.scroll.left,  (looks: RobotPropLooks, left: RobotHologramScroll)  => withHologram(looks, {scroll: {...looks.hologram.scroll, left}})),
    check("hologram.behind", "Behind the head (where they overlap)", (looks: RobotPropLooks) => looks.hologram.behind, (looks: RobotPropLooks, behind: boolean) => withHologram(looks, {behind})),
    slider("hologram.angleDeg",   "Angle (degrees)",                   [-65,  65,  1], (looks: RobotPropLooks) => looks.hologram.angleDeg,   (looks: RobotPropLooks, angleDeg: number) => withHologram(looks, {angleDeg})),
    slider("hologram.y",          "Up / down",                         [-140, 80,  1], (looks: RobotPropLooks) => looks.hologram.y,          (looks: RobotPropLooks, y: number)        => withHologram(looks, {y})),
    slider("hologram.adjust.gap", "Further out (added to the fit)",    [-80,  120, 1], (looks: RobotPropLooks) => looks.hologram.adjust.gap, (looks: RobotPropLooks, gap: number)      => withHologram(looks, {adjust: {...looks.hologram.adjust, gap}})),
    slider("hologram.adjust.w",   "Wider (added to the fit)",          [-40,  120, 2], (looks: RobotPropLooks) => looks.hologram.adjust.w,   (looks: RobotPropLooks, w: number)        => withHologram(looks, {adjust: {...looks.hologram.adjust, w}})),
    slider("hologram.adjust.h",   "Taller (added to the fit)",         [-80,  80,  2], (looks: RobotPropLooks) => looks.hologram.adjust.h,   (looks: RobotPropLooks, h: number)        => withHologram(looks, {adjust: {...looks.hologram.adjust, h}})),
];

// What the eyes do on each prop once they are there
const DEMO_LAPTOP_EYES   = choice<RobotPropEyes>("gaze.laptop",   "Eyes while there", DEMO_EYES_OPTIONS, (looks: RobotPropLooks) => looks.gaze.laptop,   (looks: RobotPropLooks, laptop: RobotPropEyes)   => withGaze(looks, {laptop}));
const DEMO_HOLOGRAM_EYES = choice<RobotPropEyes>("gaze.hologram", "Eyes while there", DEMO_EYES_OPTIONS, (looks: RobotPropLooks) => looks.gaze.hologram, (looks: RobotPropLooks, hologram: RobotPropEyes) => withGaze(looks, {hologram}));

// Each prop's settings, in the order the page shows them
export const DEMO_PROP_LOOK_SETTINGS: Record<LookProp, PropLookSettings> = {
    laptop   : {look: DEMO_LAPTOP_LOOK,   gaze: [DEMO_LAPTOP_EYES,   ...DEMO_GAZE_SETTINGS]},
    hologram : {look: DEMO_HOLOGRAM_LOOK, gaze: [DEMO_HOLOGRAM_EYES, ...DEMO_GAZE_SETTINGS]},
};

// Every setting once (the shared ones are in both props' lists)
const DEMO_LOOK_SETTINGS = [...new Map(Object.values(DEMO_PROP_LOOK_SETTINGS).flatMap(({look, gaze}: PropLookSettings) => [...look, ...gaze]).map((setting: LookSetting): [string, LookSetting] => [setting.id, setting])).values()];


// --------------------------------------------------------------------------------
// Storing the Looks
// --------------------------------------------------------------------------------
// The looks as stored
export function packPropLooks(looks: RobotPropLooks): StoredLooks {
    return Object.fromEntries(DEMO_LOOK_SETTINGS.map((setting: LookSetting): [string, number | string | boolean] => [setting.id, setting.get(looks)]));
}

// The looks from what was stored: the Robot's own, with every stored value its setting still accepts
export function readPropLooks(stored: unknown): RobotPropLooks {
    if ((typeof stored !== "object") || (stored === null)) return ROBOT_PROP_LOOKS;
    const values = new Map<string, unknown>(Object.entries(stored));

    let looks = ROBOT_PROP_LOOKS;
    for (const setting of DEMO_LOOK_SETTINGS) {
        const value = values.get(setting.id);
        if      ((setting.kind === "slider") && (typeof value === "number") && (value >= setting.min) && (value <= setting.max)) looks = setting.set(looks, value);
        else if ((setting.kind === "choice") && (typeof value === "string"))                                                    looks = setting.set(looks, value);
        else if ((setting.kind === "check" ) && (typeof value === "boolean"))                                                   looks = setting.set(looks, value);
    }
    return looks;
}
