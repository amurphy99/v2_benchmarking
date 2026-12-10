/* Study Materials preview of one planning scenario: the card, and both sides.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/TaskScenarioPreview`

The participant's card is drawn by the chat page's own component, exactly as a
chat first shows it: their brief, their private constraints, and a blank line
per item. Beside it is the avatar's own brief and constraints, which no
participant ever sees, and what the two have to agree on, with the other names
the avatar listens for. The lines the avatar opens and closes the task with
follow. Everything is in the language being previewed.

Bootstrap's rules for headings, paragraphs, and lists outrank Tailwind's
classes, so their sizes, margins, and padding carry the `!` modifier.

*/
import type { ReactElement } from "react";

// From this project
import type { PlanningMaterials } from "@/api";
import        PlanningCardPanel   from "@/pages/chat/components/PlanningCardPanel";
import      { TaskSpokenLines   } from "./TaskSpokenLines";

// One item the two have to agree on
type ScenarioItem = PlanningMaterials["items"][number];

// A block's heading, and the note beside it
const SCENARIO_HEADING_CLASS = "mb-2 text-sm font-semibold text-admin-text";
const SCENARIO_NOTE_CLASS    = "font-normal text-admin-subtext";


// ================================================================================
// Task Scenario Preview
// ================================================================================
// The participant's card beside the avatar's side and the items, then the avatar's lines
export function TaskScenarioPreview({materials}: {
    materials : PlanningMaterials;   // The scenario in the language being previewed
}): ReactElement {
    const {card, avatar, items, lines} = materials;

    return (
        <div className="flex flex-col gap-6">
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
                {/* -------------------------------------------------------------------------------- */}
                {/* The Participant's Card */}
                {/* -------------------------------------------------------------------------------- */}
                <div>
                    <div className={SCENARIO_HEADING_CLASS}>The participant's card <span className={SCENARIO_NOTE_CLASS}>· as it looks when the chat starts</span></div>
                    <div className="rounded-xl bg-chat-surface p-4"><PlanningCardPanel card={card} /></div>
                </div>

                <div className="flex flex-col gap-5">
                    {/* -------------------------------------------------------------------------------- */}
                    {/* The Avatar's Side */}
                    {/* -------------------------------------------------------------------------------- */}
                    <div>
                        <div className={SCENARIO_HEADING_CLASS}>The avatar's side <span className={SCENARIO_NOTE_CLASS}>· never shown to the participant</span></div>
                        <section className="rounded-xl border border-dashed border-admin-borderStrong bg-slate-50 p-4">
                            <p className="mb-3! text-sm text-admin-text">{avatar.brief}</p>
                            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-admin-subtext">Only the avatar knows these</div>
                            <ul className="mb-0! list-disc space-y-1.5 pl-5! text-sm text-admin-text">
                                {avatar.constraints.map((text: string) => <li key={text}>{text}</li>)}
                            </ul>
                        </section>
                    </div>

                    {/* -------------------------------------------------------------------------------- */}
                    {/* What the Two Agree On */}
                    {/* -------------------------------------------------------------------------------- */}
                    <section>
                        <h3 className="mb-2! text-sm! font-semibold! text-admin-text">What the two have to agree on</h3>
                        <div className="flex flex-wrap gap-2">
                            {items.map((item: ScenarioItem, index: number) => (
                                <div className="rounded-lg border border-admin-border bg-admin-panel px-3 py-2" key={item.id}>
                                    <div className="text-sm font-semibold text-admin-text">{index + 1}. {item.label}</div>
                                    {(item.also_called.length > 0) ? <div className="text-xs text-admin-subtext">also heard as: {item.also_called.join(", ")}</div> : null}
                                </div>
                            ))}
                        </div>
                    </section>
                </div>
            </div>

            {/* -------------------------------------------------------------------------------- */}
            {/* The Avatar's Lines */}
            {/* -------------------------------------------------------------------------------- */}
            <TaskSpokenLines lines={[
                {label: "What the task is",       text: lines.about  },
                {label: "How it works",           text: lines.rules  },
                {label: "First line of the task", text: lines.start  },
                {label: "Last line",              text: lines.closing},
            ]} />
        </div>
    );
}
