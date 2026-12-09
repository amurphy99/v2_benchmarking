/* A questionnaire step's answers on a session's page, one line per question.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/SessionAnswers`

Each question sits beside what the participant answered, section by section, so
a set of answers can be read down in one pass. The questions are shown in
English whatever language the participant saw them in: answers are saved by
item and option id, which mean the same in every language. A rating is its
number with its place marked on a row of dots, and the words on that point when
it has any, or the words of its scale's answer apart from the points ("Didn't
notice"). A choice is its option's words, and typed answers are as typed. A
question the participant was never asked, because it waits on an answer they
didn't give, says so instead of counting as unanswered.

The answers keep the version of the questionnaire they were given to. When the
library's file has changed since, a note says so, because the questions drawn
here are today's. An answer to a question today's file no longer has is listed
under the rest by its id, and so is everything when the file itself is gone.

Bootstrap's rules for headings, paragraphs, and lists outrank Tailwind's
classes, so their sizes and margins carry the `!` modifier.

*/
import type { ReactElement } from "react";

// From this project
import type { LibraryQuestionnaire, QuestionItem, QuestionnaireAnswer, QuestionOption, QuestionSection, StudyLibrary, StudyResponse } from "@/api";
import type { ScalePoint                                                                                                            } from "@/components/study/questionnaireAnswers";
import      { isAsked, scalePoints                                                                                                  } from "@/components/study/questionnaireAnswers";
import      { languageLabel                                                                                                         } from "../../components/participants/ParticipantSettingsFields";
import      { LIBRARY_SOURCE_LANGUAGE                                                                                               } from "../libraryLabels";
import      { dayTime                                                                                                               } from "../sessionStates";

// One line: the question on the left, and its answer on the right (under it on a narrow screen)
const ANSWER_LINE_CLASS = "grid gap-x-6 gap-y-1 border-b border-admin-border py-2 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]";

// A question with no answer, and one that was never put to the participant
const NOT_ANSWERED = <span className="text-admin-subtext">Not answered</span>;
const NOT_ASKED    = <span className="text-admin-subtext">Not asked</span>;


// ================================================================================
// Session Answers
// ================================================================================
// What the answers are to, then each section's questions with their answers
export function SessionAnswers({response, library, now}: {
    response : StudyResponse;   // The answers, as the participant handed them in
    library  : StudyLibrary;    // Every questionnaire there is (it has each question's words)
    now      : number;          // The current time, for when they were handed in
}): ReactElement {
    const file  = library.questionnaires.find((entry: LibraryQuestionnaire) => entry.id === response.questionnaire);
    const asked = (file === undefined) ? [] : file.translations[LIBRARY_SOURCE_LANGUAGE].sections;
    const known = new Set(asked.flatMap((section: QuestionSection) => section.items.map((item: QuestionItem) => item.id)));
    const other = Object.entries(response.answers).filter(([itemId]: [string, QuestionnaireAnswer]) => !known.has(itemId));

    return (
        <div className="flex flex-col gap-4">
            {/* What these answers are to */}
            <p className="m-0! text-xs text-admin-subtext">
                Version {response.version} of <span className="font-mono">{response.questionnaire}</span> · shown in {languageLabel(response.language)} · handed in {dayTime(response.submitted_at, now)}
            </p>
            {(file === undefined) ? <p className="m-0! text-sm text-amber-800">This questionnaire is no longer in the study materials, so the answers are listed by their ids.</p> : null}
            {((file !== undefined) && (file.version !== response.version)) ? (
                <p className="m-0! text-sm text-amber-800">This questionnaire is now at version {file.version} in the study materials, so the questions below may differ from the ones that were answered.</p>
            ) : null}

            {/* Each section's questions, in the file's order */}
            {asked.map((section: QuestionSection, index: number) => (
                <section key={index}>
                    {(section.title === "") ? null : <h3 className="m-0! mb-1! text-sm! font-semibold! text-admin-text">{section.title}</h3>}
                    <div>
                        {section.items.map((item: QuestionItem) => (
                            <div className={ANSWER_LINE_CLASS} key={item.id}>
                                <div className="text-sm text-admin-text">{(item.text === "") ? scaleEnds(item) : item.text}</div>
                                <div className="text-sm text-admin-text">
                                    {(item.id in response.answers) ? <Answer answer={response.answers[item.id]} item={item} /> : isAsked(item, response.answers) ? NOT_ANSWERED : NOT_ASKED}
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            ))}

            {/* Answers to questions today's file doesn't have */}
            {(other.length === 0) ? null : (
                <section>
                    {(file === undefined) ? null : <h3 className="m-0! mb-1! text-sm! font-semibold! text-admin-text">Answers to questions the file no longer has</h3>}
                    <div>
                        {other.map(([itemId, answer]: [string, QuestionnaireAnswer]) => (
                            <div className={ANSWER_LINE_CLASS} key={itemId}>
                                <div className="font-mono text-sm text-admin-subtext">{itemId}</div>
                                <div className="text-sm text-admin-text">{Array.isArray(answer) ? answer.join(", ") : String(answer)}</div>
                            </div>
                        ))}
                    </div>
                </section>
            )}
        </div>
    );
}


// A rating with no statement of its own is a pair of opposite words: its scale's two ends
function scaleEnds(item: QuestionItem): string {
    return (item.type === "rating") ? `${item.scale.low} – ${item.scale.high}` : "";
}


// --------------------------------------------------------------------------------
// One Answer
// --------------------------------------------------------------------------------
// An answer in words: a rating's point, a choice's options, or what was typed
function Answer({item, answer}: {item: QuestionItem; answer: QuestionnaireAnswer}): ReactElement {
    // A rating answered apart from its scale's points: that answer's words, with no place on the scale
    if ((item.type === "rating") && (item.scale.apart !== null) && (answer === item.scale.apart.id)) return <span className="text-admin-subtext">{item.scale.apart.label}</span>;

    // A rating: its number, where that sits on the scale, and the words on the point when it has any
    if ((item.type === "rating") && (typeof answer === "number")) {
        const points = scalePoints(item.scale);
        const picked = points.find((point: ScalePoint) => point.number === answer);
        return (
            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1" title={`${item.scale.low} (${points[0].number}) to ${item.scale.high} (${points[points.length - 1].number})`}>
                <span className="w-5 text-right font-semibold tabular-nums">{answer}</span>
                <span aria-hidden="true" className="flex items-center gap-1">
                    {points.map((point: ScalePoint) => <span className={`h-2.5 w-2.5 rounded-full ${(point.number === answer) ? "bg-violet-600" : "bg-admin-border"}`} key={point.number} />)}
                </span>
                {((picked !== undefined) && (picked.name !== null)) ? <span className="text-admin-subtext">{picked.name}</span> : null}
            </span>
        );
    }

    // A choice: the words of each option picked (an option the file no longer has keeps its id)
    if ((item.type === "choice") || (item.type === "multi_choice")) {
        const picked = Array.isArray(answer) ? answer : [String(answer)];
        const labels = picked.map((optionId: string) => item.options.find((option: QuestionOption) => option.id === optionId)?.label ?? optionId);
        return <span>{labels.join(", ")}</span>;
    }

    // Typed words as they were typed, and a typed number
    return <span className="whitespace-pre-wrap">{String(answer)}</span>;
}
