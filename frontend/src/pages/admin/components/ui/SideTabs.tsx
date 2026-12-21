/* A tab switcher over panels that stay mounted, each scrolling on its own.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/ui/SideTabs`

Same look as the monitor page's `LiveSidePanel`, but it takes its tabs from the
page. The first tab starts selected. Every tab stays mounted while hidden, so a
panel keeps its state when you switch back: the robot view's biomarker chart
keeps its selected score, and the avatar demo's controls keep their settings. A
tab's count sits in a badge beside its label, and a label never wraps, so the
switcher keeps one height whatever the count is.

The robot view (`pages/admin/robot_view/`) makes its first tab an empty one, so
the space under its chat history stays clear until a tab is asked for. Where
the chat history is a tab instead, that tab's panel is as tall as the area
(`fill`), so the history fills it and scrolls on its own. The avatar demo page
asks for the `dark` look: its selected tab is filled dark, like every chosen
button on that page.

*/
import type { ReactElement, ReactNode } from "react";
import      { useState                } from "react";

// One tab: its label, an optional count beside it, and what it shows
export type SideTab = {
    id      : string;
    label   : string;
    count?  : number;      // Shown in a badge when above zero (the Biomarkers tab's scores so far)
    fill?   : boolean;     // Make its panel as tall as the area, for content that fills it and scrolls on its own
    content : ReactNode;   // Null for a tab that shows nothing
};


// ================================================================================
// Side Tabs
// ================================================================================
// Tab switcher over an area that scrolls on its own
export default function SideTabs({label, tabs, dark = false}: {
    label : string;      // What the tabs are for, for screen readers
    tabs  : SideTab[];   // In display order; the first one starts selected
    dark? : boolean;     // Fill the selected tab dark, not white (the avatar demo page, whose chosen buttons are dark too)
}): ReactElement {
    const [selected, setSelected] = useState<string>(tabs[0].id);

    return (
        <aside className="h-full min-h-0 flex flex-col gap-2">
            {/* Tab switcher (the highlight is a span: the Bootstrap reset squares off button corners) */}
            <div role="tablist" aria-label={label} className="shrink-0 flex overflow-x-auto rounded-full border border-admin-border bg-admin-muted p-0.5">
                {tabs.map(({id, label, count}: SideTab): ReactElement => (
                    <button key={id} type="button" role="tab" aria-selected={selected === id} onClick={(): void => setSelected(id)} className="flex-auto min-w-0 bg-transparent p-0">
                        <span className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1 text-sm font-medium transition-colors ${(selected === id) ? `${dark ? "bg-admin-text text-white" : "bg-admin-panel text-admin-text"} shadow-sm` : "text-admin-subtext hover:text-admin-text"}`}>
                            {label}
                            {((count !== undefined) && (count > 0)) ? <span className="rounded-full bg-admin-borderStrong px-1.5 text-[11px] font-semibold leading-4 text-admin-subtext">{count}</span> : null}
                        </span>
                    </button>
                ))}
            </div>

            {/* Selected tab, scrolling on its own */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
                {tabs.map(({id, fill, content}: SideTab): ReactElement => (
                    <div key={id} role="tabpanel" hidden={selected !== id} className={fill ? "h-full" : undefined}>{content}</div>
                ))}
            </div>
        </aside>
    );
}
