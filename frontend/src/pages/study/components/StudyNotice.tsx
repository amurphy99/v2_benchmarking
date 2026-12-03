/* A study screen that is only a message: wait, thank you, or one moment.
--------------------------------------------------------------------------------
`@frontend/src/pages/study/components/StudyNotice`

One card in the middle of the page, with a mark over its words that says at a
glance what kind of moment it is: a spinner while the page works something out,
a pause while the participant waits for the researcher, a check once something
is done, and a flag when the session was ended early. A card can hold a button
under its words (Continue, after a speech task).

Bootstrap's own rules for headings and paragraphs outrank Tailwind's classes,
so their sizes and margins carry the `!` modifier.

*/
import type { ReactElement, ReactNode              } from "react";
import type { IconType                             } from "react-icons";
import      { LuCircleCheck, LuCirclePause, LuFlag } from "react-icons/lu";

// What kind of moment the card is for
export type StudyNoticeMark = "working" | "waiting" | "done" | "stopped";

// Each still mark's icon and color (a card that is working spins instead)
const STUDY_NOTICE_MARKS: Record<Exclude<StudyNoticeMark, "working">, {icon: IconType; color: string}> = {
    waiting : {icon: LuCirclePause, color: "text-chat-accent" },
    done    : {icon: LuCircleCheck, color: "text-status-live" },
    stopped : {icon: LuFlag,        color: "text-chat-subtext"},
};


// ================================================================================
// Study Notice
// ================================================================================
// The mark, the heading when there is one, the words, and anything the page puts under them
export function StudyNotice({mark, title, body, children}: {
    mark      : StudyNoticeMark;         // What kind of moment it is
    title?    : string | undefined;      // The heading (none for a moment that passes by itself)
    body      : string;                  // A sentence or two
    children? : ReactNode | undefined;   // Under the words: a button
}): ReactElement {
    return (
        <div aria-live="polite" className="flex w-full flex-col items-center gap-4! rounded-3xl border border-chat-border! bg-chat-panel px-8! py-10! text-center shadow-sm">
            <NoticeMark mark={mark} />
            {(title !== undefined) ? <h1 className="m-0! text-2xl! font-semibold! leading-tight! text-chat-text md:text-3xl!">{title}</h1> : null}
            <p className="m-0! text-lg leading-relaxed text-chat-subtext">{body}</p>
            {children}
        </div>
    );
}


// The card's mark: a spinner while the page works, else its icon
function NoticeMark({mark}: {mark: StudyNoticeMark}): ReactElement {
    if (mark === "working") return <span aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-2 border-chat-accent border-t-transparent" />;
    const {icon: Icon, color} = STUDY_NOTICE_MARKS[mark];
    return <Icon aria-hidden="true" className={color} size={40} />;
}
