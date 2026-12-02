/* Query and save hooks for study protocols.
--------------------------------------------------------------------------------
`@frontend/src/hooks/queries/useStudyProtocols`

Protocols are one shared set, so neither the list nor a single protocol is
served from cache: the pages show what is saved now, whoever saved it. Each
change toasts its outcome, keeps the protocol the backend sent back, and
refetches the list.

*/
import type { QueryClient, UseMutationResult } from "@tanstack/react-query";
import      { useMutation, useQueryClient    } from "@tanstack/react-query";
import        toast                            from "react-hot-toast";

// From this project
import type { StudyProtocol, StudyProtocolBody                                 } from "@/api";
import      { createStudyProtocol, deleteStudyProtocol, duplicateStudyProtocol } from "@/api";
import      { getStudyProtocol, listStudyProtocols, saveStudyProtocol          } from "@/api";
import      { setStudyProtocolLock                                             } from "@/api";
import      { useModelQuery                                                    } from "./common";

// One save (`id` null: a new protocol), and one change of a protocol's lock
type ProtocolSave = {id: number | null; body: StudyProtocolBody};
type ProtocolLock = {id: number; locked: boolean};


// Keep a protocol the backend just sent back, and refetch the list it is in
function keepProtocol(qc: QueryClient, protocol: StudyProtocol): Promise<void> {
    qc.setQueryData([`studyProtocol:${protocol.id}`], protocol);
    return qc.invalidateQueries({queryKey: ["studyProtocols"]});
}


// --------------------------------------------------------------------------------
// Reading Protocols
// --------------------------------------------------------------------------------
// Every protocol, by name
export function useStudyProtocols(): ReturnType<typeof useModelQuery<StudyProtocol[]>> {
    return useModelQuery<StudyProtocol[]>({
        queryKey  : "studyProtocols",
        queryFn   : listStudyProtocols,
        empty     : [],
        staleTime : 0,
    });
}

// One protocol (nothing is asked for while `id` is null: a protocol not saved yet)
export function useStudyProtocol(id: number | null): ReturnType<typeof useModelQuery<StudyProtocol | null>> {
    return useModelQuery<StudyProtocol | null>({
        queryKey  : `studyProtocol:${id}`,
        queryFn   : (): Promise<StudyProtocol | null> => (id === null) ? Promise.resolve(null) : getStudyProtocol(id),
        empty     : null,
        staleTime : 0,
        enabled   : (id !== null),
    });
}


// --------------------------------------------------------------------------------
// Changing Protocols
// --------------------------------------------------------------------------------
// Save a protocol's name, notes, steps, and progress setting (a new one is created)
export function useSaveStudyProtocol(): UseMutationResult<StudyProtocol, Error, ProtocolSave> {
    const qc = useQueryClient();
    return useMutation({
        mutationFn : ({id, body}: ProtocolSave): Promise<StudyProtocol> => (id === null) ? createStudyProtocol(body) : saveStudyProtocol(id, body),
        onSuccess  : (protocol: StudyProtocol): Promise<void> => { toast.success("Protocol saved"); return keepProtocol(qc, protocol); },
        onError    : (err: Error             ): void          => { toast.error(`Could not save the protocol: ${err.message}`); },
    });
}

// Lock a protocol, or unlock it
export function useStudyProtocolLock(): UseMutationResult<StudyProtocol, Error, ProtocolLock> {
    const qc = useQueryClient();
    return useMutation({
        mutationFn : ({id, locked}: ProtocolLock): Promise<StudyProtocol> => setStudyProtocolLock(id, locked),
        onSuccess  : (protocol: StudyProtocol   ): Promise<void> => { toast.success(protocol.locked ? "Protocol locked" : "Protocol unlocked"); return keepProtocol(qc, protocol); },
        onError    : (err: Error                ): void          => { toast.error(`Could not change the lock: ${err.message}`); },
    });
}

// Copy a protocol into a new, unlocked one
export function useDuplicateStudyProtocol(): UseMutationResult<StudyProtocol, Error, number> {
    const qc = useQueryClient();
    return useMutation({
        mutationFn : duplicateStudyProtocol,
        onSuccess  : (copy: StudyProtocol): Promise<void> => { toast.success(`Copied as "${copy.name}"`); return keepProtocol(qc, copy); },
        onError    : (err: Error         ): void          => { toast.error(`Could not copy the protocol: ${err.message}`); },
    });
}

// Delete a protocol
export function useDeleteStudyProtocol(): UseMutationResult<void, Error, number> {
    const qc = useQueryClient();
    return useMutation({
        mutationFn : deleteStudyProtocol,
        onSuccess  : (): Promise<void> => { toast.success("Protocol deleted"); return qc.invalidateQueries({queryKey: ["studyProtocols"]}); },
        onError    : (err: Error): void => { toast.error(`Could not delete the protocol: ${err.message}`); },
    });
}
