/* The protocol designer: one protocol's details and its timeline of steps.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/AdminProtocolEditor`

Opened from the Protocols page at `/admin/study/protocols/<id>`, or at
`/admin/study/protocols/new` for a protocol that isn't saved yet. This page
loads the protocol and the library its steps pick from, then hands both to the
form that does the designing (`components/ProtocolForm`). The form is rebuilt
whenever the address names another protocol, so it always starts from what is
saved.

Staff and researchers only.

*/
import type { ReactElement    } from "react";
import      { Link, useParams } from "react-router-dom";

// From this project
import { useStudyLibrary  } from "@/hooks/queries/useStudyLibrary";
import { useStudyProtocol } from "@/hooks/queries/useStudyProtocols";
import { AdminPage        } from "../components/ui/AdminPage";
import { ProtocolForm     } from "./components/ProtocolForm";

// The address's stand-in for a protocol that isn't saved yet
const PROTOCOL_NEW_ID = "new";


// ================================================================================
// Admin Protocol Editor
// ================================================================================
// Load the protocol and the library, then show the designer's form
export function AdminProtocolEditor(): ReactElement {
    // The protocol the address names (null: a new one)
    const {id}       = useParams();
    const protocolId = (id === PROTOCOL_NEW_ID) ? null : Number(id);

    const {data: protocol, isLoading: protocolLoading} = useStudyProtocol(protocolId);
    const {data: library,  isLoading: libraryLoading } = useStudyLibrary();

    // A saved protocol that didn't come back was deleted, or the address is wrong (a toast says why)
    const loading = libraryLoading || ((protocolId !== null) && protocolLoading);
    const missing = (protocolId !== null) && (protocol === null);

    return (
        <AdminPage contained={false}>
            {loading ? (
                <p className="px-4 pt-6 text-sm text-admin-subtext md:px-6">Loading the protocol...</p>
            ) : missing ? (
                <p className="px-4 pt-6 text-sm text-admin-subtext md:px-6">
                    This protocol couldn't be opened. It may have been deleted. <Link to="/admin/study/protocols">Back to the protocols</Link>
                </p>
            ) : (
                <ProtocolForm key={(protocolId === null) ? PROTOCOL_NEW_ID : protocolId} library={library} protocol={protocol} />
            )}
        </AdminPage>
    );
}
