/* The Study Sessions page's table: every study session as one row.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/SessionTable`

Running sessions come first, then the rest, newest first. A row says where its
session stands, who the participant is, which protocol and account it runs on,
when it started, and how far through its steps it is. A running session's row
also names the step it is on and what the participant is doing there. A row
whose session is waiting for the researcher is tinted, with a filled mark,
since it is the one thing on the page that needs someone.

Clicking a row opens its session's page. The participant's ID is a button, so
the keyboard reaches each row too.

Bootstrap's rules outrank Tailwind's classes in two places here: a table row's
border (its width and color), and a button's corners and font size. Each carries
the `!` modifier.

*/
import type { MouseEvent, ReactElement } from "react";

// From this project
import type { StudyLibrary, StudySessionSummary                      } from "@/api";
import      { languageLabel                                          } from "../../components/participants/ParticipantSettingsFields";
import      { stepSummary                                            } from "../protocolSteps";
import      { dayTime, elapsedMinutes, sessionStanding, stepActivity } from "../sessionStates";
import      { stepLook                                               } from "../stepLooks";
import      { SessionStandingPill                                    } from "./SessionStandingPill";
import      { StepTile                                               } from "./StepTile";

// The language sessions run in unless their account is set to another (a row names only others)
const SESSION_USUAL_LANGUAGE = "en-US";

// One heading cell, one cell of a row, and the rule under every row but the last
const TABLE_HEAD_CLASS = "px-4 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-admin-subtext";
const TABLE_CELL_CLASS = "px-4 py-3 align-top";
const TABLE_RULE_CLASS = "border-b! border-admin-border! last:border-b-0!";


// ================================================================================
// Session Table
// ================================================================================
// One row per session, running ones first
export function SessionTable({sessions, library, now, onOpen}: {
    sessions : StudySessionSummary[];                    // Every session the page shows, newest first
    library  : StudyLibrary;                             // Every questionnaire and text page there is (it names each step)
    now      : number;                                   // The current time, for how long each has been going
    onOpen   : (session: StudySessionSummary) => void;   // Open one session's page
}): ReactElement {
    return (
        <div className="overflow-x-auto rounded-xl border border-admin-border bg-admin-panel shadow-sm">
            <table className="w-full min-w-[920px] border-collapse text-sm">
                <thead>
                    <tr className="border-b! border-admin-border! bg-admin-muted2">
                        <th className={TABLE_HEAD_CLASS} scope="col">Status</th>
                        <th className={TABLE_HEAD_CLASS} scope="col">Participant</th>
                        <th className={TABLE_HEAD_CLASS} scope="col">Protocol</th>
                        <th className={TABLE_HEAD_CLASS} scope="col">Account</th>
                        <th className={TABLE_HEAD_CLASS} scope="col">Started</th>
                        <th className={TABLE_HEAD_CLASS} scope="col">Steps</th>
                    </tr>
                </thead>
                <tbody>
                    {runningFirst(sessions).map((session: StudySessionSummary) => <SessionRow key={session.id} library={library} now={now} onOpen={() => onOpen(session)} session={session} />)}
                </tbody>
            </table>
        </div>
    );
}


// Running sessions first, each group in the order it came (newest first)
function runningFirst(sessions: StudySessionSummary[]): StudySessionSummary[] {
    const running = sessions.filter((session: StudySessionSummary) => session.status === "active");
    const over    = sessions.filter((session: StudySessionSummary) => session.status !== "active");
    return [...running, ...over];
}


// --------------------------------------------------------------------------------
// Session Row
// --------------------------------------------------------------------------------
// One session: where it stands (and what it is on), who, what, when, and how far
function SessionRow({session, library, now, onOpen}: {
    session : StudySessionSummary;   // The session
    library : StudyLibrary;          // Every questionnaire and text page there is
    now     : number;                // The current time
    onOpen  : () => void;            // Open its page
}): ReactElement {
    const standing = sessionStanding(session);
    const current  = session.current_step;

    // How far it is: the step a running one is on, or how many steps a finished one got done
    const reached  = (current === null) ? session.steps_done : current.position;
    const progress = (current === null) ? `${session.steps_done} of ${session.steps_total} done` : `Step ${current.position + 1} of ${session.steps_total}`;

    return (
        <tr className={`cursor-pointer hover:bg-admin-muted ${TABLE_RULE_CLASS} ${(standing === "waiting") ? "bg-amber-50" : ""}`} onClick={onOpen}>
            {/* Where it stands, and for a running one the step it is on */}
            <td className={TABLE_CELL_CLASS}>
                <SessionStandingPill standing={standing} />
                {(current === null) ? null : (
                    <div className="mt-2 flex items-center gap-1.5 text-xs text-admin-subtext">
                        <StepTile look={stepLook(current.config, library)} size="sm" />
                        <span className="min-w-0"><span className="font-medium text-admin-text">{stepSummary(current.config, library).title}</span> · {stepActivity(current)}</span>
                    </div>
                )}
            </td>

            {/* Who */}
            <td className={TABLE_CELL_CLASS}>
                <button className="rounded-md! p-0 text-left text-base! font-semibold text-admin-text hover:underline" onClick={(event: MouseEvent<HTMLButtonElement>) => { event.stopPropagation(); onOpen(); }} type="button">{session.participant_code}</button>
                {session.is_pilot ? <span className="ml-2 rounded-md bg-admin-muted px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-admin-subtext">Pilot</span> : null}
            </td>

            {/* What it runs, and on which account */}
            <td className={`${TABLE_CELL_CLASS} text-admin-text`}>{session.protocol_name}</td>
            <td className={TABLE_CELL_CLASS}>
                <div className="text-admin-text">{session.username}</div>
                {(session.language === SESSION_USUAL_LANGUAGE) ? null : <div className="text-xs text-admin-subtext">{languageLabel(session.language)}</div>}
            </td>

            {/* When, and for how long */}
            <td className={TABLE_CELL_CLASS}>
                <div className="whitespace-nowrap text-admin-text">{dayTime(session.started_at, now)}</div>
                <div className="text-xs text-admin-subtext">{(session.ended_at === null) ? `${elapsedMinutes(session.started_at, now)} so far` : `took ${elapsedMinutes(session.started_at, session.ended_at)}`}</div>
            </td>

            {/* How far */}
            <td className={TABLE_CELL_CLASS}>
                <div className="whitespace-nowrap text-admin-text">{progress}</div>
                <div aria-hidden="true" className="mt-1.5 h-1.5 w-24 overflow-hidden rounded-full bg-admin-muted">
                    <div className={`h-full rounded-full ${(session.status === "active") ? "bg-status-live" : "bg-admin-borderStrong"}`} style={{width: `${(session.steps_total === 0) ? 0 : (100 * reached / session.steps_total)}%`}} />
                </div>
            </td>
        </tr>
    );
}
