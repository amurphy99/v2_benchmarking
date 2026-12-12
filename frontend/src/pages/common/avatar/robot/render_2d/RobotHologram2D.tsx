/* Place the Robot's hologram screens beside it, each turned in depth.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/robot/render_2d/RobotHologram2D`

A layer over the avatar's whole box. The avatar is an SVG fitted into the box,
so this works out the same fit (pixels per face unit, and where the frame's
middle is) and places each screen in the box in face units. The screens reach
past the avatar's own frame into the room beside it, so they are elements of
their own and not part of its drawing. Being elements also lets each one turn
in depth (`rotateY` with perspective), which nothing inside an SVG can.

How big the screens are and how far out they sit follows the room beside the
avatar (`props/hologramLook`). Each screen opens and closes its look's way (a
scan line down it, an unfold from its inner edge, or a pop), hovers a little,
and shrinks toward its outer top corner while the prop is lowered.
`RobotHologramPanel2D` draws what is on it.

*/
import type { CSSProperties, ReactElement } from "react";

// From this project
import      { clampRange, smoothstep               } from "@/pages/common/avatar/smiley/actions/faceMotions";
import type { RobotHologramFit, RobotHologramLook  } from "../props/hologramLook";
import      { hologramFit                          } from "../props/hologramLook";
import type { RobotHologramScreen                  } from "../props/robotProps";
import        RobotHologramPanel2D                   from "./RobotHologramPanel2D";
import      { ROBOT_VIEW_BOTTOM, ROBOT_VIEW_HALF_W } from "./robotDrawing2D";
import      { ROBOT_VIEW_TOP                       } from "./robotDrawing2D";

// How strongly the screens' far edges shrink: the viewer's distance, as a multiple of the box's height
const ROBOT_HOLOGRAM_PERSPECTIVE = 1.7;

// Hovering: how far a screen bobs up and down (face units), and how fast (radians per second)
const ROBOT_HOLOGRAM_BOB      = 1.6;
const ROBOT_HOLOGRAM_BOB_RATE = 1.1;

// Lowered to a chip: how much smaller it gets, and how much it dims
const ROBOT_HOLOGRAM_CHIP_SHRINK = 0.56;
const ROBOT_HOLOGRAM_CHIP_DIM    = 0.35;

// Each screen's content (the left one's and the right one's never match)
const ROBOT_HOLOGRAM_SEEDS = {left: 11, right: 34};

// How a screen is drawn partway open: how wide and tall it is, how see-through, how much of its content shows, and
// where its scan line is (null when it opens another way)
type Opening = {scaleX: number; scaleY: number; alpha: number; reveal: number; scan: number | null};


// ================================================================================
// Robot Hologram (2D)
// ================================================================================
// The open screens, placed in the avatar's box
export default function RobotHologram2D({screens, look, timeSec, width, height}: {
    screens : RobotHologramScreen[];   // The screens that are open at all this frame
    look    : RobotHologramLook;       // How they look
    timeSec : number;                  // The face controller's clock (their hover and flicker follow it)
    width   : number;                  // The avatar's box, in pixels
    height  : number;
}): ReactElement {
    // The avatar's own fit in its box: pixels per face unit, and the box's top-left corner in face units
    const scale   = Math.min(width / (2 * ROBOT_VIEW_HALF_W), height / (ROBOT_VIEW_BOTTOM - ROBOT_VIEW_TOP));
    const room    = (width / scale) / 2;
    const originX = -room;
    const originY = ((ROBOT_VIEW_TOP + ROBOT_VIEW_BOTTOM) / 2) - ((height / scale) / 2);
    const fit     = hologramFit(room);

    return (
        <div className="no-transition pointer-events-none absolute inset-0">
            {screens.map((screen: RobotHologramScreen) => {
                // Its content, and how it is drawn this far open
                const left    = (screen.side < 0);
                const seed    = left ? ROBOT_HOLOGRAM_SEEDS.left : ROBOT_HOLOGRAM_SEEDS.right;
                const opening = openingAt(look, screen.open);
                return (
                    <div key={screen.side} style={screenStyle(screen, look, fit, opening, {scale, originX, originY, perspective: height * ROBOT_HOLOGRAM_PERSPECTIVE, bob: Math.sin((timeSec * ROBOT_HOLOGRAM_BOB_RATE) + seed) * ROBOT_HOLOGRAM_BOB})}>
                        <RobotHologramPanel2D
                            fit     = {fit}
                            look    = {look}
                            reveal  = {opening.reveal}
                            scan    = {opening.scan}
                            screen  = {screen}
                            scroll  = {left ? look.scroll.left : look.scroll.right}
                            seed    = {seed}
                            timeSec = {timeSec}
                        />
                    </div>
                );
            })}
        </div>
    );
}


// --------------------------------------------------------------------------------
// Opening and Placing a Screen
// --------------------------------------------------------------------------------
// How a screen looks partway open: unfolding (a thin line that grows tall, then wide, then fills in), popping (it
// springs up from small), or a scan line that draws it from the top down
function openingAt(look: RobotHologramLook, open: number): Opening {
    if (look.open === "unfold") {
        const tall = clampRange(open / 0.3, 0, 1);
        return {scaleX: 0.015 + (0.985 * smoothstep(clampRange((open - 0.2) / 0.5, 0, 1))), scaleY: 1 - ((1 - tall) * (1 - tall)), alpha: 1, reveal: clampRange((open - 0.65) / 0.35, 0, 1), scan: null};
    }
    if (look.open === "pop") {
        const u    = clampRange(open / 0.8, 0, 1) - 1;
        const size = Math.max(0.01, (1 + (2.2 * (u ** 3)) + (1.2 * (u ** 2))) * (0.4 + (0.6 * clampRange(open / 0.5, 0, 1))));
        return {scaleX: size, scaleY: size, alpha: clampRange(open / 0.3, 0, 1), reveal: clampRange((open - 0.4) / 0.6, 0, 1), scan: null};
    }
    return {scaleX: 1, scaleY: 1, alpha: 1, reveal: 1, scan: open};
}

// Where one screen goes in the box, and how it is turned and sized
function screenStyle(
    screen  : RobotHologramScreen,   // The screen this frame
    look    : RobotHologramLook,     // How the screens look
    fit     : RobotHologramFit,      // Their size and distance in this box
    opening : Opening,               // How it is drawn this far open
    box     : {scale: number; originX: number; originY: number; perspective: number; bob: number},   // The box's fit, and this screen's hover
): CSSProperties {
    const {side, mini}   = screen;
    const {w, h, gap}    = fit;
    const {scale}        = box;
    const {scaleX, scaleY} = opening;

    // Shrunk to a chip: smaller, pulled toward its outer top corner (an unfold grows from its inner edge instead)
    const chip   = 1 - (ROBOT_HOLOGRAM_CHIP_SHRINK * smoothstep(mini));
    const pivotX = side * (w / 2) * scale;
    const pivotY = -(h / 2) * scale;
    const growX  = (look.open === "unfold") ? (-side * (w / 2) * scale * (1 - scaleX)) : 0;
    return {
        position        : "absolute",
        left            : ((side * gap) - (w / 2) - box.originX) * scale,
        top             : (look.y - (h / 2) - box.originY) * scale,
        width           : w * scale,
        height          : h * scale,
        opacity         : opening.alpha * (1 - (ROBOT_HOLOGRAM_CHIP_DIM * mini)),
        transform       : `perspective(${box.perspective}px) translate(${growX + (pivotX * (1 - chip))}px, ${(box.bob * scale) + (pivotY * (1 - chip))}px) rotateY(${look.angleDeg * side}deg) scale(${scaleX * chip}, ${scaleY * chip})`,
        transformOrigin : "50% 50%",
    };
}
