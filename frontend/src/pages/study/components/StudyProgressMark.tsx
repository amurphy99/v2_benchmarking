/* How far along a study session is: "Part 3 of 10" beside a thin bar.
--------------------------------------------------------------------------------
`@frontend/src/pages/study/components/StudyProgressMark`

At the top of every step of a session whose protocol shows progress. The words
are the page's own (`studyText`), and the bar fills to the part the participant
is on, so the mark reads at a glance without the numbers.

*/
import type { ReactElement } from "react";

// From this project
import type { StudyProgress } from "@/api";
import type { StudyText     } from "../studyText";


// ================================================================================
// Study Progress Mark
// ================================================================================
// The part the participant is on, in words and as a bar
export function StudyProgressMark({progress, text}: {progress: StudyProgress; text: StudyText}): ReactElement {
    return (
        <div className="flex items-center gap-3 text-base font-medium text-chat-subtext">
            <span>{text.progress(progress.part, progress.of)}</span>
            <span aria-hidden="true" className="block h-2 w-32 overflow-hidden rounded-full bg-chat-border">
                <span className="block h-full rounded-full bg-chat-accent" style={{width: `${100 * progress.part / progress.of}%`}} />
            </span>
        </div>
    );
}
