/* One questionnaire as a participant fills it in: heading, sections, questions.
--------------------------------------------------------------------------------
`@frontend/src/components/study/QuestionnaireForm`

The form draws a questionnaire in the participant pages' colors and large type.
The page that shows it owns the answers (by item id; an unanswered item has no
entry) and any errors, and adds its own button under the form. The researchers'
Study Materials page shows the same form as its preview. The few words the form
adds of its own come from the page too, in the questionnaire's language
(`formText`).

Within a section, ratings next to each other that share the section's scale are
drawn as one grid (`RatingGrid`), and every other item gets a card of its own
(`QuestionField`). The form is a CSS container, so those pieces lay themselves
out by the form's width, not the window's.

A question that waits on an earlier answer (`show_if`) is drawn only once that
answer is one it names (`isAsked`), so it appears, and goes again, as the
participant answers the question before it.

Bootstrap's own rules for headings and paragraphs outrank Tailwind's classes,
so their sizes and margins carry the `!` modifier.

*/
import type { ReactElement } from "react";

// From this project
import type { AnswerError, QuestionItem, Questionnaire, QuestionnaireAnswers, QuestionSection } from "@/api";
import type { FormText                                                                        } from "./formText";
import type { AnswerHandler, RatingItem                                                       } from "./questionnaireAnswers";
import      { isAsked                                                                         } from "./questionnaireAnswers";
import        QuestionField                                                                     from "./QuestionField";
import        RatingGrid                                                                        from "./RatingGrid";

// One stretch of a section's items: ratings sharing its scale (one grid), or one item (a card)
type ItemRun = {kind: "grid"; items: RatingItem[]} | {kind: "field"; item: QuestionItem};


// Split the items a section asks now into runs, keeping their order
function itemRuns(section: QuestionSection, answers: QuestionnaireAnswers): ItemRun[] {
    const runs: ItemRun[] = [];
    for (const item of section.items) {
        if (!isAsked(item, answers)) continue;
        const last = runs[runs.length - 1];
        if ((item.type !== "rating") || !item.shared) runs.push({kind: "field", item});
        else if (last?.kind === "grid")               last.items.push(item);
        else                                          runs.push({kind: "grid", items: [item]});
    }
    return runs;
}


// ================================================================================
// Questionnaire Form
// ================================================================================
// The questionnaire's heading and introduction, then each section's questions
export default function QuestionnaireForm({questionnaire, answers, errors, disabled = false, text, onAnswer}: {
    questionnaire : Pick<Questionnaire, "title" | "intro" | "sections">;   // The questionnaire in the participant's language
    answers       : QuestionnaireAnswers;                                  // The answers so far, by item id
    errors        : Record<string, AnswerError>;                           // What is wrong with an answer, by item id ({} for nothing)
    disabled?     : boolean | undefined;                                   // The form can't be changed right now
    text          : FormText;                                              // The form's own words, in the questionnaire's language
    onAnswer      : AnswerHandler;                                         // Reports one item's new answer (null: it has none now)
}): ReactElement {
    return (
        <div className="@container flex flex-col gap-8">
            {/* -------------------------------------------------------------------------------- */}
            {/* Heading */}
            {/* -------------------------------------------------------------------------------- */}
            <header className="flex flex-col gap-3!">
                <h1 className="m-0! text-3xl! font-semibold! leading-tight! text-chat-text">{questionnaire.title}</h1>
                {(questionnaire.intro === "") ? null : <p className="m-0! text-xl leading-relaxed text-chat-subtext">{questionnaire.intro}</p>}
            </header>

            {/* -------------------------------------------------------------------------------- */}
            {/* Sections */}
            {/* -------------------------------------------------------------------------------- */}
            {questionnaire.sections.map((section: QuestionSection, index: number) => (
                <section className="flex flex-col gap-4!" key={index}>
                    {/* The section's heading and paragraph, when it has them */}
                    {(section.title === "") ? null : <h2 className="m-0! text-2xl! font-semibold! leading-snug! text-chat-text">{section.title}</h2>}
                    {(section.text  === "") ? null : <p className="m-0! text-lg leading-relaxed text-chat-subtext">{section.text}</p>}

                    {/* Its questions: a grid for ratings that share its scale, and a card for every other item */}
                    {itemRuns(section, answers).map((run: ItemRun) => (run.kind === "grid") ? (
                        <RatingGrid answers={answers} disabled={disabled} errors={errors} items={run.items} key={run.items[0].id} onAnswer={onAnswer} text={text} />
                    ) : (
                        <QuestionField answer={answers[run.item.id]} disabled={disabled} error={errors[run.item.id]} item={run.item} key={run.item.id} onAnswer={onAnswer} text={text} />
                    ))}
                </section>
            ))}
        </div>
    );
}
