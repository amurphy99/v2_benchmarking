/* The questionnaire form's own words, apart from the questionnaire's.
--------------------------------------------------------------------------------
`@frontend/src/components/study/formText`

A questionnaire file carries its questions in the participant's language. These
are the few words the form adds around them, with one table per content
language. The form takes them as a prop: the participant's page hands it its
session's, and the Study Materials preview the previewed language's.

German and Greek address the participant formally (Sie, εσείς), like the rest
of what a participant reads.

NOTE: The German and Greek were written alongside the code, not by a native
      speaker. A native speaker should check them before participants see
      them.

*/
import type { AnswerError, ContentLanguage } from "@/api";

// The words the form adds around a questionnaire's own
export type FormText = {
    optional      : string;   // Beside a question that may be skipped
    answerNeeded  : string;   // Under a question that needs an answer and has none
    answerInvalid : string;   // Under an answer the backend refused
    typeHere      : string;   // Inside an empty box for typed words
};

// English
const FORM_TEXT_EN: FormText = {
    optional      : "optional",
    answerNeeded  : "Please answer this question.",
    answerInvalid : "Please check this answer.",
    typeHere      : "Type your answer here",
};

// German
const FORM_TEXT_DE: FormText = {
    optional      : "optional",
    answerNeeded  : "Bitte beantworten Sie diese Frage.",
    answerInvalid : "Bitte prüfen Sie diese Antwort.",
    typeHere      : "Ihre Antwort hier eingeben",
};

// Greek
const FORM_TEXT_EL: FormText = {
    optional      : "προαιρετικό",
    answerNeeded  : "Παρακαλούμε απαντήστε σε αυτή την ερώτηση.",
    answerInvalid : "Παρακαλούμε ελέγξτε αυτή την απάντηση.",
    typeHere      : "Πληκτρολογήστε εδώ την απάντησή σας",
};

// Each content language's table
const FORM_TEXT: Record<ContentLanguage, FormText> = {en: FORM_TEXT_EN, de: FORM_TEXT_DE, el: FORM_TEXT_EL};


// The form's words in a content language
export function formText(content: ContentLanguage): FormText {
    return FORM_TEXT[content];
}

// What the form says under an answer that was refused, or under a question still waiting for one
export function answerErrorText(error: AnswerError, text: FormText): string {
    return (error === "required") ? text.answerNeeded : text.answerInvalid;
}
