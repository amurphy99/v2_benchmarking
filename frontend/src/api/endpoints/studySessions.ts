/* REST calls for study sessions: list, start, read, correct, end, and steer.
--------------------------------------------------------------------------------
`@frontend/src/api/endpoints/studySessions`

Staff and researchers only: the backend refuses these for anyone else, and shows
a researcher only the sessions on study accounts linked to them. Everything but
the list answers with the session whole, as the request left it. A move the
backend refuses fails with its reasons as the error's message.

*/
// From this project
import      { request                                                                               } from "../client";
import type { StudySession, StudySessionEdit, StudySessionStart, StudySessionSummary, StudyStepMove } from "../models";


// The caller's sessions, newest first, each as a summary
export const listStudySessions = (): Promise<StudySessionSummary[]> => request<StudySessionSummary[]>("/study/sessions/");

// One session whole: every step, its attempts, and its answers
export const getStudySession = (id: number): Promise<StudySession> => request<StudySession>(`/study/sessions/${id}/`);

// Start a session on a study account, from a protocol
export const startStudySession = (body: StudySessionStart): Promise<StudySession> =>
    request<StudySession>("/study/sessions/", {method: "POST", body: JSON.stringify(body)});

// Correct a session's participant ID, pilot mark, and notes
export const editStudySession = (id: number, body: StudySessionEdit): Promise<StudySession> =>
    request<StudySession>(`/study/sessions/${id}/`, {method: "PATCH", body: JSON.stringify(body)});

// End a session before its last step
export const endStudySession = (id: number): Promise<StudySession> => request<StudySession>(`/study/sessions/${id}/end/`, {method: "POST"});

// Make one of the researcher's moves on a step: release it, skip it, restart it, or end its chat
export const moveStudyStep = (id: number, stepId: number, move: StudyStepMove): Promise<StudySession> =>
    request<StudySession>(`/study/sessions/${id}/steps/${stepId}/${move}/`, {method: "POST"});
