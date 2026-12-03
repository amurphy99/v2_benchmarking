/* Query and move hooks for a study account's own session.
--------------------------------------------------------------------------------
`@frontend/src/hooks/queries/useStudyParticipant`

A study account's page shows whatever its session is on, and that changes under
it: the researcher releases a step, skips one, or starts the next participant's
session. So the page asks what to show every few seconds, never from cache.
Each of the participant's own moves answers with what to show next, which is
kept at once. An ask already on its way when a move comes back was answered
before the move, so its answer is dropped instead of putting the old step back.

Nothing here toasts: the page is a participant's, and says in its own words
that it can't reach the backend (the query's `isError`) or that a move didn't
go through (the move's `isError`). A move that failed asks again what to show,
since it usually means the session has moved on. Answers the backend refused
are the exception: the form marks them (`refusedAnswers`), and the step stays.

*/
import type { QueryClient, UseMutationResult } from "@tanstack/react-query";
import      { useMutation, useQueryClient    } from "@tanstack/react-query";

// From this project
import type { QuestionnaireAnswers, StudyParticipantView                                     } from "@/api";
import      { completeStudyStep, getStudyParticipantView, refusedAnswers, submitStudyAnswers } from "@/api";
import      { useModelQuery                                                                  } from "./common";

// What the page's view is cached under
const STUDY_VIEW_KEY = "studyParticipantView";

// How often the page asks what to show (a release or a skip reaches the participant within this)
const STUDY_VIEW_REFRESH_MS = 3_000;

// One questionnaire's answers, handed in for the step it is
type AnswersHandIn = {stepId: number; answers: QuestionnaireAnswers};


// Keep what a move answered with as what the page shows, over any ask still on its way
async function keepView(qc: QueryClient, view: StudyParticipantView): Promise<void> {
    await qc.cancelQueries({queryKey: [STUDY_VIEW_KEY]});
    qc.setQueryData([STUDY_VIEW_KEY], view);
}


// --------------------------------------------------------------------------------
// What to Show
// --------------------------------------------------------------------------------
// What the account's page shows now, asked again every few seconds (null until the first answer)
export function useStudyParticipantView(): ReturnType<typeof useModelQuery<StudyParticipantView | null>> {
    return useModelQuery<StudyParticipantView | null>({
        queryKey        : STUDY_VIEW_KEY,
        queryFn         : getStudyParticipantView,
        empty           : null,
        staleTime       : 0,
        refetchInterval : STUDY_VIEW_REFRESH_MS,
        toastErrors     : false,
    });
}


// --------------------------------------------------------------------------------
// The Participant's Moves
// --------------------------------------------------------------------------------
// Continue from a text page, or from a chat that ended normally
export function useCompleteStudyStep(): UseMutationResult<StudyParticipantView, Error, number> {
    const qc = useQueryClient();
    return useMutation({
        mutationFn : completeStudyStep,
        onSuccess  : (view: StudyParticipantView): Promise<void> => keepView(qc, view),
        onError    : (): Promise<void> => qc.invalidateQueries({queryKey: [STUDY_VIEW_KEY]}),
    });
}

// Hand in a questionnaire's answers (refused answers leave the step as it is, for the form to mark)
export function useSubmitStudyAnswers(): UseMutationResult<StudyParticipantView, Error, AnswersHandIn> {
    const qc = useQueryClient();
    return useMutation({
        mutationFn : ({stepId, answers}: AnswersHandIn): Promise<StudyParticipantView> => submitStudyAnswers(stepId, answers),
        onSuccess  : (view: StudyParticipantView): Promise<void> => keepView(qc, view),
        onError    : (failure: Error): Promise<void> => (refusedAnswers(failure) === null) ? qc.invalidateQueries({queryKey: [STUDY_VIEW_KEY]}) : Promise.resolve(),
    });
}
