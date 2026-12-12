/* Study Materials preview of one speech task variant, in one language.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/TaskPreview`

The header names the variant and what a protocol needs to know about it: its
id, its task, a few numbers, and where it comes from. It also picks the language
the variant is previewed in, as a file's preview does. Under it, each task draws
its own materials: a Map Task map as both maps and their differences, a planning
scenario as the participant's card and the avatar's side, and a speech
elicitation topic as its opening question and angles.

Bootstrap's rules for headings and paragraphs outrank Tailwind's classes, so
their sizes and margins carry the `!` modifier.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";

// From this project
import type { ContentLanguage, PlanningChatType, StudyTask, StudyTaskVariant } from "@/api";
import      { isPlanningChatType                                           } from "@/api";
import      { differingIds, mapDifferences                                 } from "@/components/map_task/mapTaskViews";
import      { Pill                                                         } from "../../components/ui/Pill";
import      { taskVariantLabel                                             } from "../libraryLabels";
import      { chatLook                                                     } from "../stepLooks";
import      { PreviewLanguages                                             } from "./PreviewLanguages";
import      { StepTile                                                     } from "./StepTile";
import      { TaskMapPreview                                               } from "./TaskMapPreview";
import      { TaskScenarioPreview                                          } from "./TaskScenarioPreview";
import      { TaskTopicPreview                                             } from "./TaskTopicPreview";

// One number the header shows about a variant: what it counts, and the count
type TaskFact = {label: string; value: string};

// What the header says about a variant: where it comes from (null when unsaid), and its numbers
type TaskSummary = {description: string | null; facts: TaskFact[]};

// A planning chat type's task: its variants are scenarios, whichever of those chat types it is
type PlanningTask = Extract<StudyTask, {chat_type: PlanningChatType}>;


// ================================================================================
// Task Preview
// ================================================================================
// The variant's details and its language buttons, then its materials
export function TaskPreview({task, variantId, languages}: {
    task      : StudyTask;           // The task the variant belongs to
    variantId : string;              // The variant being previewed
    languages : ContentLanguage[];   // Every content language, English first
}): ReactElement {
    // The language it is previewed in (a language the variant lacks can't be picked)
    const [language, setLanguage] = useState<ContentLanguage>(languages[0]);

    // A variant without the picked language shows its English one
    // (every task's variants list their languages the same way, whatever they hold)
    const variants: StudyTaskVariant<unknown>[] = task.variants;
    const available = Object.keys(pickedVariant(variants, variantId).translations);
    const shown     = available.includes(language) ? language : languages[0];
    const summary   = taskSummary(task, variantId, shown);
    const look      = chatLook(task.chat_type);

    return (
        <section className="rounded-xl border border-admin-border bg-admin-panel shadow-sm">
            {/* -------------------------------------------------------------------------------- */}
            {/* The Variant */}
            {/* -------------------------------------------------------------------------------- */}
            <header className="flex flex-col gap-3 border-b border-admin-border px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                    <StepTile look={look} />
                    <h2 className="m-0! text-lg! font-semibold! text-admin-text">{taskVariantLabel(task.chat_type, variantId)}</h2>
                    <span className="font-mono text-sm text-admin-subtext">{variantId}</span>
                    <Pill variant="accent" value={look.label} />
                    {summary.facts.map(({label, value}: TaskFact) => <Pill key={label} label={label} value={value} />)}
                </div>
                {(summary.description !== null) ? <p className="m-0! text-sm text-admin-subtext">{summary.description}</p> : null}
                <PreviewLanguages languages={languages} available={available} shown={shown} onPick={setLanguage} />
            </header>

            {/* -------------------------------------------------------------------------------- */}
            {/* Its Materials */}
            {/* -------------------------------------------------------------------------------- */}
            <div className="px-4 py-5 md:px-6">
                {(task.chat_type === "map_task")           ? <TaskMapPreview      materials={pickedVariant(task.variants, variantId).translations[shown]} variant={variantId} /> : null}
                {isPlanningTask(task)                      ? <TaskScenarioPreview materials={pickedVariant(task.variants, variantId).translations[shown]} />                     : null}
                {(task.chat_type === "speech_elicitation") ? <TaskTopicPreview    materials={pickedVariant(task.variants, variantId).translations[shown]} />                     : null}
            </div>
        </section>
    );
}


// --------------------------------------------------------------------------------
// One Variant
// --------------------------------------------------------------------------------
// The variant with an id (the page only previews a variant its task has)
function pickedVariant<Materials>(variants: StudyTaskVariant<Materials>[], variantId: string): StudyTaskVariant<Materials> {
    return variants.filter((variant: StudyTaskVariant<Materials>) => variant.id === variantId)[0];
}

// Whether a task is a planning chat type's, so its variants are scenarios
function isPlanningTask(task: StudyTask): task is PlanningTask {
    return isPlanningChatType(task.chat_type);
}

// What the header says about a variant, in the language being previewed
function taskSummary(task: StudyTask, variantId: string, content: string): TaskSummary {
    // A map: its landmarks on each side (the participant's first), how many differ, and its paper
    if (task.chat_type === "map_task") {
        const {description, giver, follower} = pickedVariant(task.variants, variantId).translations[content];
        return {description, facts: [
            {label: "Landmarks",   value: `${giver.landmarks.length} and ${follower.landmarks.length}`},
            {label: "Differences", value: String(differingIds(mapDifferences(giver, follower)).size)  },
            {label: "Paper",       value: giver.shape                                                 },
        ]};
    }

    // A scenario: what there is to agree on, and each side's constraints (the participant's first)
    if (isPlanningTask(task)) {
        const {description, card, avatar, items} = pickedVariant(task.variants, variantId).translations[content];
        return {description, facts: [
            {label: "Items to agree", value: String(items.length)                                         },
            {label: "Constraints",    value: `${card.constraints.length} and ${avatar.constraints.length}`},
        ]};
    }

    // A topic says nothing of where it comes from
    const {angles} = pickedVariant(task.variants, variantId).translations[content];
    return {description: null, facts: [{label: "Fresh angles", value: String(angles.length)}]};
}
