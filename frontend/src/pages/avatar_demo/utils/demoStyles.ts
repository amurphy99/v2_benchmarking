/* The avatar demo pages' own look: buttons, panels, headings, labels, pickers.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/utils/demoStyles`

Shared by the avatar demo page and the prop preview page under it. Their
controls are plainer than the admin pages': white panels on the page's stone
background, small uppercase headings over each group, thin lines between
groups, and white buttons with a thin border. A button is filled dark when it
is the option chosen, and cyan when it plays a reply or runs a turn
(`admin-cyan`, which also colors the sliders and outlines the controls that
depend on a choice made above them).

Several classes carry `!`. The Bootstrap reset and its same-named utilities
are not in a cascade layer, so they win over a plain Tailwind class: a button's
corners and font size, a `border`'s color, a label's `display`, a link's color
and underline. Sizes written in pixels are the ones Bootstrap's own scale would
change (`px-3`, `mt-3`).

*/
// What every button shares, its two sizes (`small`: a choice's options), and its three fills
const DEMO_BUTTON_BASE  = "cursor-pointer rounded-lg! border leading-snug! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-admin-cyan disabled:cursor-not-allowed disabled:opacity-50";
const DEMO_BUTTON_SIZES = {regular: "px-[11px] py-[5px] text-sm!", small: "px-[9px] py-[4px] text-[13px]!"};
const DEMO_BUTTON_FILLS = {
    plain : "border-admin-borderStrong! bg-admin-panel text-admin-text hover:bg-admin-muted2",   // Anything to click
    on    : "border-admin-text! bg-admin-text text-white",                                       // The option chosen now
    run   : "border-admin-cyan! bg-admin-cyan text-white hover:brightness-110",                  // Plays a reply or runs a turn
};

// How a button is filled
export type DemoButtonFill = keyof typeof DEMO_BUTTON_FILLS;

// A white panel of controls
export const DEMO_PANEL = "rounded-[14px] border border-admin-border! bg-admin-panel p-[16px]";

// A group's heading inside a panel, and the thin line between two groups
export const DEMO_HEADING = "mb-[6px] text-xs font-semibold uppercase tracking-[0.04em] text-admin-subtext";
export const DEMO_DIVIDER = "my-[10px] h-px bg-admin-border";

// Controls that depend on a choice made above them: a white box with a thin cyan outline, its groups one under another
export const DEMO_PROP_BOX = "flex flex-col gap-[8px] rounded-[10px] border border-admin-cyan! bg-admin-panel p-[8px]";

// A control's small label, a line of explanation, and a row of buttons
export const DEMO_LABEL      = "text-xs text-admin-subtext";
export const DEMO_HINT       = "mb-0 text-[13px] text-admin-subtext";
export const DEMO_BUTTON_ROW = "flex flex-wrap gap-[6px]";

// Settings side by side, as many columns as fit
export const DEMO_SETTINGS_GRID = "grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-x-[18px] gap-y-[10px]";

// A drop-down picker, and a slider
export const DEMO_SELECT = "rounded-lg border border-admin-borderStrong! bg-admin-panel px-[8px] py-[4px] text-[13px] text-admin-text disabled:opacity-50";
export const DEMO_SLIDER = "min-w-0 accent-admin-cyan";

// The switch between the two demo pages: its frame, and a page's tab (the page showing is filled in)
export const DEMO_PAGE_SWITCH  = "inline-flex shrink-0 overflow-hidden rounded-lg border border-admin-text!";
export const DEMO_PAGE_TAB     = "px-[14px] py-[5px] text-sm font-semibold no-underline! focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-admin-cyan";
export const DEMO_PAGE_TAB_ON  = "bg-admin-text text-white!";
export const DEMO_PAGE_TAB_OFF = "bg-admin-panel text-admin-text! hover:bg-admin-muted2";


// --------------------------------------------------------------------------------
// Buttons
// --------------------------------------------------------------------------------
// One button's classes
export function demoButton(fill: DemoButtonFill, small: boolean = false): string {
    return `${DEMO_BUTTON_BASE} ${small ? DEMO_BUTTON_SIZES.small : DEMO_BUTTON_SIZES.regular} ${DEMO_BUTTON_FILLS[fill]}`;
}
