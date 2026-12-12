/* Draw the Robot's laptop: its base and keys, the typing hands, and its lid.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/robot/render_2d/RobotLaptop2D`

The laptop is seen from behind (its lid's back faces us), flattened from a
small 3D model by `props/laptopShape`. From back to front: the base's thickness
and the deck with its keys and trackpad, the two hands over the keys, then the
lid with its logo. So a hand shows beside the lid only as far as the laptop is
turned, and is hidden behind it straight on.

It is drawn in the avatar's face units, in front of the head and outside its
group, like the map: the head tilts and turns behind it. The hands are the
Robot's own silver, and the logo glows in the color of its antenna lights.
What it does each frame (how far out and how far open it is, the taps, the
screen's light) comes from `props/robotProps`.

*/
import type { ReactElement } from "react";
import      { useId        } from "react";

// From this project
import      { clampRange, smoothstep                                     } from "@/pages/common/avatar/smiley/actions/faceMotions";
import type { Point                                                      } from "@/pages/common/avatar/smiley/render_2d/faceDrawing2D";
import      { mixRgb, rgbString                                          } from "@/pages/common/avatar/smiley/render_2d/gradients2D";
import      { SMILEY_HEART_PATH                                          } from "@/pages/common/avatar/smiley/render_2d/objectDrawing2D";
import type { RGB                                                        } from "@/pages/common/avatar/smiley/state/faceState";
import type { RobotLaptopLook                                            } from "../props/laptopLook";
import      { ROBOT_LAPTOP_SCREEN_LIGHT_HEX, ROBOT_LAPTOP_THEMES         } from "../props/laptopLook";
import      { ROBOT_LAPTOP_HAND_OUT, ROBOT_LAPTOP_KEY_COLS               } from "../props/laptopShape";
import      { ROBOT_LAPTOP_KEY_ROWS, ROBOT_LAPTOP_WELL                   } from "../props/laptopShape";
import      { laptopShape, movedPoint, planeMatrix                       } from "../props/laptopShape";
import type { RobotLaptopFrame, RobotTypingHand                          } from "../props/robotProps";
import type { ShellShades                                                } from "./robotColors";

// Thickness of the base and the lid, their corner rounding, and the gap between keys
const ROBOT_LAPTOP_BASE_T   = 5;
const ROBOT_LAPTOP_LID_T    = 3;
const ROBOT_LAPTOP_CORNER_R = 7;
const ROBOT_LAPTOP_KEY_GAP  = 1.3;

// The hands: how far forward of the hinge they rest (as a share of the deck's depth), how high they hover over the
// deck, how far a tap dips them, and how far out and open the laptop is before they show
const ROBOT_LAPTOP_HAND_FORWARD = 0.55;
const ROBOT_LAPTOP_HAND_HOVER   = 7;
const ROBOT_LAPTOP_HAND_DIP     = 3.2;
const ROBOT_LAPTOP_HANDS_HELD   = [0.7,  1] as const;   // They fade in as it comes this far out
const ROBOT_LAPTOP_HANDS_OPEN   = [0.55, 1] as const;   // ...and as its lid opens this far

// A hand over the keys, seen from the front: a rounded back with four fingertips along its lower edge, and the
// creases between them
const ROBOT_LAPTOP_HAND_PATH    = "M -11 -3 C -11 -10.5 -6.5 -13 0 -13 C 6.5 -13 11 -10.5 11 -3 L 11 4 A 2.75 3.4 0 0 1 5.5 4 A 2.75 3.4 0 0 1 0 4 A 2.75 3.4 0 0 1 -5.5 4 A 2.75 3.4 0 0 1 -11 4 Z";
const ROBOT_LAPTOP_HAND_CREASES = "M -5.5 4 L -5.5 -1.5 M 0 4 L 0 -2.5 M 5.5 4 L 5.5 -1.5";


// ================================================================================
// Robot Laptop (2D)
// ================================================================================
// The whole laptop, in the avatar's face units
export default function RobotLaptop2D({look, frame, shades, lightRgb}: {
    look     : RobotLaptopLook;    // How it looks, and where it sits
    frame    : RobotLaptopFrame;   // What it is doing this frame
    shades   : ShellShades;        // The Robot's shell colors this frame (its hands are drawn in them)
    lightRgb : RGB;                // The color of its antenna lights this frame (the lid's logo glows in it)
}): ReactElement {
    // Paint ids, unique per laptop on the page (React's ids may hold characters `url(#...)` rejects)
    const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
    const id     = (name: string): string => `robot-laptop-${name}-${baseId}`;
    const url    = (name: string): string => `url(#${id(name)})`;

    // --------------------------------------------------------------------------------
    // Layout
    // --------------------------------------------------------------------------------
    // Its colors, its planes on screen, and how far its lid has opened
    const theme = ROBOT_LAPTOP_THEMES[look.theme];
    const shape = laptopShape(look, frame.held, frame.open);
    const light = rgbString(lightRgb);
    const open  = smoothstep(frame.open);
    const {width: W, lidH: L, deckD: D} = look;

    // Keys: the well they sit in, and each key's box
    const wellX  = ROBOT_LAPTOP_WELL.x * W;
    const wellW  = ROBOT_LAPTOP_WELL.w * W;
    const wellY  = ROBOT_LAPTOP_WELL.y * D;
    const wellH  = ROBOT_LAPTOP_WELL.h * D;
    const keyW   = (wellW - ((ROBOT_LAPTOP_KEY_COLS + 1) * ROBOT_LAPTOP_KEY_GAP)) / ROBOT_LAPTOP_KEY_COLS;
    const keyH   = (wellH - ((ROBOT_LAPTOP_KEY_ROWS + 1) * ROBOT_LAPTOP_KEY_GAP)) / ROBOT_LAPTOP_KEY_ROWS;
    const keyBox = (col: number, row: number): {x: number; y: number} => ({x: wellX + ROBOT_LAPTOP_KEY_GAP + (col * (keyW + ROBOT_LAPTOP_KEY_GAP)), y: wellY + ROBOT_LAPTOP_KEY_GAP + (row * (keyH + ROBOT_LAPTOP_KEY_GAP))});

    // The hands: over the keys either side of the middle, hovering just above the deck (they show once the laptop is
    // nearly out and its lid well open)
    const handAmount = !look.hands ? 0 : (clampRange((frame.open - ROBOT_LAPTOP_HANDS_OPEN[0]) / (ROBOT_LAPTOP_HANDS_OPEN[1] - ROBOT_LAPTOP_HANDS_OPEN[0]), 0, 1) * clampRange((frame.held - ROBOT_LAPTOP_HANDS_HELD[0]) / (ROBOT_LAPTOP_HANDS_HELD[1] - ROBOT_LAPTOP_HANDS_HELD[0]), 0, 1));
    const handAt     = (side: number, hand: RobotTypingHand): Point => {
        const onDeck = movedPoint(movedPoint(shape.origin, shape.across, (side * ROBOT_LAPTOP_HAND_OUT * W) + hand.drift), shape.deck, ROBOT_LAPTOP_HAND_FORWARD * D);
        return [onDeck[0], onDeck[1] - ROBOT_LAPTOP_HAND_HOVER + (hand.dip * ROBOT_LAPTOP_HAND_DIP)];
    };
    const hands: {side: number; hand: RobotTypingHand; at: Point}[] = [
        {side: -1, hand: frame.hands[0], at: handAt(-1, frame.hands[0])},
        {side:  1, hand: frame.hands[1], at: handAt( 1, frame.hands[1])},
    ];

    // The lid's back, a thickness out from its screen side at the hinge
    const lidBack = movedPoint(shape.origin, shape.lidOut, ROBOT_LAPTOP_LID_T);

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <g>
            {/* -------------------------------------------------------------------------------- */}
            {/* Gradients, Glow, and Clips */}
            {/* -------------------------------------------------------------------------------- */}
            <defs>
                <linearGradient id={id("lid")} gradientUnits="userSpaceOnUse" x1={0} y1={L} x2={0} y2={0}>
                    <stop offset="0%"   stopColor={theme.lid[0]} />
                    <stop offset="45%"  stopColor={theme.lid[1]} />
                    <stop offset="100%" stopColor={theme.lid[2]} />
                </linearGradient>
                <linearGradient id={id("deck")} gradientUnits="userSpaceOnUse" x1={0} y1={D} x2={0} y2={0}>
                    <stop offset="0%"   stopColor={theme.deck[0]} />
                    <stop offset="100%" stopColor={theme.deck[1]} />
                </linearGradient>
                <linearGradient id={id("spill")} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={0} y2={D * 0.8}>
                    <stop offset="0%"   stopColor={ROBOT_LAPTOP_SCREEN_LIGHT_HEX} stopOpacity={0.75} />
                    <stop offset="100%" stopColor={ROBOT_LAPTOP_SCREEN_LIGHT_HEX} stopOpacity={0}    />
                </linearGradient>
                <linearGradient id={id("hand")} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%"   stopColor={rgbString(shades.top)}  />
                    <stop offset="55%"  stopColor={rgbString(shades.base)} />
                    <stop offset="100%" stopColor={rgbString(shades.edge)} />
                </linearGradient>
                <radialGradient id={id("logo")}>
                    <stop offset="0%"   stopColor={rgbString(mixRgb(lightRgb, [255, 255, 255], 0.7))} />
                    <stop offset="60%"  stopColor={light} />
                    <stop offset="100%" stopColor={light} stopOpacity={0.85} />
                </radialGradient>
                <radialGradient id={id("halo")}>
                    <stop offset="0%"   stopColor={light} stopOpacity={0.55} />
                    <stop offset="100%" stopColor={light} stopOpacity={0}    />
                </radialGradient>
                <filter id={id("bloom")} x="-30%" y="-30%" width="160%" height="160%">
                    <feGaussianBlur stdDeviation="5" />
                </filter>
                <clipPath id={id("lidclip")}>
                    <rect x={-W / 2} y={0} width={W} height={L} rx={ROBOT_LAPTOP_CORNER_R} />
                </clipPath>
            </defs>

            {/* -------------------------------------------------------------------------------- */}
            {/* Base: Its Thickness, Then the Deck With Its Keys and Trackpad */}
            {/* -------------------------------------------------------------------------------- */}
            {[1, 0.66, 0.33].map((share: number) => (
                <g key={share} transform={planeMatrix(shape.across, shape.deck, movedPoint(shape.origin, shape.down, ROBOT_LAPTOP_BASE_T * share))}>
                    <rect x={-W / 2} y={0} width={W} height={D} rx={ROBOT_LAPTOP_CORNER_R} fill={theme.side} stroke={theme.edge} strokeWidth={(share === 1) ? 1.2 : 0} vectorEffect="non-scaling-stroke" />
                </g>
            ))}
            <g transform={planeMatrix(shape.across, shape.deck, shape.origin)}>
                <rect x={-W / 2} y={0} width={W} height={D} rx={ROBOT_LAPTOP_CORNER_R} fill={url("deck")} stroke={theme.edge} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
                <rect x={wellX} y={wellY} width={wellW} height={wellH} rx={2.5} fill={theme.well} />
                {Array.from({length: ROBOT_LAPTOP_KEY_ROWS * ROBOT_LAPTOP_KEY_COLS}, (_: unknown, i: number) => {
                    // A tapped key is lit, fading as its flash does
                    const col = i % ROBOT_LAPTOP_KEY_COLS;
                    const row = Math.floor(i / ROBOT_LAPTOP_KEY_COLS);
                    const box = keyBox(col, row);
                    const lit = frame.flashes.find((flash: {col: number; row: number}) => (flash.col === col) && (flash.row === row));
                    return <rect key={i} x={box.x} y={box.y} width={keyW} height={keyH} rx={1} fill={(lit === undefined) ? theme.key : theme.keyLit} fillOpacity={(lit === undefined) ? 1 : (0.55 + (0.45 * lit.amount))} />;
                })}
                <rect x={-0.17 * W} y={0.71 * D} width={0.34 * W} height={0.23 * D} rx={2.5} fill={theme.pad} stroke={theme.edge} strokeOpacity={0.35} strokeWidth={0.8} vectorEffect="non-scaling-stroke" />

                {/* The screen's light falling on the keys */}
                {look.screenGlow ? <rect x={-W / 2} y={0} width={W} height={D} rx={ROBOT_LAPTOP_CORNER_R} fill={url("spill")} opacity={0.55 * open * frame.light} /> : null}

                {/* Each hand's shadow on the deck */}
                {hands.map(({side, hand}) => <ellipse key={side} cx={(side * ROBOT_LAPTOP_HAND_OUT * W) + hand.drift} cy={(ROBOT_LAPTOP_HAND_FORWARD + 0.02) * D} rx={13} ry={11} fill="#000000" opacity={0.2 * handAmount} />)}
            </g>

            {/* -------------------------------------------------------------------------------- */}
            {/* Hands on the Keys (behind the lid) */}
            {/* -------------------------------------------------------------------------------- */}
            {(handAmount > 0) ? hands.map(({side, hand, at}) => (
                <g key={side} opacity={handAmount}>
                    <g transform={`translate(${at[0]} ${at[1]}) scale(${side} 1) rotate(${-6 + (hand.dip * 3)})`}>
                        <path d={ROBOT_LAPTOP_HAND_PATH}    fill={rgbString(shades.deep)} stroke={rgbString(shades.deep)} strokeWidth={3} strokeLinejoin="round" />
                        <path d={ROBOT_LAPTOP_HAND_PATH}    fill={url("hand")} />
                        <path d={ROBOT_LAPTOP_HAND_CREASES} fill="none" stroke={rgbString(shades.deep)} strokeWidth={1.3} strokeLinecap="round" />
                    </g>

                    {/* Little marks above the hand as it taps */}
                    {(look.ticks && (hand.tick > 0)) ? (
                        <g transform={`translate(${at[0]} ${at[1] - 15})`} stroke="#ffffff" strokeWidth={1.6} strokeLinecap="round" opacity={hand.tick}>
                            <line x1={-7} y1={-1} x2={-10.5} y2={-5} />
                            <line x1={0}  y1={-3} x2={0}     y2={-8} />
                            <line x1={7}  y1={-1} x2={10.5}  y2={-5} />
                        </g>
                    ) : null}
                </g>
            )) : null}

            {/* -------------------------------------------------------------------------------- */}
            {/* Lid: The Screen's Light Around Its Edge, Its Thickness, Then Its Back */}
            {/* -------------------------------------------------------------------------------- */}
            {look.screenGlow ? (
                <g transform={planeMatrix(shape.across, shape.lid, shape.origin)} opacity={0.5 * open * frame.light}>
                    <rect x={(-W / 2) - 3} y={2} width={W + 6} height={L + 2} rx={ROBOT_LAPTOP_CORNER_R} fill={ROBOT_LAPTOP_SCREEN_LIGHT_HEX} filter={url("bloom")} />
                </g>
            ) : null}
            {[0, 0.5].map((share: number) => (
                <g key={share} transform={planeMatrix(shape.across, shape.lid, movedPoint(shape.origin, shape.lidOut, ROBOT_LAPTOP_LID_T * share))}>
                    <rect x={-W / 2} y={0} width={W} height={L} rx={ROBOT_LAPTOP_CORNER_R} fill={theme.side} stroke={theme.edge} strokeWidth={(share === 0) ? 1.2 : 0} vectorEffect="non-scaling-stroke" />
                </g>
            ))}
            <g transform={planeMatrix(shape.across, shape.lid, lidBack)}>
                <rect x={-W / 2} y={0} width={W} height={L} rx={ROBOT_LAPTOP_CORNER_R} fill={url("lid")} stroke={theme.edge} strokeWidth={1.3} vectorEffect="non-scaling-stroke" />

                {/* A sheen across its upper left, and a pale line inside its top edge */}
                <g clipPath={url("lidclip")}>
                    <polygon points={`${-W / 2},${L} ${-W * 0.12},${L} ${-W * 0.36},${L * 0.3} ${-W / 2},${L * 0.3}`} fill="#ffffff" opacity={0.2} />
                    <line x1={(-W / 2) + ROBOT_LAPTOP_CORNER_R} y1={L - 1.6} x2={(W / 2) - ROBOT_LAPTOP_CORNER_R} y2={L - 1.6} stroke="#ffffff" strokeWidth={1.4} opacity={0.55} />
                </g>

                {/* The logo, glowing in the lights' color (drawn upright: the plane's second direction runs up the lid) */}
                <g transform={`translate(0 ${L * 0.52}) scale(1 -1)`}>
                    {(look.logo === "dot") ? (
                        <>
                            <circle r={15}  fill={url("halo")} />
                            <circle r={6.5} fill={url("logo")} />
                        </>
                    ) : null}
                    {(look.logo === "heart") ? (
                        <>
                            <circle r={17} fill={url("halo")} />
                            <path d={SMILEY_HEART_PATH} transform="scale(8.5)" fill={url("logo")} />
                        </>
                    ) : null}
                    {(look.logo === "face") ? (
                        <>
                            <rect x={-15}  y={-9.5} width={30}  height={19}  rx={8.5} fill="#1a2030" stroke={theme.edge} strokeWidth={1.1} />
                            <rect x={-8.4} y={-5}   width={3.8} height={6.4} rx={1.9} fill={light} />
                            <rect x={4.6}  y={-5}   width={3.8} height={6.4} rx={1.9} fill={light} />
                            <path d="M -3.6 4 Q 0 6.8 3.6 4" fill="none" stroke={light} strokeWidth={1.5} strokeLinecap="round" />
                        </>
                    ) : null}
                </g>
            </g>
        </g>
    );
}
