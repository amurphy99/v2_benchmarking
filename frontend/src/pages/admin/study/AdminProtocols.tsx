/* Protocols: every study protocol, with the way into each one's designer.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/AdminProtocols`

A protocol is the ordered list of steps one study session runs: questionnaires,
speech tasks with their settings, instructions, and breaks. Protocols are one
shared set, so every researcher and staff member sees the same cards here. A
card draws its protocol's session as a strip of icons, and a legend above the
cards names them. A card opens its protocol's designer, and Duplicate makes an
unlocked copy and opens that.

Staff and researchers only. The admin header's Studies tab opens on this page,
at `/admin/study/protocols`.

*/
import type { ReactElement } from "react";
import      { LuPlus       } from "react-icons/lu";
import      { useNavigate  } from "react-router-dom";

// From this project
import type { StudyProtocol                                } from "@/api";
import      { useStudyLibrary                              } from "@/hooks/queries/useStudyLibrary";
import      { useDuplicateStudyProtocol, useStudyProtocols } from "@/hooks/queries/useStudyProtocols";
import      { AdminButton                                  } from "../components/ui/AdminButton";
import      { AdminPage                                    } from "../components/ui/AdminPage";
import      { ProtocolCard                                 } from "./components/ProtocolCard";
import      { ProtocolLegend                               } from "./components/ProtocolLegend";
import      { StudyPageHeader                              } from "./components/StudyPageHeader";

// Where one protocol's designer is (`new` for a protocol not saved yet)
const PROTOCOLS_PATH = "/admin/study/protocols";


// ================================================================================
// Admin Protocols
// ================================================================================
// A legend, one card per protocol, and a button that starts a new one
export function AdminProtocols(): ReactElement {
    const navigate  = useNavigate();
    const duplicate = useDuplicateStudyProtocol();

    // The protocols, and the library their cards name each step from
    const {data: protocols, isLoading: protocolsLoading} = useStudyProtocols();
    const {data: library,   isLoading: libraryLoading  } = useStudyLibrary();

    // Copy a protocol, and open the copy's designer
    const onDuplicate = (protocol: StudyProtocol): void => {
        duplicate.mutate(protocol.id, {onSuccess: (copy: StudyProtocol) => navigate(`${PROTOCOLS_PATH}/${copy.id}`)});
    };

    return (
        <AdminPage contained={false}>
            <StudyPageHeader
                actions  = {<AdminButton iconLeft={<LuPlus aria-hidden="true" size={14} />} onClick={() => navigate(`${PROTOCOLS_PATH}/new`)} size="sm" variant="primary">New protocol</AdminButton>}
                subtitle = "The steps of a study session, in order: questionnaires, speech tasks with their settings, instructions, and breaks."
            />

            <div className="mx-auto max-w-[1400px] px-4 pt-6 md:px-6">
                {(protocolsLoading || libraryLoading) ? (
                    <p className="text-sm text-admin-subtext">Loading protocols...</p>
                ) : (protocols.length === 0) ? (
                    <p className="text-sm text-admin-subtext">There are no protocols yet. Start one with the New protocol button.</p>
                ) : (
                    <div className="flex flex-col gap-4">
                        <ProtocolLegend library={library} protocols={protocols} />
                        {/* Two wide columns at most, so a session's strip stays on one line */}
                        <div className="grid gap-4 lg:grid-cols-2">
                            {protocols.map((protocol: StudyProtocol) => (
                                <ProtocolCard busy={duplicate.isPending} key={protocol.id} library={library} onDuplicate={() => onDuplicate(protocol)} onOpen={() => navigate(`${PROTOCOLS_PATH}/${protocol.id}`)} protocol={protocol} />
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </AdminPage>
    );
}
