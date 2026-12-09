/* One study session: what the participant is doing now, and its whole timeline.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/AdminStudySession`

Opened from the Study Sessions table at `/admin/study/sessions/<id>`. While
the session runs, the page asks the backend for it again every few seconds, so
each step's state follows the participant without a reload.

The header and the Now card stay at the top while the page scrolls: the card
says what the participant is doing and holds the buttons for that moment
(`SessionNowCard`). Under them are the session's details and notes, which can
be corrected (`SessionDetails`), and the timeline, where every step shows where
it stands and opens in place for its answers or its attempts
(`SessionTimeline`).

Release takes effect at once. Skip, Restart, End chat, and End session ask
first, because each changes what the participant sees. A move the backend
refuses shows its reason as a toast, and the page stays as it was.

Staff and researchers only (a researcher reaches only the sessions on study
accounts linked to them).

*/
import type { ReactElement           } from "react";
import      { LuCircleStop           } from "react-icons/lu";
import      { useNavigate, useParams } from "react-router-dom";

// From this project
import type { StudyAttempt, StudyStep, StudyStepMove                } from "@/api";
import      { useStudyLibrary                                       } from "@/hooks/queries/useStudyLibrary";
import      { useEndStudySession, useStudySession, useStudyStepMove } from "@/hooks/queries/useStudySessions";
import      { useNow                                                } from "@/hooks/useNow";
import      { AdminButton                                           } from "../components/ui/AdminButton";
import      { AdminPage                                             } from "../components/ui/AdminPage";
import      { AdminPageHeader                                       } from "../components/ui/AdminPageHeader";
import      { SectionHeader                                         } from "../components/ui/SectionHeader";
import      { SessionDetails                                        } from "./components/SessionDetails";
import      { SessionNowCard                                        } from "./components/SessionNowCard";
import      { SessionStandingPill                                   } from "./components/SessionStandingPill";
import      { SessionTimeline                                       } from "./components/SessionTimeline";
import      { stepSummary                                           } from "./protocolSteps";
import      { sessionStanding                                       } from "./sessionStates";

// Where the list of sessions is, and where a protocol's designer is
const SESSIONS_PATH  = "/admin/study/sessions";
const PROTOCOLS_PATH = "/admin/study/protocols";

// How often the page's clocks tick
const SESSION_CLOCK_TICK_MS = 1_000;

// What ending a session asks first
const SESSION_END_QUESTION = "End this session now? Steps that aren't done stay that way, and a chat going on in it ends. This can't be undone.";


// ================================================================================
// Admin Study Session
// ================================================================================
// Load the session and the library, then show its header, Now card, details, and timeline
export function AdminStudySession(): ReactElement {
    const navigate  = useNavigate();
    const sessionId = Number(useParams().id);
    const now       = useNow(SESSION_CLOCK_TICK_MS);

    const {data: session, isLoading: sessionLoading} = useStudySession(sessionId);
    const {data: library, isLoading: libraryLoading} = useStudyLibrary();

    // The researcher's moves (every button waits while one is on its way)
    const move = useStudyStepMove();
    const end  = useEndStudySession();
    const busy = move.isPending || end.isPending;

    // A session that didn't come back isn't the caller's, or the address is wrong (a toast says why)
    if (sessionLoading || libraryLoading) return <AdminPage contained={false}><p className="px-4 pt-6 text-sm text-admin-subtext md:px-6">Loading the session...</p></AdminPage>;
    if (session === null) {
        return (
            <AdminPage contained={false}>
                <AdminPageHeader backTo={SESSIONS_PATH} title="Session" />
                <p className="px-4 pt-6 text-sm text-admin-subtext md:px-6">This session couldn't be opened. It may be on a study account that isn't linked to you.</p>
            </AdminPage>
        );
    }

    // --------------------------------------------------------------------------------
    // Moves
    // --------------------------------------------------------------------------------
    // Make one move on a step, after asking when the move changes what the participant sees
    const onMove = (step: StudyStep, kind: StudyStepMove): void => {
        const question = moveQuestion(kind, step, stepSummary(step.config, library).title);
        if ((question !== null) && !window.confirm(question)) return;
        move.mutate({id: session.id, stepId: step.id, move: kind});
    };

    // End the session early, after asking
    const onEnd = (): void => { if (window.confirm(SESSION_END_QUESTION)) end.mutate(session.id); };

    // Open an attempt's chat: the live chat page while it runs, and the completed chat's page after
    const onOpenChat = (attempt: StudyAttempt): void => { navigate(attempt.running ? `/admin/chat/${attempt.chat_session}` : `/admin/chat/inactive/${attempt.chat_session}`); };

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <AdminPage contained={false}>
            {/* -------------------------------------------------------------------------------- */}
            {/* Header and Now Card (both stay at the top) */}
            {/* -------------------------------------------------------------------------------- */}
            <div className="sticky top-0 z-10">
                <AdminPageHeader
                    actions  = {
                        <>
                            {session.is_pilot ? <span className="rounded-md bg-admin-muted px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-admin-subtext">Pilot</span> : null}
                            <SessionStandingPill standing={sessionStanding(session)} />
                            {(session.status === "active") ? <AdminButton disabled={busy} iconLeft={<LuCircleStop aria-hidden="true" size={14} />} onClick={onEnd} size="sm" variant="outline">End session</AdminButton> : null}
                        </>
                    }
                    backTo   = {SESSIONS_PATH}
                    subtitle = {`${session.username} · ${session.protocol_name}`}
                    title    = {`Participant ${session.participant_code}`}
                />
                <div className="border-b border-admin-border bg-admin-surface/95 px-4 py-3 backdrop-blur md:px-6">
                    <div className="mx-auto max-w-[1100px]">
                        <SessionNowCard busy={busy} library={library} now={now} onMove={onMove} onOpenChat={onOpenChat} session={session} />
                    </div>
                </div>
            </div>

            <div className="mx-auto flex max-w-[1100px] flex-col gap-6 px-4 pt-6 md:px-6">
                {/* -------------------------------------------------------------------------------- */}
                {/* Details */}
                {/* -------------------------------------------------------------------------------- */}
                <SessionDetails key={session.id} now={now} onOpenProtocol={() => navigate(`${PROTOCOLS_PATH}/${session.protocol}`)} session={session} />

                {/* -------------------------------------------------------------------------------- */}
                {/* Timeline */}
                {/* -------------------------------------------------------------------------------- */}
                <section className="flex flex-col gap-3">
                    <SectionHeader subtitle="Every step in order. A step with answers or attempts opens in place." title={`Timeline (${session.steps.length} ${(session.steps.length === 1) ? "step" : "steps"})`} />
                    <SessionTimeline busy={busy} library={library} now={now} onMove={onMove} onOpenChat={onOpenChat} session={session} />
                </section>
            </div>
        </AdminPage>
    );
}


// What a move on a step asks first (null: it is made at once)
function moveQuestion(move: StudyStepMove, step: StudyStep, title: string): string | null {
    const named = `step ${step.position + 1} (${title})`;
    if (move === "skip")     return `Skip ${named}? The participant goes on without it, and a chat going on in it ends. You can restart it afterwards.`;
    if (move === "restart")  return `Restart ${named}? The participant goes back to it${step.config.gate ? ", once you release it" : ""}. A chat step's earlier attempts are kept but no longer count.`;
    if (move === "end-chat") return "End the participant's chat now? If they spoke in it, they can continue to the next step.";
    return null;
}
