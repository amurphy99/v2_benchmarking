/* Draw one of the Robot's hologram screens: its glass, content, and border.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/robot/render_2d/RobotHologramPanel2D`

A see-through panel in its own units (0 to its width across, 0 to its height
down): a soft bloom behind tinted glass with faint scan lines, a header (a
small mark, a scribbled title, three dots), the content showing through a
window, a scroll bar, and a bright border with corner marks. Everything bright
is one color and glows.

The content is a strip longer than the window (`props/hologramContent`), drawn
twice so it wraps. It moves by the screen's `travel`, which only grows while
the avatar looks at the screen: sideways, upward, or a page at a time. A screen
that is looked at is also brighter. While it opens or closes by a scan line,
only the part above the line is drawn.

*/
import type { ReactElement   } from "react";
import      { useId, useMemo } from "react";

// From this project
import      { clampRange, smoothstep                                    } from "@/pages/common/avatar/smiley/actions/faceMotions";
import type { HologramBlock, HologramStrip                              } from "../props/hologramContent";
import      { scribbleLine, seededRandom, stripAcross, stripDown        } from "../props/hologramContent";
import type { RobotHologramFit, RobotHologramLook, RobotHologramScroll  } from "../props/hologramLook";
import      { ROBOT_HOLOGRAM_COLORS                                     } from "../props/hologramLook";
import type { RobotHologramScreen                                       } from "../props/robotProps";

// Inside a screen: its padding, the header's height, the footer's, and its corner rounding
const ROBOT_HOLOGRAM_PAD      = 6;
const ROBOT_HOLOGRAM_HEADER_H = 12;
const ROBOT_HOLOGRAM_FOOTER_H = 7;
const ROBOT_HOLOGRAM_CORNER_R = 5;

// A page at a time: how much travel one page takes, and the last share of it spent sliding to the next
const ROBOT_HOLOGRAM_PAGE_TRAVEL = 18;
const ROBOT_HOLOGRAM_PAGE_SLIDE  = 0.28;

// How bright a screen is when it isn't looked at (a look takes it to full)
const ROBOT_HOLOGRAM_UNFOCUSED = 0.6;


// ================================================================================
// Robot Hologram Panel (2D)
// ================================================================================
// One screen's drawing, filling the element it is in
export default function RobotHologramPanel2D({screen, look, fit, scroll, seed, timeSec, reveal, scan}: {
    // The screen
    screen : RobotHologramScreen;   // What it is doing this frame (how looked at it is, how far its content has moved)
    look   : RobotHologramLook;     // How the screens look
    fit    : RobotHologramFit;      // Its size, in face units

    // Its content
    scroll : RobotHologramScroll;   // How its content moves
    seed   : number;                // Which made-up content it shows

    // This frame
    timeSec : number;          // The face controller's clock (its flicker and scan lines follow it)
    reveal  : number;          // How much of its header and content shows, 0 to 1
    scan    : number | null;   // A scan line's place down it while it opens that way (null otherwise)
}): ReactElement {
    // Paint ids, unique per screen on the page (React's ids may hold characters `url(#...)` rejects)
    const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
    const id     = (name: string): string => `robot-hologram-${name}-${baseId}`;
    const url    = (name: string): string => `url(#${id(name)})`;

    const {w, h}             = fit;
    const {focus, travel}    = screen;
    const {line, glow, tint} = ROBOT_HOLOGRAM_COLORS[look.color];

    // --------------------------------------------------------------------------------
    // Content
    // --------------------------------------------------------------------------------
    // The content's window, and the strip that runs through it (built once for a size)
    const up     = (scroll === "up");
    const innerX = ROBOT_HOLOGRAM_PAD;
    const innerY = ROBOT_HOLOGRAM_HEADER_H + 4;
    const innerW = w - (2 * ROBOT_HOLOGRAM_PAD);
    const innerH = h - innerY - ROBOT_HOLOGRAM_FOOTER_H;
    const strip  = useMemo((): HologramStrip => up ? stripDown(seed, innerW - 4, innerH * 5) : stripAcross(seed, innerH, innerW * 4), [up, seed, innerW, innerH]);

    // The header's title, scribbled once
    const title = useMemo((): string => scribbleLine(seededRandom(seed + 77), ROBOT_HOLOGRAM_PAD + 9, 7.2, w * 0.34), [seed, w]);

    // Where the strip is: a steady move, or a page at a time (and how far through it that is, for the scroll bar)
    const along    = (scroll === "page") ? pagedTravel(travel, innerW + 8) : travel;
    const offset   = ((along % strip.length) + strip.length) % strip.length;
    const progress = offset / strip.length;

    // --------------------------------------------------------------------------------
    // Light
    // --------------------------------------------------------------------------------
    // Looked at, it is brighter; a slow flicker either way
    const flicker = 0.94 + (0.06 * Math.sin((timeSec * 23) + seed) * Math.sin(timeSec * 7.3));
    const bright  = (ROBOT_HOLOGRAM_UNFOCUSED + ((1 - ROBOT_HOLOGRAM_UNFOCUSED) * focus)) * flicker;
    const rgba    = (alpha: number): string => `rgba(${tint[0]}, ${tint[1]}, ${tint[2]}, ${alpha})`;

    // The glass: a tinted pane, bare (a frame only), or a darker console
    const fill  = (look.glass === "glass") ? [rgba(0.24), rgba(0.10)] : ((look.glass === "frame") ? [rgba(0.07), rgba(0.02)] : ["rgba(10, 26, 66, 0.82)", "rgba(8, 18, 48, 0.72)"]);
    const scanY = (scan === null) ? h : (scan * h);

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="100%" style={{overflow: "visible", display: "block"}}>
            {/* -------------------------------------------------------------------------------- */}
            {/* Gradients, Glows, and Clips */}
            {/* -------------------------------------------------------------------------------- */}
            <defs>
                <linearGradient id={id("fill")} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%"   stopColor={fill[0]} />
                    <stop offset="100%" stopColor={fill[1]} />
                </linearGradient>
                <filter id={id("glow")} x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="1.5" result="blur" />
                    <feMerge>
                        <feMergeNode in="blur"          />
                        <feMergeNode in="blur"          />
                        <feMergeNode in="SourceGraphic" />
                    </feMerge>
                </filter>
                <filter id={id("soft")} x="-10%" y="-10%" width="120%" height="120%">
                    <feGaussianBlur stdDeviation="0.9" result="blur" />
                    <feMerge>
                        <feMergeNode in="blur"          />
                        <feMergeNode in="SourceGraphic" />
                    </feMerge>
                </filter>
                <filter id={id("bloom")} x="-30%" y="-30%" width="160%" height="160%">
                    <feGaussianBlur stdDeviation="7" />
                </filter>
                <clipPath id={id("inner")}>
                    <rect x={innerX} y={innerY} width={innerW} height={innerH} />
                </clipPath>
                <clipPath id={id("scan")}>
                    <rect x={-10} y={-10} width={w + 20} height={scanY + 10} />
                </clipPath>
                <pattern id={id("lines")} width="4" height="3" patternUnits="userSpaceOnUse" patternTransform={`translate(0 ${(timeSec * 4) % 3})`}>
                    <rect width="4" height="1" fill={line} opacity="0.07" />
                </pattern>
            </defs>

            <g clipPath={url("scan")} opacity={bright}>
                {/* -------------------------------------------------------------------------------- */}
                {/* Glass */}
                {/* -------------------------------------------------------------------------------- */}
                {/* A soft bloom behind it, then the glass and its scan lines */}
                <rect x={0} y={0} width={w} height={h} rx={ROBOT_HOLOGRAM_CORNER_R} fill={glow} opacity={0.16 + (0.1 * focus)} filter={url("bloom")} />
                <rect x={0} y={0} width={w} height={h} rx={ROBOT_HOLOGRAM_CORNER_R} fill={url("fill")}  />
                <rect x={0} y={0} width={w} height={h} rx={ROBOT_HOLOGRAM_CORNER_R} fill={url("lines")} />

                {/* -------------------------------------------------------------------------------- */}
                {/* Header and Content */}
                {/* -------------------------------------------------------------------------------- */}
                {/* Header: a small mark, a title, and three dots */}
                <g opacity={reveal} filter={url("glow")}>
                    <rect x={ROBOT_HOLOGRAM_PAD} y={3.6} width={5.4} height={5.4} rx={1.2} fill="none" stroke={line} strokeWidth={1} />
                    <path d={title} fill="none" stroke={line} strokeWidth={1.5} strokeLinecap="round" />
                    {[0, 1, 2].map((i: number) => <circle key={i} cx={w - ROBOT_HOLOGRAM_PAD - 1.2 - (i * 4.4)} cy={6.3} r={1.15} fill={line} opacity={(i === 0) ? 1 : 0.55} />)}
                    <line x1={ROBOT_HOLOGRAM_PAD} y1={ROBOT_HOLOGRAM_HEADER_H} x2={w - ROBOT_HOLOGRAM_PAD} y2={ROBOT_HOLOGRAM_HEADER_H} stroke={line} strokeWidth={0.7} opacity={0.5} />
                </g>

                {/* Content: the strip through its window, drawn twice so it wraps */}
                <g clipPath={url("inner")} opacity={reveal}>
                    <g filter={url("soft")}>
                        {[0, 1].map((copy: number) => (
                            <g key={copy} transform={up ? `translate(${innerX + 2} ${innerY + (copy * strip.length) - offset})` : `translate(${innerX + (copy * strip.length) - offset} ${innerY})`}>
                                {blocksInWindow(strip, !up, (copy * strip.length) - offset, up ? innerH : innerW).map((block: HologramBlock, i: number) => (block.kind === "text") ? (
                                    <path key={i} d={block.d} fill="none" stroke={line} strokeWidth={block.bold ? 1.5 : 0.85} strokeLinecap="round" opacity={block.bold ? 1 : 0.88} />
                                ) : (
                                    <g key={i}>
                                        <rect x={block.x} y={block.y} width={block.w} height={block.h} rx={1.6} fill={line} fillOpacity={0.17} stroke={line} strokeWidth={0.9} />
                                        <path d={glyphPath(block)} fill="none" stroke={line} strokeWidth={0.9} strokeLinecap="round" strokeLinejoin="round" opacity={0.85} />
                                    </g>
                                ))}
                            </g>
                        ))}
                    </g>
                </g>

                {/* Scroll bar: down the right side, or along the bottom */}
                {up ? (
                    <g opacity={reveal}>
                        <line x1={w - 3.2} y1={innerY}                              x2={w - 3.2} y2={innerY + innerH}                                              stroke={line} strokeWidth={0.8} opacity={0.25} />
                        <line x1={w - 3.2} y1={innerY + (progress * innerH * 0.72)} x2={w - 3.2} y2={innerY + (progress * innerH * 0.72) + (innerH * 0.28)} stroke={line} strokeWidth={1.6} strokeLinecap="round" />
                    </g>
                ) : (
                    <g opacity={reveal}>
                        <line x1={ROBOT_HOLOGRAM_PAD}                              y1={h - 3.6} x2={w - ROBOT_HOLOGRAM_PAD}                                              y2={h - 3.6} stroke={line} strokeWidth={0.8} opacity={0.25} />
                        <line x1={ROBOT_HOLOGRAM_PAD + (progress * innerW * 0.72)} y1={h - 3.6} x2={ROBOT_HOLOGRAM_PAD + (progress * innerW * 0.72) + (innerW * 0.28)} y2={h - 3.6} stroke={line} strokeWidth={1.6} strokeLinecap="round" />
                    </g>
                )}

                {/* -------------------------------------------------------------------------------- */}
                {/* Border */}
                {/* -------------------------------------------------------------------------------- */}
                {/* The border and its corner marks (a bare frame keeps only its top and bottom rules and bigger corners) */}
                <g filter={url("glow")} fill="none" stroke={line} strokeLinecap="round">
                    {(look.glass === "frame") ? (
                        <>
                            <line x1={12} y1={0} x2={w - 12} y2={0} strokeWidth={0.8} opacity={0.6} />
                            <line x1={12} y1={h} x2={w - 12} y2={h} strokeWidth={0.8} opacity={0.6} />
                        </>
                    ) : <rect x={0} y={0} width={w} height={h} rx={ROBOT_HOLOGRAM_CORNER_R} strokeWidth={1.15} />}
                    <path d={cornerMarks(w, h, (look.glass === "frame") ? 12 : 6.5)} strokeWidth={(look.glass === "frame") ? 1.8 : 2} />
                </g>
            </g>

            {/* The scan line itself, while the screen opens or closes that way */}
            {((scan !== null) && (scan < 0.995)) ? <line x1={-4} y1={scanY} x2={w + 4} y2={scanY} stroke={line} strokeWidth={1.6} filter={url("glow")} /> : null}
        </svg>
    );
}


// --------------------------------------------------------------------------------
// Content Helpers
// --------------------------------------------------------------------------------
// The blocks of one copy of the strip that are in (or just beside) the window
function blocksInWindow(strip: HologramStrip, across: boolean, shift: number, windowLength: number): HologramBlock[] {
    return strip.blocks.filter((block: HologramBlock): boolean => {
        const start = (across ? block.x : block.y) + shift;
        const size  = across ? block.w : block.h;
        return ((start + size) > -4) && (start < (windowLength + 4));
    });
}

// The little picture inside an image square: mountains under a sun, a bar chart, or a head and shoulders
function glyphPath(block: HologramBlock & {kind: "image"}): string {
    const {x, y, w, h, glyph} = block;
    const at = (u: number, v: number): string => `${(x + (u * w)).toFixed(1)} ${(y + (v * h)).toFixed(1)}`;
    if (glyph === "mountain") {
        const r = Math.min(w, h) * 0.08;
        return `M ${at(0.1, 0.84)} L ${at(0.36, 0.42)} L ${at(0.54, 0.68)} L ${at(0.68, 0.52)} L ${at(0.9, 0.84)} M ${(x + (0.74 * w) + r).toFixed(1)} ${(y + (0.27 * h)).toFixed(1)} a ${r} ${r} 0 1 0 ${-2 * r} 0 a ${r} ${r} 0 1 0 ${2 * r} 0`;
    }
    if (glyph === "chart") {
        return `M ${at(0.16, 0.84)} L ${at(0.16, 0.5)} M ${at(0.38, 0.84)} L ${at(0.38, 0.28)} M ${at(0.6, 0.84)} L ${at(0.6, 0.58)} M ${at(0.82, 0.84)} L ${at(0.82, 0.38)}`;
    }
    const r = Math.min(w, h) * 0.14;
    return `M ${(x + (0.5 * w) + r).toFixed(1)} ${(y + (0.38 * h)).toFixed(1)} a ${r} ${r} 0 1 0 ${-2 * r} 0 a ${r} ${r} 0 1 0 ${2 * r} 0 M ${at(0.24, 0.86)} Q ${at(0.5, 0.48)} ${at(0.76, 0.86)}`;
}

// Short L-shaped marks at the four corners
function cornerMarks(w: number, h: number, length: number): string {
    return [
        `M 0 ${length} V 0 H ${length}`,
        `M ${w - length} 0 H ${w} V ${length}`,
        `M ${w} ${h - length} V ${h} H ${w - length}`,
        `M ${length} ${h} H 0 V ${h - length}`,
    ].join(" ");
}

// Travel turned into pages: it rests on a page, then slides to the next
function pagedTravel(travel: number, page: number): number {
    const at    = travel / ROBOT_HOLOGRAM_PAGE_TRAVEL;
    const whole = Math.floor(at);
    const slide = smoothstep(clampRange(((at - whole) - (1 - ROBOT_HOLOGRAM_PAGE_SLIDE)) / ROBOT_HOLOGRAM_PAGE_SLIDE, 0, 1));
    return (whole + slide) * page;
}
