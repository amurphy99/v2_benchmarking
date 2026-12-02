/* The questionnaire form's own words, apart from the questionnaire's.
--------------------------------------------------------------------------------
`@frontend/src/components/study/formText`

A questionnaire file carries its questions in the participant's language. These
are the few words the form adds around them. The form takes them as a prop, so
a page can hand it another language's.

TODO: German and Greek versions, picked by the study session's content language.

*/
import type { AnswerError } from "@/api";

// The words the form adds around a questionnaire's own
export type FormText = {
    optional      : string;   // Beside a question that may be skipped
    answerNeeded  : string;   // Under a question that needs an answer and has none
    answerInvalid : string;   // Under an answer the backend refused
    typeHere      : string;   // Inside an empty box for typed words
};

// English
export const FORM_TEXT_EN: FormText = {
    optional      : "optional",
    answerNeeded  : "Please answer this question.",
    answerInvalid : "Please check this answer.",
    typeHere      : "Type your answer here",
};

// What the form says under an answer that was refused, or under a question still waiting for one
export function answerErrorText(error: AnswerError, text: FormText): string {
    return (error === "required") ? text.answerNeeded : text.answerInvalid;
}
