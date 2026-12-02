/* A session page's Now card: what the participant is doing, and what to do.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/SessionNowCard`

Pinned over the timeline, so a researcher running a session always has the step
it is on in front of them, with the buttons that matter at that moment:

- Waiting for its release: the card turns amber, and Release is its one button.
- A page or a questionnaire is open: how long the participant has had it.
- A chat is going on: how long it has run, the way to the live chat, End chat.
- A chat is over: how it ended, and what the participant can do next (continue,
  or try again), with the way to that chat.

Skip is always there, and Restart once a chat step has an attempt to set aside.
Once the session is over the card says how it ended, and holds no buttons.

*/
import type { ReactElement                                        } from "react";
import      { LuCirclePause, LuRotateCcw, LuSkipForward, LuSquare } from "react-icons/lu";

// From this project
import type { StudyAttempt, StudyLibrary, StudySession, StudyStep, StudyStepMove                   } from "@/api";
import      { AdminButton                                                                          } from "../../components/ui/AdminButton";
import      { stepSummary                                                                          } from "../protocolSteps";
import      { attemptOutcome, clockTime, elapsedClock, elapsedMinutes, latestAttempt, stepActivity } from "../sessionStates";
import      { stepLook                                                                             } from "../stepLooks";
import      { CuesPill                                                                             } from "./CuesPill";
import      { StepTile                                                                             } from "./StepTile";

// The card's frame: while a session runs, while it waits for the researcher, and once it is over
// (`border-[1px]`: Bootstrap's own `border` class would force its gray onto the outline)
const NOW_CARD_CLASS    = "relative overflow-hidden rounded-xl border-[1px] shadow-sm";
const NOW_RUNNING_CLASS = "border-admin-borderStrong bg-admin-panel";
const NOW_WAITING_CLASS = "border-amber-400 bg-amber-50";
const NOW_OVER_CLASS    = "border-admin-border bg-admin-panel";

// The small heading over the card's content
const NOW_HEADING_CLASS = "text-[11px] font-bold uppercase tracking-wider";


// ================================================================================
// Session Now Card
// ================================================================================
// The step the session is on, what the participant is doing in it, and this moment's buttons
export function SessionNowCard({session, library, now, busy, onMove, onOpenChat}: {
    session    : StudySession;                                     // The session, whole
    library    : StudyLibrary;                                     // Every questionnaire and text page there is
    now        : number;                                           // The current time, for how long things have been going
    busy       : boolean;                                          // A move is on its way to the backend
    onMove     : (step: StudyStep, move: StudyStepMove) => void;   // Release, skip, or restart the step, or end its chat
    onOpenChat : (attempt: StudyAttempt) => void;                  // Open an attempt's chat
}): ReactElement {
    // A session that is over is on no step
    const current = session.current_step;
    const step    = (current === null) ? undefined : session.steps.find((entry: StudyStep) => entry.id === current.id);
    if (step === undefined) return <SessionOver session={session} />;

    const look    = stepLook(step.config, library);
    const summary = stepSummary(step.config, library);
    const attempt = latestAttempt(step);
    const waiting = (step.state === "gated");

    return (
        <section aria-label="What the session is on now" className={`${NOW_CARD_CLASS} ${waiting ? NOW_WAITING_CLASS : NOW_RUNNING_CLASS}`}>
            <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1.5 ${look.accent}`} />
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3 pl-5 pr-4">
                {/* -------------------------------------------------------------------------------- */}
                {/* The Step, and What Is Happening in It */}
                {/* -------------------------------------------------------------------------------- */}
                <div className="flex min-w-0 flex-col gap-2">
                    <div className={`${NOW_HEADING_CLASS} ${waiting ? "text-amber-900" : "text-status-live"}`}>Now · step {step.position + 1} of {session.steps.length}</div>
                    <div className="flex min-w-0 items-center gap-3">
                        <StepTile look={look} />
                        <div className="min-w-0">
                            <div className="truncate text-base font-semibold text-admin-text">{summary.title}</div>
                            <div className="truncate text-xs text-admin-subtext">{summary.details.join(" · ")}</div>
                        </div>
                        {(summary.cues === null) ? null : <CuesPill on={summary.cues} />}
                    </div>
                    <div className="flex items-center gap-2 text-sm text-admin-text">
                        {waiting ? <LuCirclePause aria-hidden="true" className="shrink-0 text-amber-700" size={18} /> : <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-status-live" />}
                        <span>{nowLine(step, attempt, now)}</span>
                    </div>
                </div>

                {/* -------------------------------------------------------------------------------- */}
                {/* This Moment's Buttons */}
                {/* -------------------------------------------------------------------------------- */}
                <div className="flex flex-wrap items-center gap-2">
                    {waiting ? <AdminButton disabled={busy} onClick={() => onMove(step, "release")} variant="primary">Release</AdminButton> : null}
                    {(attempt !== undefined) ? <AdminButton onClick={() => onOpenChat(attempt)} variant={attempt.running ? "primary" : "outline"}>{attempt.running ? "Open live chat" : "Open chat"}</AdminButton> : null}
                    {(step.state === "running") ? <AdminButton disabled={busy} iconLeft={<LuSquare aria-hidden="true" size={14} />} onClick={() => onMove(step, "end-chat")} variant="outline">End chat</AdminButton> : null}
                    <Divider />
                    <AdminButton disabled={busy} iconLeft={<LuSkipForward aria-hidden="true" size={14} />} onClick={() => onMove(step, "skip")} variant="outline">Skip</AdminButton>
                    {(attempt !== undefined) ? <AdminButton disabled={busy} iconLeft={<LuRotateCcw aria-hidden="true" size={14} />} onClick={() => onMove(step, "restart")} variant="outline">Restart</AdminButton> : null}
                </div>
            </div>
        </section>
    );
}


// A thin upright rule between the buttons for this moment and the ones that are always there
function Divider(): ReactElement {
    return <span aria-hidden="true" className="mx-1 hidden h-6 w-px bg-admin-border sm:block" />;
}

// What is happening in the step, in a sentence, with how long it has been going
function nowLine(step: StudyStep, attempt: StudyAttempt | undefined, now: number): string {
    if (step.state === "gated") return "Waiting for you. The participant's screen asks them to wait until you release this step.";

    // A chat step follows its latest attempt
    if (attempt !== undefined) {
        if (step.state === "running")     return `Chat running for ${elapsedClock(attempt.started_at, now)} (attempt ${attempt.number}).`;
        if (step.state === "ended")       return `Chat over: ${lowerFirst(attemptOutcome(attempt))}. Waiting for the participant to press Continue.`;
        if (step.state === "interrupted") return `Chat interrupted: ${lowerFirst(attemptOutcome(attempt))}. The participant can try again.`;
    }

    // An open step with nothing going on: how long the participant's page has had it
    if (step.opened_at === null) return `${stepActivity(step)}. It hasn't come up on the participant's screen yet.`;
    return `${stepActivity(step)}, for ${elapsedClock(step.opened_at, now)} so far.`;
}

// A sentence's start made lowercase, to follow a colon
function lowerFirst(text: string): string {
    return text.charAt(0).toLowerCase() + text.slice(1);
}


// --------------------------------------------------------------------------------
// A Session That Is Over
// --------------------------------------------------------------------------------
// How the session ended: when, how long it took, and what became of its steps
function SessionOver({session}: {session: StudySession}): ReactElement {
    const finished = (session.status === "completed");
    const ended    = (session.ended_at === null) ? "" : ` at ${clockTime(session.ended_at)}, after ${elapsedMinutes(session.started_at, session.ended_at)}`;

    // How many steps were done, passed over, and never reached
    const count  = (status: StudyStep["status"]): number => session.steps.filter((step: StudyStep) => step.status === status).length;
    const counts = [`${count("completed")} done`, `${count("skipped")} skipped`, `${count("pending")} not reached`].filter((part: string) => !part.startsWith("0 "));

    return (
        <section aria-label="How the session ended" className={`${NOW_CARD_CLASS} ${NOW_OVER_CLASS} px-5 py-3`}>
            <div className={`${NOW_HEADING_CLASS} text-admin-subtext`}>{finished ? "Finished" : "Ended early"}</div>
            <div className="mt-1 text-sm text-admin-text">
                {finished ? "The participant reached the end of the session" : "A researcher ended this session before its last step"}{ended}. Of its {session.steps.length} steps: {counts.join(", ")}.
            </div>
        </section>
    );
}
