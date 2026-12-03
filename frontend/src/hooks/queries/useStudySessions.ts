/* Query and move hooks for study sessions.
--------------------------------------------------------------------------------
`@frontend/src/hooks/queries/useStudySessions`

A session changes under the page that shows it: the participant moves through
its steps, and another researcher may steer it. So nothing here is served from
cache, the list is asked for again every few seconds, and so is one session for
as long as it is running. Each move keeps the session the backend sent back and
refetches the list. An ask already on its way when a move comes back was
answered before the move, so its answer is dropped instead of putting the old
state back for a moment.

Starting a session toasts nothing when it is refused: the start form shows the
backend's reasons itself, beside the fields they are about.

*/
import type { QueryClient, UseMutationResult } from "@tanstack/react-query";
import      { useMutation, useQueryClient    } from "@tanstack/react-query";
import        toast                            from "react-hot-toast";

// From this project
import type { StudySession, StudySessionEdit, StudySessionStart, StudySessionSummary, StudyStepMove } from "@/api";
import      { editStudySession, endStudySession, getStudySession, listStudySessions                 } from "@/api";
import      { moveStudyStep, startStudySession                                                      } from "@/api";
import      { useModelQuery                                                                         } from "./common";

// How often the list, and one running session, are asked for again
const STUDY_SESSIONS_REFRESH_MS = 5_000;
const STUDY_SESSION_REFRESH_MS  = 2_500;

// One correction of a session's details, and one move on one of its steps
type SessionEdit = {id: number; body: StudySessionEdit};
type StepMove    = {id: number; stepId: number; move: StudyStepMove};

// What each move says once it is done
const STEP_MOVE_DONE: Record<StudyStepMove, string> = {
    "release"  : "Step released",
    "skip"     : "Step skipped",
    "restart"  : "Step restarted",
    "end-chat" : "Ending the chat",
};


// Keep a session the backend just sent back, over any ask still on its way, and refetch its list
async function keepSession(qc: QueryClient, session: StudySession): Promise<void> {
    await qc.cancelQueries({queryKey: [`studySession:${session.id}`]});
    qc.setQueryData([`studySession:${session.id}`], session);
    await qc.invalidateQueries({queryKey: ["studySessions"]});
}


// --------------------------------------------------------------------------------
// Reading Sessions
// --------------------------------------------------------------------------------
// The caller's sessions, newest first, asked for again every few seconds
export function useStudySessions(): ReturnType<typeof useModelQuery<StudySessionSummary[]>> {
    return useModelQuery<StudySessionSummary[]>({
        queryKey        : "studySessions",
        queryFn         : listStudySessions,
        empty           : [],
        staleTime       : 0,
        refetchInterval : STUDY_SESSIONS_REFRESH_MS,
    });
}

// One session whole, asked for again every few seconds while it is running
export function useStudySession(id: number): ReturnType<typeof useModelQuery<StudySession | null>> {
    return useModelQuery<StudySession | null>({
        queryKey        : `studySession:${id}`,
        queryFn         : (): Promise<StudySession | null> => getStudySession(id),
        empty           : null,
        staleTime       : 0,
        refetchInterval : (query): number | false => (query.state.data?.status === "active") ? STUDY_SESSION_REFRESH_MS : false,
    });
}


// --------------------------------------------------------------------------------
// Starting, Correcting, and Ending
// --------------------------------------------------------------------------------
// Start a session (a refusal is left for the start form to show)
export function useStartStudySession(): UseMutationResult<StudySession, Error, StudySessionStart> {
    const qc = useQueryClient();
    return useMutation({
        mutationFn : startStudySession,
        onSuccess  : (session: StudySession): Promise<void> => { toast.success(`Session started for ${session.participant_code}`); return keepSession(qc, session); },
    });
}

// Correct a session's participant ID, pilot mark, and notes
export function useEditStudySession(): UseMutationResult<StudySession, Error, SessionEdit> {
    const qc = useQueryClient();
    return useMutation({
        mutationFn : ({id, body}: SessionEdit): Promise<StudySession> => editStudySession(id, body),
        onSuccess  : (session: StudySession  ): Promise<void> => { toast.success("Session details saved"); return keepSession(qc, session); },
        onError    : (err: Error             ): void          => { toast.error(`Could not save the details: ${err.message}`); },
    });
}

// End a session before its last step
export function useEndStudySession(): UseMutationResult<StudySession, Error, number> {
    const qc = useQueryClient();
    return useMutation({
        mutationFn : endStudySession,
        onSuccess  : (session: StudySession): Promise<void> => { toast.success("Session ended"); return keepSession(qc, session); },
        onError    : (err: Error           ): void          => { toast.error(`Could not end the session: ${err.message}`); },
    });
}


// --------------------------------------------------------------------------------
// Steering a Step
// --------------------------------------------------------------------------------
// Release, skip, or restart a step, or end its chat (a refusal toasts the backend's reason)
export function useStudyStepMove(): UseMutationResult<StudySession, Error, StepMove> {
    const qc = useQueryClient();
    return useMutation({
        mutationFn : ({id, stepId, move}: StepMove): Promise<StudySession> => moveStudyStep(id, stepId, move),
        onSuccess  : (session: StudySession, {move}: StepMove): Promise<void> => { toast.success(STEP_MOVE_DONE[move]); return keepSession(qc, session); },
        onError    : (err: Error): void => { toast.error(err.message); },
    });
}
