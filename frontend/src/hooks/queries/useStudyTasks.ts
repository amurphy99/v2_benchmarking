/* Query hook for the speech task materials: every map, scenario, and topic.
--------------------------------------------------------------------------------
`@frontend/src/hooks/queries/useStudyTasks`

The maps, scenarios, and topics change only when the backend is deployed, so
the default cache time is fine here.

*/
// From this project
import type { StudyTaskMaterials    } from "@/api";
import      { getStudyTaskMaterials } from "@/api";
import      { useModelQuery         } from "./common";

// What the page shows until the materials arrive
const EMPTY_TASK_MATERIALS: StudyTaskMaterials = {tasks: []};


// What every speech task variant holds, in each language (staff and researchers only)
export function useStudyTasks(): ReturnType<typeof useModelQuery<StudyTaskMaterials>> {
    return useModelQuery<StudyTaskMaterials>({
        queryKey : "studyTasks",
        queryFn  : getStudyTaskMaterials,
        empty    : EMPTY_TASK_MATERIALS,
    });
}
