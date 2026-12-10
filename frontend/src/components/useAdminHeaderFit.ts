/* Fit the admin header's top row to its width, one step at a time.
--------------------------------------------------------------------------------
`@frontend/src/components/useAdminHeaderFit`

As the row narrows, its parts give way in a fixed order: first the empty space
around the tabs (they leave the center and slide toward the right edge), then
the end of the title (cut short with an ellipsis), then the whole title, then
the tab names (icons only). The tabs move to a second row only when even their
icons don't fit beside the profile menu. What each step needs is measured from
the row's parts, so the steps follow whichever tabs the user has.

The row marks its parts with `data-fit-part`: `probe` (a zero-height box across
the row, watched for the row's width), `left` (the profile menu and the title;
its right padding is the space before the tabs), `profile`, `title`, `nav`,
`right` (the settings link, or nothing), and `label` on each name that the
icon-only steps hide.

*/
import type { RefCallback                   } from "react";
import      { useCallback, useRef, useState } from "react";
import      { flushSync                     } from "react-dom";

// Steps that keep the tabs on the top row, widest first
const ONE_ROW_FITS = ["full", "shortTitle", "noTitle", "iconTabs"] as const;
type OneRowFit     = typeof ONE_ROW_FITS[number];

// Every step: the one-row steps, then the tabs moved down to a second row
export type AdminHeaderFit = OneRowFit | "twoRows";

// Shortest the cut-short title may get before it is hidden instead, in ems of its own font
const ADMIN_HEADER_TITLE_MIN_EM = 2.5;

// Spare room a wider step needs before the row steps back up to it (no flicker at a step's edge)
const ADMIN_HEADER_STEP_UP_SLACK_PX = 2;

// Whether a step shows the title (whole or cut short), and the names beside the icons
const showsTitle  = (fit: AdminHeaderFit): boolean => (fit === "full") || (fit === "shortTitle");
const showsLabels = (fit: AdminHeaderFit): boolean => (fit !== "iconTabs") && (fit !== "twoRows");

// What the header renders from the fit
interface AdminHeaderFitResult {
    fit        : AdminHeaderFit;               // Step the row is on
    showTitle  : boolean;                      // Title shown (whole or cut short)
    showLabels : boolean;                      // Names shown beside the tab and settings icons
    rowRef     : RefCallback<HTMLDivElement>;  // Attach to the row (watches its probe)
}


// ================================================================================
// Admin Header Fit
// ================================================================================
// Watch the header row's width, and return the widest step that fits it
export function useAdminHeaderFit(): AdminHeaderFitResult {
    const [fit, setFit] = useState<AdminHeaderFit>("full");

    // Step on screen, for measuring between renders (it changes together with `fit`)
    const shownRef = useRef<AdminHeaderFit>("full");

    // Re-fit whenever the row's width changes (`flushSync` shows the new step before the paint)
    const rowRef = useCallback((row: HTMLDivElement): (() => void) => {
        const probe    = row.querySelector<HTMLElement>('[data-fit-part="probe"]')!;
        const observer = new ResizeObserver((): void => {
            const next = pickFit(row, boxWidth(probe), shownRef.current);
            shownRef.current = next;
            flushSync((): void => setFit(next));
        });
        observer.observe(probe);
        return (): void => observer.disconnect();
    }, []);

    return {fit, showTitle: showsTitle(fit), showLabels: showsLabels(fit), rowRef};
}


// --------------------------------------------------------------------------------
// Step Widths
// --------------------------------------------------------------------------------
// Pick the widest step the row has room for (one wider than the step shown needs room to spare)
function pickFit(row: HTMLElement, room: number, shown: AdminHeaderFit): AdminHeaderFit {
    const needs = stepNeeds(row, shown);

    // Steps before the one shown are wider
    let slack = ADMIN_HEADER_STEP_UP_SLACK_PX;
    for (const fit of ONE_ROW_FITS) {
        if (fit === shown) slack = 0;
        if (needs[fit] + slack <= room) return fit;
    }
    return "twoRows";
}

// Width the row needs at each one-row step, measured while `shown` is on screen
function stepNeeds(row: HTMLElement, shown: AdminHeaderFit): Record<OneRowFit, number> {
    // The row's parts (AdminHeader renders each one at every step)
    const part   = (name: string): HTMLElement => row.querySelector<HTMLElement>(`[data-fit-part="${name}"]`)!;
    const labels = Array.from(row.querySelectorAll<HTMLElement>('[data-fit-part="label"]'));
    const left   = getComputedStyle(part("left"));
    const title  = part("title");

    // What the names add: each one's text and the gap before it (both go when the names are hidden)
    const labelsWidth = labels.reduce((sum: number, label: HTMLElement): number => sum + textWidth(label) + parseFloat(getComputedStyle(label.parentElement!).columnGap), 0);

    // Icons only and no title (the tabs and settings link as they are now, less any names shown)
    const iconTabs = boxWidth(part("profile")) + parseFloat(left.paddingRight) + boxWidth(part("nav")) + boxWidth(part("right")) - (showsLabels(shown) ? labelsWidth : 0);
    const noTitle  = iconTabs + labelsWidth;

    // The title adds itself and the gap after the profile menu: all of it, or its shortest cut
    const titleGap = parseFloat(left.columnGap);
    const titleMin = parseFloat(getComputedStyle(title).fontSize) * ADMIN_HEADER_TITLE_MIN_EM;
    return {
        full       : noTitle + titleGap + textWidth(title),
        shortTitle : noTitle + titleGap + titleMin,
        noTitle    : noTitle,
        iconTabs   : iconTabs,
    };
}


// --------------------------------------------------------------------------------
// Measuring
// --------------------------------------------------------------------------------
// Width of an element's box, to the fraction of a pixel
function boxWidth(element: Element): number {
    return element.getBoundingClientRect().width;
}

// Natural width of an element's text, even while it is cut short or hidden for screen readers only
function textWidth(element: Element): number {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().width;
}
