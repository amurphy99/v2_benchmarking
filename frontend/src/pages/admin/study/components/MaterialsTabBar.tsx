/* The Study Materials page's tab bar: questionnaires, speech tasks, info pages.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/MaterialsTabBar`

Three tiles over the page's list, one per group of materials. Each shows its
group's icon in its color (the one a protocol's timeline draws that kind of step
with), the group's name, and how many items it holds. The picked tile is
outlined, and the list under the bar shows that group.

Bootstrap's rules for buttons and borders outrank Tailwind's classes, so a
tile's corners, border color, and text size carry the `!` modifier.

*/
import type { ReactElement } from "react";

// From this project
import type { MaterialsTab                                           } from "../libraryLabels";
import      { MATERIALS_TAB_LABELS, MATERIALS_TABS                   } from "../libraryLabels";
import type { StepLook                                               } from "../stepLooks";
import      { QUESTIONNAIRE_LOOK, SPEECH_TASK_LOOK, TEXT_PAGE_LOOKS  } from "../stepLooks";
import      { StepTile                                               } from "./StepTile";

// Each group's icon and colors (the info pages take the instructions' look)
const MATERIALS_TAB_LOOKS: Record<MaterialsTab, StepLook> = {
    questionnaires : QUESTIONNAIRE_LOOK,
    tasks          : SPEECH_TASK_LOOK,
    pages          : TEXT_PAGE_LOOKS.instructions,
};

// A tab's frame when picked, and when not (the speech task menu's tabs share them)
export const MATERIALS_TAB_PICKED_CLASS   = "border-admin-accent! bg-admin-panel shadow-sm ring-1 ring-admin-accent";
export const MATERIALS_TAB_UNPICKED_CLASS = "border-admin-border! bg-admin-muted2 hover:bg-admin-panel";


// --------------------------------------------------------------------------------
// Materials Tab Bar
// --------------------------------------------------------------------------------
// One tile per group, the picked one outlined
export function MaterialsTabBar({tab, counts, onPick}: {
    tab    : MaterialsTab;                    // The group being listed
    counts : Record<MaterialsTab, number>;    // How many items each group holds
    onPick : (tab: MaterialsTab) => void;     // List another group
}): ReactElement {
    return (
        <div aria-label="Kinds of study material" className="grid grid-cols-3 gap-2" role="tablist">
            {MATERIALS_TABS.map((each: MaterialsTab) => (
                <button
                    aria-selected = {each === tab}
                    className     = {`flex flex-col items-center gap-1.5 rounded-xl! border px-2 py-2.5 text-center cursor-pointer ${(each === tab) ? MATERIALS_TAB_PICKED_CLASS : MATERIALS_TAB_UNPICKED_CLASS}`}
                    key           = {each}
                    onClick       = {() => onPick(each)}
                    role          = "tab"
                    type          = "button"
                >
                    <StepTile look={MATERIALS_TAB_LOOKS[each]} />
                    <span className={`text-xs! font-semibold leading-tight ${(each === tab) ? "text-admin-text" : "text-admin-subtext"}`}>{MATERIALS_TAB_LABELS[each]}</span>
                    <span className="text-[11px] text-admin-subtext">{counts[each]}</span>
                </button>
            ))}
        </div>
    );
}
