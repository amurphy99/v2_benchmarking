/* Study Sessions: every session in one table, and the form that starts one.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/AdminStudySessions`

A session is one participant going through a protocol on a study account. The
table lists the sessions on the caller's study accounts (every session for
staff), running ones first, and is asked for again every few seconds, so a
session that starts waiting for the researcher shows without a reload. A row
opens its session's page.

Start session opens the form in place, above the table, with the table still
showing under it. A session that starts opens its own page straight away.

Staff and researchers only. Opened from the Study Sessions tab of the study
pages, at `/admin/study/sessions`.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";
import      { LuPlay       } from "react-icons/lu";
import      { useNavigate  } from "react-router-dom";

// From this project
import type { AdminProfile, StudySession, StudySessionSummary } from "@/api";
import      { useAdminProfiles                                } from "@/hooks/queries/useAdminProfiles";
import      { useStudyLibrary                                 } from "@/hooks/queries/useStudyLibrary";
import      { useStudyProtocols                               } from "@/hooks/queries/useStudyProtocols";
import      { useStudySessions                                } from "@/hooks/queries/useStudySessions";
import      { useNow                                          } from "@/hooks/useNow";
import      { AdminButton                                     } from "../components/ui/AdminButton";
import      { AdminPage                                       } from "../components/ui/AdminPage";
import      { SessionStartForm                                } from "./components/SessionStartForm";
import      { SessionTable                                    } from "./components/SessionTable";
import      { StudyPageHeader                                 } from "./components/StudyPageHeader";

// Where one session's page is
const SESSIONS_PATH = "/admin/study/sessions";

// How often the table's "so far" times are worked out again
const SESSIONS_CLOCK_TICK_MS = 15_000;


// ================================================================================
// Admin Study Sessions
// ================================================================================
// The Start session form while it is open, then the table of sessions
export function AdminStudySessions(): ReactElement {
    const navigate = useNavigate();
    const now      = useNow(SESSIONS_CLOCK_TICK_MS);

    // Whether the start form is open
    const [starting, setStarting] = useState<boolean>(false);

    // The sessions, the library that names each step, and what the start form picks from
    const {data: sessions,  isLoading: sessionsLoading} = useStudySessions();
    const {data: library,   isLoading: libraryLoading } = useStudyLibrary();
    const {data: protocols                            } = useStudyProtocols();
    const {data: profiles                             } = useAdminProfiles();
    const accounts = profiles.filter((profile: AdminProfile) => profile.study_account);

    return (
        <AdminPage contained={false}>
            <StudyPageHeader
                actions  = {<AdminButton disabled={starting} iconLeft={<LuPlay aria-hidden="true" size={14} />} onClick={() => setStarting(true)} size="sm" variant="primary">Start session</AdminButton>}
                subtitle = "One participant going through a protocol on a study account. Start one here, and open it to follow and steer it."
            />

            <div className="mx-auto flex max-w-[1400px] flex-col gap-4 px-4 pt-6 md:px-6">
                {starting ? (
                    <SessionStartForm
                        accounts  = {accounts}
                        library   = {library}
                        now       = {now}
                        onCancel  = {() => setStarting(false)}
                        onStarted = {(session: StudySession) => navigate(`${SESSIONS_PATH}/${session.id}`)}
                        protocols = {protocols}
                        sessions  = {sessions}
                    />
                ) : null}

                {(sessionsLoading || libraryLoading) ? (
                    <p className="text-sm text-admin-subtext">Loading sessions...</p>
                ) : (sessions.length === 0) ? (
                    <p className="text-sm text-admin-subtext">There are no sessions yet. Start one with the Start session button.</p>
                ) : (
                    <SessionTable library={library} now={now} onOpen={(session: StudySessionSummary) => navigate(`${SESSIONS_PATH}/${session.id}`)} sessions={sessions} />
                )}
            </div>
        </AdminPage>
    );
}
