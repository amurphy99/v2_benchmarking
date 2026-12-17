/* Made-up content for the Robot's hologram screens: scribbled text and images.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/robot/props/hologramContent`

A screen shows a strip of content longer than itself, moving through its
window. The strip is built once from a seed, so a screen shows the same thing
every frame, and it runs the way the screen's content moves: across (columns of
text and images) or down (rows). Text is scribbled lines, never words, and an
image is a square with a small picture in it.

*/
// One piece of content, placed on the strip
export type HologramBlock =
    | {kind: "text";  d: string; bold: boolean; x: number; y: number; w: number; h: number}
    | {kind: "image"; glyph: HologramGlyph;     x: number; y: number; w: number; h: number};

// The picture in an image square
export type HologramGlyph = "mountain" | "chart" | "face";

// A strip of blocks, and how long it is along the way it moves
export type HologramStrip = {blocks: HologramBlock[]; length: number};

// Line spacing of the scribbled text
const ROBOT_HOLOGRAM_LINE_GAP = 6.4;


// --------------------------------------------------------------------------------
// Scribbles
// --------------------------------------------------------------------------------
// A seeded random number source (mulberry32), so the scribbles hold still between frames
export function seededRandom(seed: number): () => number {
    let state = seed >>> 0;
    return (): number => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t  = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
}

// One line of scribbled "words" from x to x + width at height y, as a path
export function scribbleLine(random: () => number, x: number, y: number, width: number): string {
    let d      = "";
    let cursor = x;
    while (cursor < (x + width) - 3) {
        // One word: a run of small humps, up and down
        const wordWidth = Math.min((x + width) - cursor, 4 + (random() * 13));
        let   along     = 0;
        let   up        = random() < 0.5;
        d += `M ${cursor.toFixed(1)} ${y.toFixed(1)}`;
        while (along < wordWidth) {
            const step   = 1.5 + (random() * 1.3);
            const height = (0.8 + (random() * 1.5)) * (up ? -1 : 1);
            d     += ` q ${(step / 2).toFixed(2)} ${height.toFixed(2)} ${step.toFixed(2)} 0`;
            along += step;
            up     = !up;
        }
        cursor += along + 2.2 + (random() * 2);
    }
    return d;
}

// Lines of text filling a box (the first may be a heading, and the last stops short)
function textBlocks(
    random  : () => number,   // The strip's random source
    x       : number,         // The box's left edge
    y       : number,         // ...and its top
    w       : number,         // Its width
    h       : number,         // ...and its height
    heading : boolean,        // Its first line is a heading: bolder and shorter
): HologramBlock[] {
    const blocks: HologramBlock[] = [];
    const count = Math.max(1, Math.floor(h / ROBOT_HOLOGRAM_LINE_GAP));
    for (let i = 0; i < count; i++) {
        const bold  = heading && (i === 0);
        const share = bold ? (0.45 + (random() * 0.25)) : ((i === count - 1) ? (0.35 + (random() * 0.4)) : (0.78 + (random() * 0.22)));
        const lineY = y + 3 + (i * ROBOT_HOLOGRAM_LINE_GAP);
        blocks.push({kind: "text", d: scribbleLine(random, x, lineY, w * share), bold, x, y: lineY - 3, w: w * share, h: ROBOT_HOLOGRAM_LINE_GAP});
    }
    return blocks;
}

// Which picture an image square shows
function pickGlyph(random: () => number): HologramGlyph {
    const roll = random();
    return (roll < 0.6) ? "mountain" : ((roll < 0.85) ? "chart" : "face");
}


// --------------------------------------------------------------------------------
// Strips
// --------------------------------------------------------------------------------
// A strip that moves across: columns `height` tall, each a stack of text and image squares
export function stripAcross(seed: number, height: number, minLength: number): HologramStrip {
    const random = seededRandom(seed);
    const blocks: HologramBlock[] = [];
    let x = 0;
    while (x < minLength) {
        const w = 32 + (Math.floor(random() * 4) * 6);
        let y         = 0;
        let lastImage = false;

        // Fill the column from the top: a few lines of text, or an image (never two images in a row)
        while (y < (height - ROBOT_HOLOGRAM_LINE_GAP)) {
            const left   = height - y;
            const imageH = w * (0.62 + (random() * 0.2));
            if (!lastImage && (random() < 0.42) && (left >= imageH)) {
                blocks.push({kind: "image", glyph: pickGlyph(random), x, y, w, h: imageH});
                y        += imageH + 5;
                lastImage = true;
            } else {
                const lines = Math.min(Math.floor(left / ROBOT_HOLOGRAM_LINE_GAP), 2 + Math.floor(random() * 5));
                if (lines < 1) break;
                blocks.push(...textBlocks(random, x, y, w, lines * ROBOT_HOLOGRAM_LINE_GAP, random() < 0.6));
                y        += (lines * ROBOT_HOLOGRAM_LINE_GAP) + 4;
                lastImage = false;
            }
        }
        x += w + 8;
    }
    return {blocks, length: x};
}

// A strip that moves down: rows of text `width` wide, some with an image square beside or under them
export function stripDown(seed: number, width: number, minLength: number): HologramStrip {
    const random = seededRandom(seed);
    const blocks: HologramBlock[] = [];
    let y = 0;
    while (y < minLength) {
        const kind = random();
        if (kind < 0.4) {
            const h = ROBOT_HOLOGRAM_LINE_GAP * (3 + Math.floor(random() * 3));
            blocks.push(...textBlocks(random, 0, y, width, h, true));
            y += h + 6;
        } else if (kind < 0.75) {
            const side = Math.min(width * 0.38, 30);
            const left = random() < 0.5;
            const h    = Math.max(side, ROBOT_HOLOGRAM_LINE_GAP * 4);
            blocks.push({kind: "image", glyph: pickGlyph(random), x: left ? 0 : (width - side), y, w: side, h: side});
            blocks.push(...textBlocks(random, left ? (side + 5) : 0, y, width - side - 5, h, false));
            y += h + 6;
        } else {
            const h = width * 0.42;
            blocks.push({kind: "image", glyph: pickGlyph(random), x: 0, y, w: width, h});
            y += h + 6;
        }
    }
    return {blocks, length: y};
}
