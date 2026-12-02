/* A session's timeline: every step in order, with where each one stands.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/SessionTimeline`

One row per step (`SessionStepRow`), in the order the participant meets them.
The list keeps which rows are open, so a row stays open while the page asks the
backend for the session again every few seconds.

Bootstrap's rules for lists outrank Tailwind's classes, so the list's margin and
padding carry the `!` modifier.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";

// From this project
import type { StudyAttempt, StudyLibrary, StudySession, StudyStep, StudyStepMove } from "@/api";
import      { SessionStepRow                                                     } from "./SessionStepRow";


// ================================================================================
// Session Timeline
// ================================================================================
// The session's steps as rows, each opening in place
export function SessionTimeline({session, library, now, busy, onMove, onOpenChat}: {
    session    : StudySession;                                    // The session, whole
    library    : StudyLibrary;                                    // Every questionnaire and text page there is
    now        : number;                                          // The current time
    busy       : boolean;                                         // A move is on its way to the backend
    onMove     : (step: StudyStep, move: StudyStepMove) => void;  // Release, skip, or restart a step
    onOpenChat : (attempt: StudyAttempt) => void;                 // Open an attempt's chat
}): ReactElement {
    // The steps whose attempts or answers are showing, by step id
    // (each change starts from the latest list, so two rows opened at once both stay open)
    const [open, setOpen] = useState<number[]>([]);
    const toggle = (stepId: number): void => setOpen((shown: number[]) => shown.includes(stepId) ? shown.filter((id: number) => id !== stepId) : [...shown, stepId]);

    return (
        <ol aria-label="The session's steps, in order" className="m-0! list-none overflow-hidden rounded-xl border border-admin-border bg-admin-panel p-0! shadow-sm">
            {session.steps.map((step: StudyStep) => (
                <SessionStepRow
                    busy       = {busy}
                    key        = {step.id}
                    library    = {library}
                    live       = {session.status === "active"}
                    now        = {now}
                    onMove     = {(move: StudyStepMove) => onMove(step, move)}
                    onOpenChat = {onOpenChat}
                    onToggle   = {() => toggle(step.id)}
                    open       = {open.includes(step.id)}
                    step       = {step}
                />
            ))}
        </ol>
    );
}
