/* REST calls a study account's own page makes: what to show, and its two moves.
--------------------------------------------------------------------------------
`@frontend/src/api/endpoints/studyParticipant`

Study accounts only: the backend refuses these for anyone else. Each call
answers with what the page shows next, so a move needs no second request.

Handing in answers can fail in two ways. Answers the backend won't take come
back by item id (`refusedAnswers` reads them from the failure), so the form can
mark each question. Any other failure means the session has moved on from the
step, and the next answer to "what to show" says where it is.

*/
// From this project
import      { request, RequestError                                   } from "../client";
import type { AnswerError, QuestionnaireAnswers, StudyParticipantView } from "../models";
import      { ANSWER_ERRORS                                           } from "../models";


// What the account's page shows now: nothing yet, a session that is over, or a running one's step
export const getStudyParticipantView = (): Promise<StudyParticipantView> => request<StudyParticipantView>("/study/session/");

// Continue from the step the session is on: a text page, or a chat that ended normally
export const completeStudyStep = (stepId: number): Promise<StudyParticipantView> =>
    request<StudyParticipantView>(`/study/session/steps/${stepId}/complete/`, {method: "POST"});

// Hand in the answers to the questionnaire the session is on
export const submitStudyAnswers = (stepId: number, answers: QuestionnaireAnswers): Promise<StudyParticipantView> =>
    request<StudyParticipantView>(`/study/session/steps/${stepId}/response/`, {method: "POST", body: JSON.stringify({answers})});


// --------------------------------------------------------------------------------
// Refused Answers
// --------------------------------------------------------------------------------
// What the backend refused about some answers, by item id (null: it failed for another reason)
export function refusedAnswers(failure: unknown): Record<string, AnswerError> | null {
    if (!(failure instanceof RequestError) || !isRecord(failure.body)) return null;
    return isAnswerErrors(failure.body.answers) ? failure.body.answers : null;
}

// A plain JSON object
function isRecord(value: unknown): value is Record<string, unknown> {
    return (typeof value === "object") && (value !== null) && !Array.isArray(value);
}

// One of the backend's reasons under every item id
function isAnswerErrors(value: unknown): value is Record<string, AnswerError> {
    return isRecord(value) && Object.values(value).every((reason: unknown) => ANSWER_ERRORS.some((known: AnswerError) => known === reason));
}
