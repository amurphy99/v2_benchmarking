/* REST calls for study protocols: list, read, save, lock, copy, and delete.
--------------------------------------------------------------------------------
`@frontend/src/api/endpoints/studyProtocols`

Staff and researchers only: the backend refuses these for anyone else. A locked
protocol takes no change but its lock, and can't be deleted.

*/
// From this project
import      { request                          } from "../client";
import type { StudyProtocol, StudyProtocolBody } from "../models";


// Every protocol, by name
export const listStudyProtocols = (): Promise<StudyProtocol[]> => request<StudyProtocol[]>("/study/protocols/");

// One protocol
export const getStudyProtocol = (id: number): Promise<StudyProtocol> => request<StudyProtocol>(`/study/protocols/${id}/`);

// A new protocol
export const createStudyProtocol = (body: StudyProtocolBody): Promise<StudyProtocol> =>
    request<StudyProtocol>("/study/protocols/", {method: "POST", body: JSON.stringify(body)});

// Save a protocol's name, notes, steps, and progress setting
export const saveStudyProtocol = (id: number, body: StudyProtocolBody): Promise<StudyProtocol> =>
    request<StudyProtocol>(`/study/protocols/${id}/`, {method: "PUT", body: JSON.stringify(body)});

// Lock a protocol, or unlock it
export const setStudyProtocolLock = (id: number, locked: boolean): Promise<StudyProtocol> =>
    request<StudyProtocol>(`/study/protocols/${id}/`, {method: "PATCH", body: JSON.stringify({locked})});

// An unlocked copy of a protocol, under a name of its own
export const duplicateStudyProtocol = (id: number): Promise<StudyProtocol> =>
    request<StudyProtocol>(`/study/protocols/${id}/duplicate/`, {method: "POST"});

// Delete a protocol
export const deleteStudyProtocol = (id: number): Promise<void> => request<void>(`/study/protocols/${id}/`, {method: "DELETE"});
