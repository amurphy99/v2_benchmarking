/* Draw the light the Robot's open laptop throws up onto its chin.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/robot/render_2d/RobotLaptopGlow2D`

A cool light on the lower part of the head, strongest on the shell and faint on
the glass, so the face on the screen stays readable. `RobotFace2D` draws it
last inside the head's group, so it tilts and turns with the head.

*/
import type { ReactElement } from "react";
import      { useId        } from "react";

// From this project
import type { FaceState                       } from "@/pages/common/avatar/smiley/state/faceState";
import      { ROBOT_LAPTOP_SCREEN_LIGHT_HEX   } from "../props/laptopLook";
import type { RoundedBox                      } from "./robotDrawing2D";
import      { headBox, screenBox, screenCenter } from "./robotDrawing2D";

// The light: where it comes from under the chin, how far it reaches, how much wider than tall it spreads, the box
// it is painted in, and how strong it is on the shell and on the glass
const ROBOT_LAPTOP_GLOW_Y      = 96;
const ROBOT_LAPTOP_GLOW_REACH  = 92;
const ROBOT_LAPTOP_GLOW_SPREAD = 1.45;
const ROBOT_LAPTOP_GLOW_BOX    = {x: -130, y: -20, width: 260, height: 110};
const ROBOT_LAPTOP_GLOW_SHELL  = 0.6;
const ROBOT_LAPTOP_GLOW_GLASS  = 0.1;


// --------------------------------------------------------------------------------
// Robot Laptop Glow (2D)
// --------------------------------------------------------------------------------
// The screen's light on the head, in the head's own coordinates
export default function RobotLaptopGlow2D({face, amount}: {
    face   : FaceState;   // This frame's face (the glass slides with the head turn)
    amount : number;      // How strong the light is, 0 to 1
}): ReactElement {
    // Paint ids, unique per avatar on the page (React's ids may hold characters `url(#...)` rejects)
    const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
    const id     = (name: string): string => `robot-laptop-glow-${name}-${baseId}`;
    const url    = (name: string): string => `url(#${id(name)})`;

    // The shell is the head with the glass cut out of it
    const [screenX, screenY] = screenCenter(face);
    const glass = screenBox(0);
    const head  = roundedBoxPath(headBox(0));
    const pane  = roundedBoxPath({...glass, x: glass.x + screenX, y: glass.y + screenY});

    return (
        <g>
            <defs>
                <radialGradient id={id("light")} gradientUnits="userSpaceOnUse" cx={0} cy={ROBOT_LAPTOP_GLOW_Y} r={ROBOT_LAPTOP_GLOW_REACH} gradientTransform={`translate(0 ${ROBOT_LAPTOP_GLOW_Y}) scale(${ROBOT_LAPTOP_GLOW_SPREAD} 1) translate(0 ${-ROBOT_LAPTOP_GLOW_Y})`}>
                    <stop offset="0%"   stopColor={ROBOT_LAPTOP_SCREEN_LIGHT_HEX} stopOpacity={0.95} />
                    <stop offset="55%"  stopColor={ROBOT_LAPTOP_SCREEN_LIGHT_HEX} stopOpacity={0.35} />
                    <stop offset="100%" stopColor={ROBOT_LAPTOP_SCREEN_LIGHT_HEX} stopOpacity={0}    />
                </radialGradient>
                <clipPath id={id("shell")}>
                    <path d={`${head} ${pane}`} clipRule="evenodd" />
                </clipPath>
                <clipPath id={id("glass")}>
                    <path d={pane} />
                </clipPath>
            </defs>
            <rect {...ROBOT_LAPTOP_GLOW_BOX} fill={url("light")} clipPath={url("shell")} opacity={ROBOT_LAPTOP_GLOW_SHELL * amount} />
            <rect {...ROBOT_LAPTOP_GLOW_BOX} fill={url("light")} clipPath={url("glass")} opacity={ROBOT_LAPTOP_GLOW_GLASS * amount} />
        </g>
    );
}

// A rounded box as a closed path (so two can share one even-odd clip)
function roundedBoxPath({x, y, width, height, rx}: RoundedBox): string {
    return `M ${x + rx} ${y} H ${x + width - rx} A ${rx} ${rx} 0 0 1 ${x + width} ${y + rx} V ${y + height - rx} A ${rx} ${rx} 0 0 1 ${x + width - rx} ${y + height} H ${x + rx} A ${rx} ${rx} 0 0 1 ${x} ${y + height - rx} V ${y + rx} A ${rx} ${rx} 0 0 1 ${x + rx} ${y} Z`;
}
