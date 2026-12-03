/* What takes a study chat's controls' place once the chat is over.
--------------------------------------------------------------------------------
`@frontend/src/pages/study/components/StudyChatEndBar`

A study session's chat step ends in one of two ways for the participant. A
chat that ended normally, with the participant having spoken, is done: the bar
says so and offers Continue. One that stopped any other way offers Try again,
which starts the task over from a fresh stage. For the moment between the chat
closing and the backend saying which it was, the bar only says it is finishing
up. Unlike the chat page's own end bar, it shows none of the chat's numbers.

*/
import type { ReactElement } from "react";

// From this project
import type { StudyText   } from "../studyText";
import      { StudyButton } from "./StudyButton";

// How the chat came out: not known yet, done, or stopped before it was finished
export type StudyChatOutcome = "finishing" | "ended" | "stopped";

// The dot before each outcome's words
const STUDY_OUTCOME_DOTS: Record<StudyChatOutcome, string> = {
    finishing : "animate-pulse bg-status-offline",
    ended     : "bg-status-live",
    stopped   : "bg-status-paused",
};


// ================================================================================
// Study Chat End Bar
// ================================================================================
// What became of the chat, and the one button that goes with it
export function StudyChatEndBar({outcome, text, pending, failed, onContinue, onRetry}: {
    outcome    : StudyChatOutcome;   // How the chat came out
    text       : StudyText;          // The study page's own words
    pending    : boolean;            // Continue is on its way to the backend
    failed     : boolean;            // Continue didn't go through
    onContinue : () => void;         // Go on to the session's next step
    onRetry    : () => void;         // Start the task over
}): ReactElement {
    const words = {finishing: text.chatFinishing, ended: text.chatEnded, stopped: text.chatStopped}[outcome];

    return (
        <div className="flex flex-col items-center gap-3! rounded-2xl border border-chat-border! bg-chat-panel px-5! py-3! shadow-sm sm:flex-row sm:justify-between">
            {/* What became of the chat, and what went wrong with the last press */}
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-base text-chat-text" role="status">
                <span className="flex items-center gap-2 font-semibold">
                    <span aria-hidden="true" className={`h-3 w-3 rounded-full ${STUDY_OUTCOME_DOTS[outcome]}`} />
                    {words}
                </span>
                {failed ? <span className="font-medium text-status-error">{text.moveFailed}</span> : null}
            </div>

            {/* The way forward */}
            {(outcome === "ended")   ? <StudyButton disabled={pending} onClick={onContinue}>{pending ? text.working : text.goOn}</StudyButton> : null}
            {(outcome === "stopped") ? <StudyButton onClick={onRetry}>{text.tryAgain}</StudyButton>                                         : null}
        </div>
    );
}
