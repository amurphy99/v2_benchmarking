/* REST call for the speech task materials: what every task variant holds.
--------------------------------------------------------------------------------
`@frontend/src/api/endpoints/studyTasks`

Staff and researchers only: the backend refuses everyone else, because the
answer holds the avatar's map and its private constraints.

*/
// From this project
import      { request            } from "../client";
import type { StudyTaskMaterials } from "../models";


// Every map, scenario, and topic a protocol's chat step can name, in each language
export const getStudyTaskMaterials = (): Promise<StudyTaskMaterials> => request<StudyTaskMaterials>("/study/tasks/");
