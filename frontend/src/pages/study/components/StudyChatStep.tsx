/* A speech task step of a study session: the chat, then Continue or Try again.
--------------------------------------------------------------------------------
`@frontend/src/pages/study/components/StudyChatStep`

The chat page's own stage (`useChatStage`, `ChatStage`) without what a study
must not show: no setup modal, no chips naming the task version or the cues, no
debug panel, and no navigation menu. The socket names only the step
(`studyStepQuery`), and the backend supplies what the chat runs, so nothing on
the page says which condition it is. The heading is the task's plain name.

What the participant can do once the chat closes follows the backend's state
for the step. The page asks for it the moment the chat is over, and the end bar
offers nothing until an answer newer than the close has reached this step, so
it never acts on what the step was before:

- `ended`: the chat ended normally and the participant spoke. Continue.
- `ready`: a researcher restarted the step. A fresh stage takes this one's
  place by itself.
- anything else: the chat stopped before it was finished (the connection
  dropped, it went quiet, or nothing was said). Try again, for a fresh stage.

A page reloaded after the chat ended has nothing left of it to show, so it
shows a short message with Continue alone. One reloaded after a try that didn't
finish says so over the stage, and Start begins the next try.

The study page gives every try a stage of its own (`onRetry` makes it mount
this step again), since a chat that is over can't be started a second time.

Bootstrap's own rules for headings and paragraphs outrank Tailwind's classes,
so their sizes and margins carry the `!` modifier.

*/
import type { ReactElement        } from "react";
import      { useEffect, useState } from "react";

// From this project
import type { StudyChatShown, StudyOpenState, StudyProgress } from "@/api";
import        SaveChatModal                                   from "@/components/modals/SaveChatModal";
import      { useCompleteStudyStep                          } from "@/hooks/queries/useStudyParticipant";
import type { ChatStartSetup                                } from "@/pages/chat/chatModes";
import      { chatModeOf, studyStepQuery                    } from "@/pages/chat/chatModes";
import        ChatStage                                       from "@/pages/chat/components/ChatStage";
import      { useChatStage                                  } from "@/pages/chat/useChatStage";
import type { StudyText                                     } from "../studyText";
import      { chatName                                      } from "../studyText";
import      { StudyButton                                   } from "./StudyButton";
import type { StudyChatOutcome                              } from "./StudyChatEndBar";
import      { StudyChatEndBar                               } from "./StudyChatEndBar";
import      { StudyFrame                                    } from "./StudyFrame";
import      { StudyNotice                                   } from "./StudyNotice";
import      { StudyProgressMark                             } from "./StudyProgressMark";


// ================================================================================
// Study Chat Step
// ================================================================================
// The task's stage under its plain name, with the study's own end bar and question before ending
export function StudyChatStep({stepId, chat, state, viewAt, model, text, progress, offline, onRefresh, onRetry}: {
    // The step
    stepId : number;           // The step: the socket names it, and Continue completes it
    chat   : StudyChatShown;   // How its chat is shown
    state  : StudyOpenState;   // Where the step stands, as the backend last said
    viewAt : number;           // When the backend last said so (it changes with every answer)
    model  : string;           // The avatar showing: the step's, or the account's own

    // The page around it
    text     : StudyText;              // The study page's own words
    progress : StudyProgress | null;   // How far along the session is (null: no mark)
    offline  : boolean;                // The backend can't be reached right now

    // What it asks of the page
    onRefresh : () => Promise<unknown>;   // Ask the backend where the step stands now
    onRetry   : () => void;               // Give the task a fresh stage
}): ReactElement {
    const mode     = chatModeOf(chat.chat_type);
    const complete = useCompleteStudyStep();
    const stage    = useChatStage({model, subtitles: chat.subtitles, query: (setup: ChatStartSetup | null): string => studyStepQuery(stepId, setup)});

    // --------------------------------------------------------------------------------
    // Once the Chat Is Over
    // --------------------------------------------------------------------------------
    // The backend's last answer as the chat closed, kept once the ask after the close comes back.
    // The state is settled once a newer answer is here (one can land a moment after its ask ends)
    const [askedFrom, setAskedFrom] = useState<number | null>(null);
    useEffect(() => {
        if (!stage.chatOver) return;
        let current    = true;
        const before   = viewAt;
        const answered = (): void => { if (current) setAskedFrom(before); };
        onRefresh().then(answered, answered);
        return () => { current = false; };
    }, [stage.chatOver]);
    const settled = (askedFrom !== null) && (viewAt !== askedFrom);

    // A step put back as it began while its chat was over gets a fresh stage
    const restarted = stage.chatOver && settled && (state === "ready");
    useEffect(() => { if (restarted) onRetry(); }, [restarted]);

    // What the end bar offers: nothing until the backend has said where the step stands
    const outcome: StudyChatOutcome = (!settled || restarted) ? "finishing" : (state === "ended") ? "ended" : "stopped";
    const onContinue = (): void => complete.mutate(stepId);

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    // The page was reloaded after the chat ended: nothing of the chat is left to show, only the way on
    if (!stage.started && (state === "ended")) {
        return (
            <StudyFrame layout="message" offline={offline} progress={progress} text={text}>
                <StudyNotice body={text.chatDone.body} mark="done" title={text.chatDone.title}>
                    {complete.isError ? <span className="text-base font-medium text-status-error" role="alert">{text.moveFailed}</span> : null}
                    <StudyButton disabled={complete.isPending} onClick={onContinue}>{complete.isPending ? text.working : text.goOn}</StudyButton>
                </StudyNotice>
            </StudyFrame>
        );
    }

    // Over the avatar: progress, the task's plain name, and a note when the last try didn't finish
    const header = (
        <header className="flex flex-col gap-3!">
            <div className="flex min-h-11 items-center justify-center">{(progress !== null) ? <StudyProgressMark progress={progress} text={text} /> : null}</div>
            {offline ? <div className="self-start rounded-full bg-status-paused/15 px-4! py-1.5 text-base font-medium text-chat-text" role="status">{text.unreachable}</div> : null}
            <h1 className="m-0! text-2xl! font-semibold! leading-tight! text-chat-text md:text-4xl!">{chatName(text, chat.chat_type)}</h1>
            {(!stage.started && (state === "interrupted")) ? <p className="m-0! text-lg text-chat-subtext">{text.chatInterrupted}</p> : null}
        </header>
    );

    // In place of the controls once the chat is over: Continue, or Try again
    const endBar = <StudyChatEndBar failed={complete.isError} onContinue={onContinue} onRetry={onRetry} outcome={outcome} pending={complete.isPending} text={text} />;

    return (
        <>
            <ChatStage endBar={endBar} header={header} mode={mode} model={model} stage={stage} subtitles={chat.subtitles} />

            {/* Asks before ending the chat, in the study's own words */}
            <SaveChatModal onClose={stage.cancelEnd} saveChat={stage.confirmEnd} show={stage.askingToEnd} text={text.endChat} />
        </>
    );
}
