/* What a study session's states are called, and how its times are written.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/sessionStates`

The session pages say the same thing in several places: the Study Sessions
table, the Now card, and each row of a session's timeline. This holds their
words. A running session is "waiting for you" while the step it is on waits for
its release, since that is the one moment the page needs the researcher, and
"running" otherwise. What the participant is doing comes from the step's kind
and its state (the backend's `services/study/README.md` lists the states).

Times are written short: the clock time for today, the day with it for another
day, and how long something has been going on as minutes and seconds.

*/
// From this project
import type { ChatEndReason, StudyAttempt, StudyCurrentStep, StudySessionSummary, StudyStep } from "@/api";
import      { dateFormatShort, dateFormatTime, formatElapsed_s                              } from "@/utils/styling/numFormatting";

// Where a session stands for someone scanning the list (a running one may wait for the researcher)
export type SessionStanding = "waiting" | "running" | "completed" | "ended_early";

// What each standing is called
export const SESSION_STANDING_LABELS: Record<SessionStanding, string> = {
    waiting     : "Waiting for you",
    running     : "Running",
    completed   : "Completed",
    ended_early : "Ended early",
};

// How a chat ended, as a researcher reads it ("": closed with no end on record)
export const CHAT_END_LABELS: Record<ChatEndReason, string> = {
    client       : "The participant ended it",
    task         : "The task ended itself",
    listener     : "A researcher ended it",
    idle         : "It went quiet and ended on its own",
    disconnected : "The connection dropped",
    ""           : "Closed with no end on record",
};

// The ends that are normal ones: a chat step counts as done only after one of them
// (`ChatSession.NORMAL_END_REASONS` in `backend/chat_app/models/chat.py`)
const CHAT_NORMAL_END_REASONS: readonly ChatEndReason[] = ["client", "task", "listener"];

// Milliseconds in a minute and in a day
const MINUTE_MS = 60_000;
const DAY_MS    = 86_400_000;


// --------------------------------------------------------------------------------
// States
// --------------------------------------------------------------------------------
// Where a session stands: a running one whose step waits for its release waits for the researcher
export function sessionStanding(session: Pick<StudySessionSummary, "status" | "current_step">): SessionStanding {
    if (session.status !== "active") return session.status;
    return ((session.current_step !== null) && (session.current_step.state === "gated")) ? "waiting" : "running";
}

// What the participant is doing on the step a running session is on, in a few words
export function stepActivity(step: Pick<StudyCurrentStep, "config" | "state">): string {
    if (step.state === "gated")       return "Waiting for you to release it";
    if (step.state === "running")     return "Chat running";
    if (step.state === "ended")       return "Chat ended, waiting for the participant to continue";
    if (step.state === "interrupted") return "Chat interrupted, the participant can try again";

    // An open step with nothing going on yet: a page being read, a form filled in, a chat not started
    if (step.config.kind === "text_page")     return "Reading";
    if (step.config.kind === "questionnaire") return "Answering";
    return "Chat not started yet";
}

// The attempt a chat step's state follows: its latest since the step's last restart (or none)
export function latestAttempt(step: Pick<StudyStep, "attempts">): StudyAttempt | undefined {
    const counted = step.attempts.filter((attempt: StudyAttempt) => attempt.counts);
    return counted[counted.length - 1];
}

// Whether a step can be continued from an attempt: it ended normally, and the participant spoke
export function attemptFinished(attempt: StudyAttempt): boolean {
    return CHAT_NORMAL_END_REASONS.includes(attempt.end_reason) && attempt.spoke;
}

// How one attempt went, in a few words
export function attemptOutcome(attempt: StudyAttempt): string {
    if (attempt.running) return "Running now";
    return attempt.spoke ? CHAT_END_LABELS[attempt.end_reason] : `${CHAT_END_LABELS[attempt.end_reason]} (the participant never spoke)`;
}


// --------------------------------------------------------------------------------
// Times
// --------------------------------------------------------------------------------
// A moment's clock time ("10:41 AM")
export function clockTime(iso: string): string {
    return dateFormatTime.format(new Date(iso));
}

// A moment with its day: "Today" for today, the weekday for the last few days, else the date
export function dayTime(iso: string, now: number): string {
    const moment   = new Date(iso);
    const sameDay  = (new Date(now).toDateString() === moment.toDateString());
    const lastWeek = (now - moment.getTime()) < (6 * DAY_MS);
    if (sameDay)  return `Today, ${dateFormatTime.format(moment)}`;
    if (lastWeek) return `${moment.toLocaleDateString("en-US", {weekday: "short"})}, ${dateFormatTime.format(moment)}`;
    return `${dateFormatShort.format(moment)}, ${dateFormatTime.format(moment)}`;
}

// How long it is from one moment to another (or to now), as a running clock ("3:12", "1:04:09")
export function elapsedClock(fromIso: string, to: string | number): string {
    const until = (typeof to === "number") ? to : new Date(to).getTime();
    return formatElapsed_s(Math.max(0, until - new Date(fromIso).getTime()));
}

// How long it is from one moment to another (or to now), in round minutes ("32 min", "1 h 5 min")
export function elapsedMinutes(fromIso: string, to: string | number): string {
    const until   = (typeof to === "number") ? to : new Date(to).getTime();
    const minutes = Math.floor(Math.max(0, until - new Date(fromIso).getTime()) / MINUTE_MS);
    if (minutes < 1)  return "under a minute";
    if (minutes < 60) return `${minutes} min`;
    return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
