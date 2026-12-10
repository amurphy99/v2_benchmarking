/* Study Materials preview of one speech elicitation topic: opening and angles.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/TaskTopicPreview`

A speech elicitation chat has no card or map. The avatar opens with one light
question, in the chat's language, and keeps the participant talking. This shows
that opening, and the fresh angles the avatar can turn to when a thread runs
dry. The angles are part of the avatar's prompt, so they are English in every
language.

Bootstrap's rules for headings, paragraphs, and lists outrank Tailwind's
classes, so their sizes, margins, and padding carry the `!` modifier.

*/
import type { ReactElement         } from "react";
import      { LuMessageSquareQuote } from "react-icons/lu";

// From this project
import type { ElicitationMaterials } from "@/api";

// A block's heading, and the note beside it
const TOPIC_HEADING_CLASS = "m-0! text-sm! font-semibold! text-admin-text";
const TOPIC_NOTE_CLASS    = "font-normal text-admin-subtext";


// --------------------------------------------------------------------------------
// Task Topic Preview
// --------------------------------------------------------------------------------
// The opening question as the avatar says it, then the angles it can turn to
export function TaskTopicPreview({materials}: {
    materials : ElicitationMaterials;   // The topic in the language being previewed
}): ReactElement {
    return (
        <div className="flex flex-col gap-6">
            {/* The avatar's first words */}
            <section className="flex flex-col gap-2">
                <h3 className={TOPIC_HEADING_CLASS}>The opening question <span className={TOPIC_NOTE_CLASS}>· the avatar's first words</span></h3>
                <div className="flex gap-3 rounded-xl bg-chat-surface px-5 py-4">
                    <LuMessageSquareQuote aria-hidden="true" className="mt-1 shrink-0 text-chat-accent" size={22} />
                    <p className="m-0! text-lg leading-snug text-chat-text">{materials.opening}</p>
                </div>
            </section>

            {/* Where it can take the talk next */}
            <section className="flex flex-col gap-2">
                <h3 className={TOPIC_HEADING_CLASS}>Fresh angles <span className={TOPIC_NOTE_CLASS}>· where the avatar can take the talk when a thread runs dry</span></h3>
                <ul className="m-0! grid list-none gap-2 pl-0! md:grid-cols-2">
                    {materials.angles.map((angle: string) => (
                        <li className="rounded-lg border border-admin-border bg-admin-panel px-3 py-2 text-sm text-admin-text" key={angle}><span className="text-admin-subtext">Ask about </span>{angle}</li>
                    ))}
                </ul>
                <p className="m-0! text-xs text-admin-subtext">The angles go in the avatar's prompt, so they are in English in every language. This task has nothing to finish: the participant ends the chat.</p>
            </section>
        </div>
    );
}
