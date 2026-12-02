/* A chat step's attempts on a session's page: each chat the participant opened.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/SessionAttempts`

Every attempt at a chat step is kept and numbered, so this lists them all,
oldest first: when each began, how long it ran, and how it ended. One the step
can be continued from (it ended normally, and the participant spoke) has a
check, one going on now a live dot, and any other a warning mark. An attempt
from before the step was restarted stays in the list, marked as no longer
counting. Each one opens its chat: the live chat page while it runs, and the
completed chat's page afterwards.

Bootstrap's rules for lists and buttons outrank Tailwind's classes, so the
list's margin and padding, and the small button's font size, carry the `!`
modifier.

*/
import type { ReactElement                   } from "react";
import      { LuCircleCheck, LuTriangleAlert } from "react-icons/lu";

// From this project
import type { StudyAttempt                                           } from "@/api";
import      { AdminButton                                            } from "../../components/ui/AdminButton";
import      { attemptFinished, attemptOutcome, dayTime, elapsedClock } from "../sessionStates";


// ================================================================================
// Session Attempts
// ================================================================================
// Each attempt: its number, when and how long, how it ended, and the way to its chat
export function SessionAttempts({attempts, now, onOpenChat}: {
    attempts   : StudyAttempt[];                    // The step's attempts, oldest first
    now        : number;                            // The current time, for one still running
    onOpenChat : (attempt: StudyAttempt) => void;   // Open an attempt's chat
}): ReactElement {
    if (attempts.length === 0) return <p className="m-0! text-sm text-admin-subtext">The participant hasn't started this chat yet.</p>;

    return (
        <ol aria-label="Attempts at this step" className="m-0! flex list-none flex-col gap-2 p-0!">
            {attempts.map((attempt: StudyAttempt) => (
                <li className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-admin-border bg-admin-panel px-3 py-2 ${attempt.counts ? "" : "opacity-60"}`} key={attempt.chat_session}>
                    <div className="flex min-w-0 items-center gap-2.5">
                        <AttemptMark attempt={attempt} />
                        <div className="min-w-0">
                            <div className="text-sm text-admin-text">
                                <span className="font-semibold">Attempt {attempt.number}</span> · {dayTime(attempt.started_at, now)} · {elapsedClock(attempt.started_at, (attempt.ended_at === null) ? now : attempt.ended_at)}
                            </div>
                            <div className="text-xs text-admin-subtext">{attemptOutcome(attempt)}{attempt.counts ? "" : " · from before the step was restarted, so it no longer counts"}</div>
                        </div>
                    </div>
                    <AdminButton className="text-xs!" onClick={() => onOpenChat(attempt)} size="sm" variant="outline">{attempt.running ? "Open live chat" : "Open chat"}</AdminButton>
                </li>
            ))}
        </ol>
    );
}


// The mark before an attempt: going on now, good to continue from, or neither
function AttemptMark({attempt}: {attempt: StudyAttempt}): ReactElement {
    if (attempt.running)          return <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-status-live" />;
    if (attemptFinished(attempt)) return <LuCircleCheck   aria-hidden="true" className="shrink-0 text-slate-500" size={16} />;
    return                               <LuTriangleAlert aria-hidden="true" className="shrink-0 text-amber-600" size={16} />;
}
