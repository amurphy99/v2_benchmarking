/* One setting on the protocol designer: its name and hint, beside its control.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/StepSetting`

Every setting of a step, and of the protocol itself, is one of these rows, so
they line up down the page. Where the control goes is the row's `layout`: a
switch sits at the row's end, a box sits beside the text on a wide screen, and
a dropdown in a narrow column goes under the text, where it has the column's
whole width.

*/
import type { ReactElement, ReactNode } from "react";

// Where a setting's control goes: at the row's end, beside the text, or always under the text
// (beside the text turns into under it on a narrow screen)
export type SettingLayout = "end" | "beside" | "below";

// Dropdowns and boxes on the designer, as wide as their layout gives them
// (`!`: Bootstrap's own font size, and a disabled dropdown's opacity, outrank Tailwind's classes)
export const STEP_FIELD_CLASS = "w-full rounded-md border border-admin-border bg-admin-panel px-3 py-2 text-sm! text-admin-text disabled:opacity-60!";

// Each layout's classes: the row, and what holds the control
const SETTING_LAYOUTS: Record<SettingLayout, {row: string; control: string}> = {
    end    : {row: "flex items-start justify-between gap-x-4",                                     control: "shrink-0"               },
    beside : {row: "flex flex-col gap-x-4 gap-y-2 sm:flex-row sm:items-center sm:justify-between", control: "w-full shrink-0 sm:w-96"},
    below  : {row: "flex flex-col gap-y-2",                                                        control: "w-full max-w-xl"        },
};


// --------------------------------------------------------------------------------
// Step Setting
// --------------------------------------------------------------------------------
// The setting's name and hint, and its control where the layout puts it
export function StepSetting({label, hint, layout = "end", children}: {
    label    : string;                      // What the setting is
    hint?    : string | undefined;          // One line under the name
    layout?  : SettingLayout | undefined;   // Where the control goes (at the row's end unless given)
    children : ReactNode;                   // The control
}): ReactElement {
    return (
        <div className={SETTING_LAYOUTS[layout].row}>
            <div className="min-w-0">
                <div className="text-sm font-medium text-admin-text">{label}</div>
                {(hint === undefined) ? null : <div className="mt-0.5 text-xs text-admin-subtext">{hint}</div>}
            </div>
            <div className={SETTING_LAYOUTS[layout].control}>{children}</div>
        </div>
    );
}
