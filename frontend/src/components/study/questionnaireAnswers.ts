/* A questionnaire's answers: a scale's points, setting one, what is unanswered.
--------------------------------------------------------------------------------
`@frontend/src/components/study/questionnaireAnswers`

Shared by the form's pieces and by the pages that hold a form's answers. An
answer is kept under its item's id, and an unanswered item has no entry at all,
which is also how the backend expects them (`answer_errors` in
`backend/chat_app/services/study/library.py`).

A question can wait on an earlier answer (`show_if`). It is asked only once that
answer is one it names, and a question that isn't asked keeps no answer: when a
changed answer un-asks it, its entry goes (`askedAnswers`). The backend applies
the same rule (`is_asked` in that file), and refuses an entry for a question
that wasn't asked.

*/
import type { AnswerError, QuestionItem, Questionnaire, QuestionnaireAnswer, QuestionnaireAnswers, QuestionSection, RatingScale } from "@/api";

// Longest typed answer the backend accepts
// (`STUDY_ANSWER_MAX_CHARS` in `backend/chat_app/services/study/library.py`)
export const ANSWER_MAX_CHARS = 2_000;


// --------------------------------------------------------------------------------
// Answer Types
// --------------------------------------------------------------------------------
// A rating item
export type RatingItem = Extract<QuestionItem, {type: "rating"}>;

// One point of a scale: its number (the answer), and the words on it (null for a point with none)
export type ScalePoint = {number: number; name: string | null};

// Reports one item's new answer (null: it has none now)
export type AnswerHandler = (itemId: string, answer: QuestionnaireAnswer | null) => void;


// --------------------------------------------------------------------------------
// Scales and Answers
// --------------------------------------------------------------------------------
// Every point of a scale, in order (one that names only its ends has words on the first and last)
export function scalePoints(scale: RatingScale): ScalePoint[] {
    const last = scale.points - 1;
    return Array.from({length: scale.points}, (_: unknown, index: number): ScalePoint => {
        const endName = (index === 0) ? scale.low : (index === last) ? scale.high : null;
        return {number: scale.start + index, name: (scale.labels === null) ? endName : scale.labels[index]};
    });
}

// A point's name for screen readers: its words, after its number when only the ends are named
export function pointLabel(scale: RatingScale, point: ScalePoint): string {
    if (point.name === null)   return String(point.number);
    if (scale.labels !== null) return point.name;
    return `${point.number}: ${point.name}`;
}

// The answers with one item's answer set, or removed when it has none now
export function withAnswer(answers: QuestionnaireAnswers, itemId: string, answer: QuestionnaireAnswer | null): QuestionnaireAnswers {
    const {[itemId]: _previous, ...others} = answers;
    return (answer === null) ? others : {...others, [itemId]: answer};
}


// --------------------------------------------------------------------------------
// Which Questions Are Asked
// --------------------------------------------------------------------------------
// Whether a question is asked, given the answers so far (one waiting on an earlier one may not be)
export function isAsked(item: QuestionItem, answers: QuestionnaireAnswers): boolean {
    const waitsOn = item.show_if;
    if (waitsOn === null)           return true;
    if (!(waitsOn.item in answers)) return false;

    // The earlier question's answer: one option's id, or a list of them
    const given  = answers[waitsOn.item];
    const picked = Array.isArray(given) ? given : [given];
    return picked.some((optionId: number | string): boolean => (typeof optionId === "string") && waitsOn.any_of.includes(optionId));
}

// The answers without those to questions that are no longer asked
// (a question waits only on an earlier one, so one pass in file order settles a chain of them)
export function askedAnswers(questionnaire: Pick<Questionnaire, "sections">, answers: QuestionnaireAnswers): QuestionnaireAnswers {
    let kept = answers;
    for (const section of questionnaire.sections) {
        for (const item of section.items) {
            if ((item.id in kept) && !isAsked(item, kept)) kept = withAnswer(kept, item.id, null);
        }
    }
    return kept;
}

// The questions asked that need an answer and have none, as the errors the form shows under them
export function unansweredRequired(questionnaire: Pick<Questionnaire, "sections">, answers: QuestionnaireAnswers): Record<string, AnswerError> {
    const items   = questionnaire.sections.flatMap((section: QuestionSection): QuestionItem[] => section.items);
    const missing = items.filter((item: QuestionItem): boolean => item.required && isAsked(item, answers) && !(item.id in answers));
    return Object.fromEntries(missing.map((item: QuestionItem): [string, AnswerError] => [item.id, "required"]));
}
