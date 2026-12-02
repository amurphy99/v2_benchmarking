/* REST call for the study library: every questionnaire and text page file.
--------------------------------------------------------------------------------
`@frontend/src/api/endpoints/studyLibrary`

Staff and researchers only: the backend refuses it for anyone else.

*/
// From this project
import      { request      } from "../client";
import type { StudyLibrary } from "../models";


// Every questionnaire and text page a study protocol can use, in each language it has
export const getStudyLibrary = (): Promise<StudyLibrary> => request<StudyLibrary>("/study/library/");
