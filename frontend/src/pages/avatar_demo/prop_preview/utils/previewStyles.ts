/* The prop preview page's own look: its buttons, panels, headings, and labels.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/utils/previewStyles`

The page's controls are plainer than the admin pages': white panels on the
page's stone background, small uppercase headings over each group, thin lines
between groups, and white buttons with a thin border. A button is filled dark
when it is the option chosen, and cyan when it starts a turn (`admin-cyan`,
which also colors the sliders and outlines the controls that depend on the prop
chosen).

Several classes carry `!`. The Bootstrap reset and its same-named utilities
are not in a cascade layer, so they win over a plain Tailwind class: a button's
corners and font size, a `border`'s color, a label's `display`. Sizes written
in pixels are the ones Bootstrap's own scale would change (`px-3`, `mt-3`).

*/
// What every button shares, its two sizes (`small`: a choice's options), and its three fills
const PREVIEW_BUTTON_BASE  = "cursor-pointer rounded-lg! border leading-snug! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-admin-cyan disabled:cursor-not-allowed disabled:opacity-50";
const PREVIEW_BUTTON_SIZES = {regular: "px-[11px] py-[5px] text-sm!", small: "px-[9px] py-[4px] text-[13px]!"};
const PREVIEW_BUTTON_FILLS = {
    plain : "border-admin-borderStrong! bg-admin-panel text-admin-text hover:bg-admin-muted2",   // Anything to click
    on    : "border-admin-text! bg-admin-text text-white",                                       // The option chosen now
    run   : "border-admin-cyan! bg-admin-cyan text-white hover:brightness-110",                  // Starts a turn
};

// How a button is filled
export type PreviewButtonFill = keyof typeof PREVIEW_BUTTON_FILLS;

// A white panel of controls
export const PREVIEW_PANEL = "rounded-[14px] border border-admin-border! bg-admin-panel p-[16px]";

// A group's heading inside a panel, and the thin line between two groups
export const PREVIEW_HEADING = "mb-[6px] text-xs font-semibold uppercase tracking-[0.04em] text-admin-subtext";
export const PREVIEW_DIVIDER = "my-[10px] h-px bg-admin-border";

// The controls that depend on the prop chosen: a white box with a thin cyan outline, its groups one under another
export const PREVIEW_PROP_BOX = "flex flex-col gap-[8px] rounded-[10px] border border-admin-cyan! bg-admin-panel p-[8px]";

// A control's small label, a line of explanation, and a row of buttons
export const PREVIEW_LABEL = "text-xs text-admin-subtext";
export const PREVIEW_HINT  = "mb-0 text-[13px] text-admin-subtext";
export const PREVIEW_ROW   = "flex flex-wrap gap-[6px]";

// Settings side by side, as many columns as fit
export const PREVIEW_SETTINGS_GRID = "grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-x-[18px] gap-y-[10px]";


// --------------------------------------------------------------------------------
// Buttons
// --------------------------------------------------------------------------------
// One button's classes
export function previewButton(fill: PreviewButtonFill, small: boolean = false): string {
    return `${PREVIEW_BUTTON_BASE} ${small ? PREVIEW_BUTTON_SIZES.small : PREVIEW_BUTTON_SIZES.regular} ${PREVIEW_BUTTON_FILLS[fill]}`;
}
