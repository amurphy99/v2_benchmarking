/* The study page's buttons: filled for the way forward, quiet for the rest.
--------------------------------------------------------------------------------
`@frontend/src/pages/study/components/StudyButton`

The same rounded, at least 44 px tall buttons as the chat's controls, so a
session's screens and its speech tasks feel like one page. Each screen has one
filled button at most: Continue, Next, Submit, or Try again.

Bootstrap's own rules for buttons outrank Tailwind's classes, so the corners,
spacing, and borders carry the `!` modifier.

*/
import type { ReactElement, ReactNode } from "react";

// What every button shares, then each kind's colors
const STUDY_BUTTON_CLASS = "flex min-h-11 items-center justify-center gap-2! rounded-full! px-7! py-2! text-lg font-semibold transition disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chat-accent";
const STUDY_BUTTON_KINDS = {
    forward : "border-2! border-chat-accent! bg-chat-accent text-white enabled:hover:brightness-110",
    quiet   : "border-2! border-chat-border! bg-chat-panel text-chat-subtext enabled:hover:border-chat-subtext! enabled:hover:text-chat-text",
};


// ================================================================================
// Study Button
// ================================================================================
// One button: the way forward, or a quieter one beside it
export function StudyButton({kind = "forward", disabled = false, onClick, children}: {
    kind?     : keyof typeof STUDY_BUTTON_KINDS | undefined;   // Filled (the way forward) or quiet
    disabled? : boolean | undefined;                           // It can't be pressed right now
    onClick   : () => void;                                    // What pressing it does
    children  : ReactNode;                                     // Its words
}): ReactElement {
    return <button className={`${STUDY_BUTTON_CLASS} ${STUDY_BUTTON_KINDS[kind]}`} disabled={disabled} onClick={onClick} type="button">{children}</button>;
}
