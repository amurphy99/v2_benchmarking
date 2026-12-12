/* A chat as the participant sees it: the avatar, its reply, the task, controls.
--------------------------------------------------------------------------------
`@frontend/src/pages/chat/components/ChatStage`

Draws one chat held by `useChatStage`, for the chat page and for a study
session's chat step. The avatar is the center, with its latest reply in large
type under it when subtitles are on. The avatar's card is dark, so its lights
stand out: a dark wall over a floor lit enough for its shadow to show, and the
caption under it in light type on the floor's color. For the tasks, the panel beside it holds
what the participant works from (`TaskPanel`). A planning chat's reveal, the
avatar's own card, goes across the page under both, so the avatar's box keeps
its size (`PlanningRevealPanel`). Under them are the chat's controls, until the
chat is over.

The page around the stage fills three places: what goes above the avatar
(`header`), what takes the controls' place once the chat is over (`endBar`), and
anything under the controls (its children, such as the chat page's debug panel).

How wide the stage is, and how its two columns split, follows what sits beside
the avatar. A speech elicitation chat has nothing there while it runs, and gets
a card's column for its threads once it ends.

*/
import type { ReactElement, ReactNode } from "react";

// From this project
import      { isPlanningKind      } from "@/api";
import      { Avatar              } from "@/pages/common/avatar/Avatar";
import      { getAvatarEntry      } from "@/pages/common/avatar/avatarRegistry";
import type { ChatMode, ChatPanel } from "../chatModes";
import      { useChatText         } from "../chatText";
import type { ChatStageState      } from "../useChatStage";

// Components
import ChatControls        from "./ChatControls";
import PlanningRevealPanel from "./PlanningRevealPanel";
import ReplyCaption        from "./ReplyCaption";
import TaskPanel           from "./TaskPanel";

// How wide the stage is, and how its two columns split, by what sits beside the avatar
// (a map needs the most room; nothing there leaves it a card's width, so the controls have room)
const CHAT_PANEL_LAYOUT: Record<ChatPanel, {page: string; columns: string}> = {
    none : {page: "max-w-6xl", columns: ""                                            },
    card : {page: "max-w-6xl", columns: "lg:grid-cols-[minmax(0,1fr)_24rem]"          },
    map  : {page: "max-w-7xl", columns: "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]"},
};

// The avatar's card: the floor's color, with the chat's text, border, and accent colors swapped for ones that read
// on it (the caption inside uses those colors by name)
const CHAT_STAGE_CARD = "bg-[#2b3144] [--color-chat-text:#f3f1ec] [--color-chat-subtext:#aeb3c2] [--color-chat-border:#3a4157] [--color-chat-accent:#6cc5ba]";

// Behind the avatar: a dark wall, and a pool of light on the floor under it for its shadow to show on
const CHAT_STAGE_BACKDROP_CSS = [
    "radial-gradient(ellipse 34% 9% at 50% 93%, rgb(255 255 255 / 0.3), transparent 72%)",
    "linear-gradient(#11141c 0%, #171b26 66%, #2b3144 100%)",
].join(", ");


// ================================================================================
// Chat Stage
// ================================================================================
// The page's header, the avatar and the task, then the controls or the page's end bar
export default function ChatStage({stage, model, mode, subtitles, header, endBar, children}: {
    // The chat
    stage     : ChatStageState;   // The chat, from `useChatStage`
    model     : string;           // The avatar showing
    mode      : ChatMode;         // The chat type running: what goes beside the avatar, and its icon
    subtitles : boolean;          // Show the caption under the avatar

    // What the page adds
    header    : ReactNode;               // Above the avatar
    endBar    : ReactNode;               // In place of the controls, once the chat is over
    children? : ReactNode | undefined;   // Under the controls
}): ReactElement {
    const {reveal, awaitingReply, systemSpeaking} = stage;
    const text = useChatText();

    // What goes beside the avatar (an elicitation chat's threads get a card's column once it ends),
    // the stage's layout for it, and the avatar's framing (a held card or map needs its body)
    const panel  = (reveal?.kind === "speech_elicitation") ? "card" : mode.panel;
    const layout = CHAT_PANEL_LAYOUT[panel];
    const zoom   = (window.isMobile && (panel === "none")) ? "head" : "body";

    // The avatar the first start reports (the registry's stand-in, for an unknown model)
    const avatarId = getAvatarEntry(model).id;

    return (
        <div className="min-h-dvh bg-chat-surface px-4! py-4! md:px-8">
            <div className={`mx-auto flex flex-col gap-6 ${layout.page}`}>
                {header}

                {/* -------------------------------------------------------------------------------- */}
                {/* Avatar and Task */}
                {/* -------------------------------------------------------------------------------- */}
                <main className={`grid gap-6 ${layout.columns}`}>
                    <section className={`flex flex-col overflow-hidden rounded-3xl border border-chat-border! shadow-sm ${CHAT_STAGE_CARD}`}>
                        <div className="h-[46vh] md:h-[56vh]" style={{background: CHAT_STAGE_BACKDROP_CSS}}>
                            <Avatar model={model} zoom={zoom} ref={stage.avatarRef} />
                        </div>
                        {subtitles ? <ReplyCaption heard={stage.heard} reply={stage.reply} awaitingReply={awaitingReply && !systemSpeaking} idleText={text.idle} /> : null}
                    </section>
                    {(panel !== "none") ? <aside className="min-w-0"><TaskPanel mode={mode} card={stage.taskCard} reveal={reveal} /></aside> : null}
                </main>

                {/* -------------------------------------------------------------------------------- */}
                {/* The Avatar's Card, Once a Planning Chat Ends */}
                {/* -------------------------------------------------------------------------------- */}
                {isPlanningKind(reveal) ? <PlanningRevealPanel reveal={reveal} /> : null}

                {/* -------------------------------------------------------------------------------- */}
                {/* Controls, or the Page's End Bar */}
                {/* -------------------------------------------------------------------------------- */}
                {stage.chatOver ? endBar : (
                    <ChatControls
                        adminRecording = {stage.adminRecording}
                        chatEnding     = {stage.chatEnding}
                        onEnd          = {stage.askToEnd}
                        onPause        = {stage.pauseChat}
                        onStart        = {() => stage.startChat(avatarId)}
                        recording      = {stage.recording}
                        started        = {stage.started}
                    />
                )}

                {children}
            </div>
        </div>
    );
}
