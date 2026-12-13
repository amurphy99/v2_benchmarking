/* The Robot's laptop: how it looks, and where it sits.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/robot/props/laptopLook`

One set of numbers gives the laptop's whole view: how far it is turned, how far
above it we look from, how far its lid opens, its size, and where its hinge is.
`laptopShape` flattens it from them and `render_2d/RobotLaptop2D` draws it. It
is seen from behind, like the map: its lid's back faces us and its screen faces
the avatar, so a turn brings the keyboard out beside the lid.

*/
// The colors it comes in, and what glows on its lid
export type RobotLaptopTheme = "silver" | "graphite" | "lilac" | "white";
export type RobotLaptopLogo  = "dot" | "heart" | "face" | "none";

// How the laptop looks
export type RobotLaptopLook = {
    // Its view
    yawDeg   : number;   // Turned about its upright axis (negative brings the keyboard out on the viewer's left)
    pitchDeg : number;   // How far above it we look from
    openDeg  : number;   // The lid's angle from the deck when open (90 is upright)

    // Its size and place, in face units
    width  : number;   // Along the hinge
    lidH   : number;   // The lid's height
    deckD  : number;   // The deck's depth, hinge to front edge
    x      : number;   // The middle of its hinge, to the viewer's right of the avatar's center line
    hingeY : number;   // ...and its height

    // Its finish and extras
    theme      : RobotLaptopTheme;
    logo       : RobotLaptopLogo;   // Glows in the color of the antenna lights
    hands      : boolean;           // Draw the typing hands
    ticks      : boolean;           // Little marks above a hand as it taps
    screenGlow : boolean;           // The screen's light on the keys, around the lid, and on the avatar's chin
    lidOpens   : boolean;           // Its lid opens as it arrives and shuts before it leaves (else it slides up open, and away open)
};

// One theme's colors: the lid's back (top, middle, bottom), its outline, its sides, the deck (far, near), the
// keyboard well, a key, a lit key, and the trackpad
export type RobotLaptopColors = {lid: [string, string, string]; edge: string; side: string; deck: [string, string]; well: string; key: string; keyLit: string; pad: string};

// The laptop as the Robot uses it: silver with a light on its lid, off to the side it turns to, its keyboard showing
// beside the lid
export const ROBOT_LAPTOP_LOOK: RobotLaptopLook = {
    yawDeg     : -26,
    pitchDeg   : 13,
    openDeg    : 108,
    width      : 120,
    lidH       : 76,
    deckD      : 84,
    x          : 75,
    hingeY     : 110,
    theme      : "silver",
    logo       : "dot",
    hands      : true,
    ticks      : true,
    screenGlow : true,
    lidOpens   : true,
};

// The light its screen throws (on its keys, around its lid, and on the avatar's chin)
export const ROBOT_LAPTOP_SCREEN_LIGHT_HEX = "#cfe7ff";

// Every theme's colors
export const ROBOT_LAPTOP_THEMES: Record<RobotLaptopTheme, RobotLaptopColors> = {
    silver   : {lid: ["#f3f5f9", "#cdd3dd", "#a1aab8"], edge: "#566072", side: "#7d8797", deck: ["#b9c0cc", "#d9dee6"], well: "#8a94a5", key: "#3c4454", keyLit: "#eaf4ff", pad: "#c6cdd8"},
    graphite : {lid: ["#6d7687", "#444c5d", "#2a303e"], edge: "#10131a", side: "#1c212b", deck: ["#343b4a", "#4c5465"], well: "#222835", key: "#12161e", keyLit: "#a6d4ff", pad: "#3e4555"},
    lilac    : {lid: ["#efe8ff", "#c8b5ff", "#a189ee"], edge: "#514095", side: "#7f69cf", deck: ["#bcaaf5", "#e0d6ff"], well: "#9783de", key: "#f7f3ff", keyLit: "#ffffff", pad: "#cfc1fb"},
    white    : {lid: ["#ffffff", "#eef1f6", "#ccd3df"], edge: "#778294", side: "#a5aebc", deck: ["#dfe4ec", "#f6f8fb"], well: "#bac2cf", key: "#ffffff", keyLit: "#c4e2ff", pad: "#e7ebf2"},
};
