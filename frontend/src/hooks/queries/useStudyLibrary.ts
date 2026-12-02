/* Query hook for the study library: every questionnaire and text page file.
--------------------------------------------------------------------------------
`@frontend/src/hooks/queries/useStudyLibrary`

The files change only when the backend is deployed, so the default cache time
is fine here.

*/
// From this project
import type { StudyLibrary    } from "@/api";
import      { getStudyLibrary } from "@/api";
import      { useModelQuery   } from "./common";

// What the page shows until the library arrives
const EMPTY_LIBRARY: StudyLibrary = {languages: [], questionnaires: [], text_pages: []};


// Every questionnaire and text page a study protocol can use (staff and researchers only)
export function useStudyLibrary(): ReturnType<typeof useModelQuery<StudyLibrary>> {
    return useModelQuery<StudyLibrary>({
        queryKey : "studyLibrary",
        queryFn  : getStudyLibrary,
        empty    : EMPTY_LIBRARY,
    });
}
