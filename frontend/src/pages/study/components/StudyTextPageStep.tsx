/* A text page step of a study session: the page, and Continue.
--------------------------------------------------------------------------------
`@frontend/src/pages/study/components/StudyTextPageStep`

Instructions, or a break: the page of text as its file has it, in the session's
language (`TextPageBlocks`), with one button under it. Continue completes the
step, and the backend's answer is what the page shows next. If that doesn't go
through, a line beside the button says so and the participant presses it again.

*/
import type { ReactElement } from "react";

// From this project
import type { StudyProgress, StudyTextPage } from "@/api";
import        TextPageBlocks                 from "@/components/study/TextPageBlocks";
import      { useCompleteStudyStep         } from "@/hooks/queries/useStudyParticipant";
import type { StudyText                    } from "../studyText";
import      { StudyButton                  } from "./StudyButton";
import      { StudyFrame                   } from "./StudyFrame";


// ================================================================================
// Study Text Page Step
// ================================================================================
// The page of text on a card, then Continue
export function StudyTextPageStep({stepId, page, untranslated, text, progress, offline}: {
    stepId       : number;                                   // The step, for completing it
    page         : Pick<StudyTextPage, "title" | "blocks">;  // The text page, in the session's language
    untranslated : boolean;                                  // It has no copy in that language yet, so this is the English one
    text         : StudyText;                                // The study page's own words
    progress     : StudyProgress | null;                     // How far along the session is (null: no mark)
    offline      : boolean;                                  // The backend can't be reached right now
}): ReactElement {
    const complete = useCompleteStudyStep();

    return (
        <StudyFrame layout="text" note={untranslated ? text.untranslated : undefined} offline={offline} progress={progress} text={text}>
            <article className="rounded-3xl border border-chat-border! bg-chat-panel px-6! py-8! shadow-sm md:px-10!">
                <TextPageBlocks page={page} />
            </article>

            {/* What went wrong with the last press, and the way forward */}
            <div className="mt-6! flex flex-wrap items-center justify-end gap-4!">
                {complete.isError ? <span className="text-base font-medium text-status-error" role="alert">{text.moveFailed}</span> : null}
                <StudyButton disabled={complete.isPending} onClick={() => complete.mutate(stepId)}>{complete.isPending ? text.working : text.goOn}</StudyButton>
            </div>
        </StudyFrame>
    );
}
