/* A step's icon in its color, on its shape: the mark for what kind it is.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/StepTile`

Every study page draws a step the same way, so the kinds are learned once: a
timeline row, a protocol card's strip, the legend, the add buttons, and the
Library's list all use this, at the size that fits. A speech task's icon sits
on a rounded square and a questionnaire's on a circle. A text page's icon has
nothing behind it, and is drawn larger so it still fills its place
(`stepLooks.ts`).

*/
import type { ReactElement } from "react";

// From this project
import type { StepLook, StepShape } from "../stepLooks";

// How big a tile is: on a row, in a card's strip, or inside a button or a line of text
export type StepTileSize = "lg" | "md" | "sm";

// Each size's box, a square's corners at that size, and its icon's size on a shape and alone
const STEP_TILE_SIZES: Record<StepTileSize, {box: string; corners: string; icon: number; bare: number}> = {
    lg : {box: "h-9 w-9", corners: "rounded-lg", icon: 20, bare: 28},
    md : {box: "h-7 w-7", corners: "rounded-md", icon: 16, bare: 22},
    sm : {box: "h-5 w-5", corners: "rounded",    icon: 13, bare: 17},
};

// The red ring around a step that can't run
const STEP_TILE_FLAG_CLASS = "ring-2 ring-red-500 ring-offset-1";


// --------------------------------------------------------------------------------
// Step Tile
// --------------------------------------------------------------------------------
// The step's icon on its shape (with `title`, it names its step when pointed at)
export function StepTile({look, size = "lg", title, flagged = false}: {
    look     : StepLook;                    // The step's icon, colors, and shape
    size?    : StepTileSize | undefined;    // How big it is (a row's size unless given)
    title?   : string | undefined;          // What pointing at it says (without one, the text beside it says what it is)
    flagged? : boolean | undefined;         // Ring it in red: the step can't run as it is
}): ReactElement {
    const {box, corners, icon, bare} = STEP_TILE_SIZES[size];
    const Icon                       = look.icon;

    // Each shape's outline (a bare icon keeps a square's, for the red ring to follow)
    const outlines: Record<StepShape, string> = {square: corners, circle: "rounded-full", bare: corners};

    return (
        <span
            aria-hidden = {title === undefined}
            aria-label  = {title}
            className   = {`inline-flex shrink-0 items-center justify-center ${box} ${outlines[look.shape]} ${look.tile} ${flagged ? STEP_TILE_FLAG_CLASS : ""}`}
            role        = {(title === undefined) ? undefined : "img"}
            title       = {title}
        >
            <Icon aria-hidden="true" size={(look.shape === "bare") ? bare : icon} />
        </span>
    );
}
