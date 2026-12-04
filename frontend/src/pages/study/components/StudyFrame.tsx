/* The frame around a study account's screens: progress, the screen, log out.
--------------------------------------------------------------------------------
`@frontend/src/pages/study/components/StudyFrame`

Every screen of the study page but a speech task sits in this frame (a speech
task fills the page with the chat's own stage). It is the chat page's colors
with no header, footer, or navigation menu. The top row holds the progress
mark, when the session shows one, in the middle of the page (where a speech
task has it too, so it never moves between steps), and the Log out button,
which the page gives only while no session is running, so a participant can't
sign the shared account out partway through. Under that row the frame says
when the backend can't be reached, and gives a screen's note: a pilot session's
questionnaire or text page that isn't translated yet is shown in English, and
the note says so in the page's own language.

The screen takes one of three widths: a message card in the middle of the page,
a page of text, or a questionnaire, whose rating grids need the most room.

Bootstrap's own rules for buttons and spacing outrank Tailwind's classes, so
those carry the `!` modifier.

*/
import type { ReactElement, ReactNode } from "react";
import      { LuLogOut                } from "react-icons/lu";

// From this project
import type { StudyProgress     } from "@/api";
import type { StudyText         } from "../studyText";
import      { StudyProgressMark } from "./StudyProgressMark";

// What the frame holds: a message card, a page of text, or a questionnaire
export type StudyFrameLayout = "message" | "text" | "form";

// How wide each kind of screen is, and where it sits (a message is centered on the page)
const STUDY_FRAME_LAYOUTS: Record<StudyFrameLayout, string> = {
    message : "max-w-xl items-center justify-center",
    text    : "max-w-3xl py-6",
    form    : "max-w-5xl py-6",
};


// ================================================================================
// Study Frame
// ================================================================================
// The top row, a line when the backend can't be reached, then the screen
export function StudyFrame({layout, text, progress = null, offline = false, note, onLogOut, children}: {
    layout    : StudyFrameLayout;                 // What the frame holds
    text      : StudyText;                        // The page's words
    progress? : StudyProgress | null | undefined; // How far along the session is (null: no mark)
    offline?  : boolean | undefined;              // The backend can't be reached right now
    note?     : string | undefined;               // A line about this screen, said over it (none without it)
    onLogOut? : (() => void) | undefined;         // Sign the account out (no button without it)
    children  : ReactNode;                        // The screen
}): ReactElement {
    return (
        <div className="flex min-h-dvh flex-col bg-chat-surface px-4! py-4! md:px-8">
            {/* Progress in the middle, and the only way off the page on the right */}
            <div className="grid min-h-11 grid-cols-[1fr_auto_1fr] items-center gap-4!">
                <span />
                {(progress !== null) ? <StudyProgressMark progress={progress} text={text} /> : <span />}
                {(onLogOut !== undefined) ? (
                    <button className="flex min-h-11 items-center gap-2! justify-self-end rounded-full! border! border-chat-border! bg-chat-panel px-4! text-base font-medium text-chat-subtext hover:text-chat-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chat-accent" onClick={onLogOut} type="button">
                        <LuLogOut aria-hidden="true" size={18} /> {text.logOut}
                    </button>
                ) : null}
            </div>

            {/* Said while the page can't reach the backend (it keeps asking) */}
            {offline ? <div className="mx-auto mt-3! rounded-full bg-status-paused/15 px-4! py-1.5 text-base font-medium text-chat-text" role="status">{text.unreachable}</div> : null}

            {/* Said about the screen itself (it isn't in the page's language yet) */}
            {(note !== undefined) ? <div className="mx-auto mt-3! rounded-full border border-chat-border! bg-chat-panel px-4! py-1.5 text-base font-medium text-chat-subtext" role="note">{note}</div> : null}

            {/* The screen (the app's layout already wraps every page in the document's one `main`) */}
            <div className={`mx-auto flex w-full flex-1 flex-col ${STUDY_FRAME_LAYOUTS[layout]}`}>{children}</div>
        </div>
    );
}
