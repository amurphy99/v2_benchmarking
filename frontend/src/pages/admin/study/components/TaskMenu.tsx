/* The Study Materials page's speech task menu: the tasks, then one's variants.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/TaskMenu`

Two tiers. The first lists the task chat types (Map Task, Cooperative Planning,
Speech Elicitation), each with its own icon and color and how many variants it
has. Picking one lists its variants under all three: its maps, its scenarios, or
its topics, each with the id a protocol's chat step names it by. Picking a
variant shows it in the preview beside the menu, and picking another task
previews that task's first variant.

Bootstrap's rules for buttons and borders outrank Tailwind's classes, so a
task's corners and border color carry the `!` modifier.

*/
import type { ReactElement } from "react";

// From this project
import type { StudyTask                                                } from "@/api";
import      { taskVariantCount, taskVariantLabel                       } from "../libraryLabels";
import      { chatLook                                                 } from "../stepLooks";
import      { MaterialsEntry                                           } from "./MaterialsEntry";
import      { MATERIALS_TAB_PICKED_CLASS, MATERIALS_TAB_UNPICKED_CLASS } from "./MaterialsTabBar";
import      { StepTile                                                 } from "./StepTile";

// Which task variant the page is previewing: its chat type, and the variant's id
export type TaskPick = {chatType: StudyTask["chat_type"]; variant: string};


// ================================================================================
// Task Menu
// ================================================================================
// The task chat types as a second row of tabs, then the picked task's variants
export function TaskMenu({tasks, picked, onPick}: {
    tasks  : StudyTask[];                // Every task chat type with its variants
    picked : TaskPick;                   // The variant being previewed
    onPick : (pick: TaskPick) => void;   // Preview another variant
}): ReactElement {
    // The task whose variants are listed (the page only picks a task the list holds)
    const open = tasks.filter((task: StudyTask) => task.chat_type === picked.chatType)[0];

    return (
        <div className="flex flex-col gap-4">
            {/* -------------------------------------------------------------------------------- */}
            {/* The Tasks */}
            {/* -------------------------------------------------------------------------------- */}
            <div aria-label="Speech tasks" className="flex flex-col gap-2" role="tablist">
                {tasks.map((task: StudyTask) => {
                    const look   = chatLook(task.chat_type);
                    const active = (task.chat_type === picked.chatType);
                    return (
                        <button
                            aria-selected = {active}
                            className     = {`flex w-full items-center gap-3 rounded-lg! border px-3 py-2 text-left cursor-pointer ${active ? MATERIALS_TAB_PICKED_CLASS : MATERIALS_TAB_UNPICKED_CLASS}`}
                            key           = {task.chat_type}
                            onClick       = {() => onPick({chatType: task.chat_type, variant: task.variants[0].id})}
                            role          = "tab"
                            type          = "button"
                        >
                            <StepTile look={look} />
                            <span className="flex min-w-0 flex-col items-start gap-0.5">
                                <span className={`text-sm font-semibold ${active ? "text-admin-text" : "text-admin-subtext"}`}>{look.label}</span>
                                <span className="text-xs text-admin-subtext">{taskVariantCount(task.chat_type, task.variants.length)}</span>
                            </span>
                        </button>
                    );
                })}
            </div>

            {/* -------------------------------------------------------------------------------- */}
            {/* The Picked Task's Variants */}
            {/* -------------------------------------------------------------------------------- */}
            <section className="flex flex-col gap-2 border-t border-admin-border pt-4">
                <div className="text-xs font-semibold uppercase tracking-wide text-admin-subtext">{chatLook(open.chat_type).label} · {taskVariantCount(open.chat_type, open.variants.length)}</div>
                {open.variants.map((variant: StudyTask["variants"][number]) => (
                    <MaterialsEntry
                        current = {variant.id === picked.variant}
                        id      = {variant.id}
                        key     = {variant.id}
                        look    = {chatLook(open.chat_type)}
                        onPick  = {() => onPick({chatType: open.chat_type, variant: variant.id})}
                        title   = {taskVariantLabel(open.chat_type, variant.id)}
                    />
                ))}
            </section>
        </div>
    );
}
