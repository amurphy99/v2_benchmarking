/* One step on a session's timeline: where it stands, and what came of it.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/SessionStepRow`

The row looks like the designer's (the step's place, its kind's icon in its
color, what it is, and a stripe of that color down the left edge), so a session
reads as the protocol it was started from. Before the icon comes the step's
mark: a quiet check once it is done, a skip mark when it was passed over, a
hollow ring while the session hasn't reached it, and for the step the session
is on, a live dot, or the pause mark while it waits for its release. That row
is tinted (amber while it waits, like everything that waits for the
researcher), and says what the participant is doing.

A step that waits for the researcher has the same gap above it as on the
designer. Here the gap also holds the Release button until the step is
released, ahead of time too, and says when it was.

The row's own buttons are for the other steps: Skip for one the session hasn't
reached, and Restart for one that is done or was skipped. The step the session
is on has its buttons on the Now card. A row with something to show opens in
place: a chat step's attempts, or a questionnaire's answers.

Bootstrap's rules for buttons square their corners and make them inherit their
font size, so the round button and the small ones carry the `!` modifier.

*/
import type { ReactElement                                                                      } from "react";
import type { IconType                                                                          } from "react-icons";
import      { LuChevronDown, LuCircle, LuCircleCheck, LuCirclePause, LuRotateCcw, LuSkipForward } from "react-icons/lu";

// From this project
import type { StudyAttempt, StudyLibrary, StudyStep, StudyStepMove, StudyStepState } from "@/api";
import      { AdminButton                                                          } from "../../components/ui/AdminButton";
import      { Pill                                                                 } from "../../components/ui/Pill";
import      { stepSummary                                                          } from "../protocolSteps";
import      { clockTime, stepActivity                                              } from "../sessionStates";
import      { STEP_WAIT_BAND_CLASS, STEP_WAIT_BAND_RULE_CLASS, STEP_WAIT_ICON      } from "../stepLooks";
import      { STEP_OPEN_ROW_CLASS, STEP_WAIT_INK_CLASS, stepLook                   } from "../stepLooks";
import      { CuesPill                                                             } from "./CuesPill";
import      { SessionAnswers                                                       } from "./SessionAnswers";
import      { SessionAttempts                                                      } from "./SessionAttempts";
import      { StepTile                                                             } from "./StepTile";

// The pause mark's icon, as a component
const WaitIcon = STEP_WAIT_ICON;

// A row's own buttons stay small (Bootstrap makes a button inherit its font size, so it is forced)
const STEP_ROW_BUTTON_CLASS = "text-xs!";

// The states of the step a running session is on (every other state is a step it isn't on)
const STEP_CURRENT_STATES: readonly StudyStepState[] = ["gated", "ready", "running", "ended", "interrupted"];

// The mark of a step the session isn't on: done, passed over, or not reached yet
const STEP_MARKS: Record<"completed" | "skipped" | "waiting", {icon: IconType; color: string; label: string}> = {
    completed : {icon: LuCircleCheck, color: "text-slate-500", label: "Done"           },
    skipped   : {icon: LuSkipForward, color: "text-slate-400", label: "Skipped"        },
    waiting   : {icon: LuCircle,      color: "text-slate-300", label: "Not reached yet"},
};


// ================================================================================
// Session Step Row
// ================================================================================
// A wait's gap when the step has one, then its line, and what came of it while it is open
export function SessionStepRow({step, library, now, open, live, busy, onToggle, onMove, onOpenChat}: {
    // The step
    step    : StudyStep;      // The step, as the session has it now
    library : StudyLibrary;   // Every questionnaire and text page there is
    now     : number;         // The current time

    // How the row shows
    open : boolean;           // Its attempts or answers are showing
    live : boolean;           // The session is running, so its steps can be steered
    busy : boolean;           // A move is on its way to the backend

    // What its controls do
    onToggle   : () => void;                         // Open or close what came of it
    onMove     : (move: StudyStepMove) => void;      // Release, skip, or restart it
    onOpenChat : (attempt: StudyAttempt) => void;    // Open one of its attempts' chats
}): ReactElement {
    const look    = stepLook(step.config, library);
    const summary = stepSummary(step.config, library);
    const current = live && STEP_CURRENT_STATES.includes(step.state);

    // The row's tint: amber while the session waits here, live green while it is on the step, and gray while it is open
    const waiting = current && (step.state === "gated");
    const tint    = waiting ? "bg-amber-50" : current ? "bg-status-live/5" : open ? STEP_OPEN_ROW_CLASS : "bg-admin-panel";

    // What there is to open: a chat step's attempts, or a questionnaire's answers
    const answered = (step.response !== null);
    const opens    = (step.kind === "chat") || answered;

    // The gate: still holding the step, or when it was released
    const holding = step.config.gate && (step.status === "pending") && (step.released_at === null);

    return (
        <li className="border-b border-admin-border last:border-b-0">
            {/* -------------------------------------------------------------------------------- */}
            {/* Wait */}
            {/* -------------------------------------------------------------------------------- */}
            {step.config.gate ? (
                <div className={`${STEP_WAIT_BAND_CLASS} ${STEP_WAIT_INK_CLASS}`}>
                    <span aria-hidden="true" className={STEP_WAIT_BAND_RULE_CLASS} />
                    <span className="flex shrink-0 items-center gap-1.5">
                        <WaitIcon aria-hidden="true" size={15} />
                        {(step.released_at === null) ? "Waits here for the researcher" : `Waited here · released ${clockTime(step.released_at)}`}
                    </span>
                    {(live && holding) ? <AdminButton className={STEP_ROW_BUTTON_CLASS} disabled={busy} onClick={() => onMove("release")} size="sm" variant={current ? "primary" : "outline"}>{current ? "Release" : "Release ahead of time"}</AdminButton> : null}
                    <span aria-hidden="true" className={STEP_WAIT_BAND_RULE_CLASS} />
                </div>
            ) : null}

            <div className={`relative ${tint}`}>
                {/* The step's color down the row's left edge */}
                <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1.5 ${look.accent}`} />

                {/* -------------------------------------------------------------------------------- */}
                {/* Summary Line */}
                {/* -------------------------------------------------------------------------------- */}
                <div className="flex items-center gap-3 py-2 pl-5 pr-4">
                    <span className="w-6 shrink-0 text-center text-sm font-semibold tabular-nums text-admin-subtext">{step.position + 1}</span>
                    <StepMark current={current} state={step.state} />
                    <StepTile look={look} />
                    <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm text-admin-text ${current ? "font-bold" : "font-semibold"}`}>{summary.title}</span>
                        <span className="block truncate text-xs text-admin-subtext">{summary.details.join(" · ")}</span>
                    </span>
                    {(summary.cues === null) ? null : <CuesPill on={summary.cues} />}

                    {/* Its file has no copy in the session's language: a pilot is shown the English one */}
                    {step.untranslated ? <Pill className="shrink-0" value="Shown in English" variant="paused" /> : null}

                    {/* What came of it, or what is happening in it */}
                    <span className={`hidden shrink-0 text-right text-xs sm:block ${current ? "font-semibold text-admin-text" : "text-admin-subtext"}`}>{outcome(step, current)}</span>

                    {/* Steering a step the session isn't on (the one it is on has its buttons on the Now card) */}
                    {(live && (step.state === "waiting")) ? <AdminButton className={STEP_ROW_BUTTON_CLASS} disabled={busy} iconLeft={<LuSkipForward aria-hidden="true" size={14} />} onClick={() => onMove("skip")} size="sm" variant="outline">Skip</AdminButton> : null}
                    {(live && (step.status !== "pending") && !answered) ? <AdminButton className={STEP_ROW_BUTTON_CLASS} disabled={busy} iconLeft={<LuRotateCcw aria-hidden="true" size={14} />} onClick={() => onMove("restart")} size="sm" variant="outline">Restart</AdminButton> : null}

                    {/* Opens what came of it */}
                    {opens ? (
                        <button aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} step ${step.position + 1}'s ${answered ? "answers" : "attempts"}`} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full! text-admin-subtext hover:bg-admin-muted hover:text-admin-text" onClick={onToggle} type="button">
                            <LuChevronDown aria-hidden="true" className={open ? "rotate-180" : ""} size={18} />
                        </button>
                    ) : <span aria-hidden="true" className="w-8 shrink-0" />}
                </div>

                {/* -------------------------------------------------------------------------------- */}
                {/* What Came of It */}
                {/* -------------------------------------------------------------------------------- */}
                {(open && opens) ? (
                    <div className="border-t border-admin-border py-4 pl-5 pr-4">
                        {(step.response !== null)
                            ? <SessionAnswers library={library} now={now} response={step.response} />
                            : <SessionAttempts attempts={step.attempts} now={now} onOpenChat={onOpenChat} />}
                    </div>
                ) : null}
            </div>
        </li>
    );
}


// --------------------------------------------------------------------------------
// Marks and Outcomes
// --------------------------------------------------------------------------------
// The mark before a step's icon: live or waiting for the step the session is on, quiet for the rest
function StepMark({state, current}: {state: StudyStepState; current: boolean}): ReactElement {
    if (current && (state === "gated")) return <LuCirclePause aria-label="Waiting for its release" className="shrink-0 text-amber-600" role="img" size={18} />;
    if (current) return <span aria-label="The session is on this step" className="flex h-[18px] w-[18px] shrink-0 items-center justify-center" role="img"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-status-live" /></span>;

    // A step of a session that is over, still pending, was never reached
    const {icon: Icon, color, label} = STEP_MARKS[((state === "completed") || (state === "skipped")) ? state : "waiting"];
    return <Icon aria-label={label} className={`shrink-0 ${color}`} role="img" size={18} />;
}

// What to say at a row's end: what the participant is doing in it, or when it was done or skipped
function outcome(step: StudyStep, current: boolean): string {
    if (current) return stepActivity(step);
    if ((step.completed_at === null) || (step.status === "pending")) return "";

    const when  = clockTime(step.completed_at);
    const tries = (step.attempts.length > 1) ? ` · ${step.attempts.length} attempts` : "";
    if (step.status === "skipped")     return `Skipped ${when}`;
    if (step.kind === "questionnaire") return `Answered ${when}`;
    return (step.kind === "chat") ? `Done ${when}${tries}` : `Read ${when}`;
}
