/* What sits beside the avatar on the chat page: the task, and its end view.
--------------------------------------------------------------------------------
`@frontend/src/pages/chat/components/TaskPanel`

During a task chat, the participant's planning card or Map Task map, from the
backend's `task_card` frames (a placeholder until the first one comes). Once
the chat ends, the backend's `task_reveal` fills in what the participant
couldn't see: the Map Task panel shows both maps as one, and a speech
elicitation chat, which has no panel while it runs, lists the threads it
followed. A planning chat's reveal (the avatar's card) goes across the page,
under this panel (`PlanningRevealPanel`, placed by the page), so the planning
card stays as it was. A chat that ended without a reveal keeps its task as it
was. The page renders this only when something goes beside the avatar.

*/
import type { ReactElement } from "react";
import type { IconType     } from "react-icons";

// From this project
import      { isPlanningKind } from "@/api";
import type { TaskCard       } from "@/hooks/live-chat/taskCardFrame";
import type { TaskReveal     } from "@/hooks/live-chat/taskRevealFrame";
import type { ChatMode       } from "../chatModes";
import      { useChatText    } from "../chatText";

// Components
import        ElicitationThreadsPanel from "./ElicitationThreadsPanel";
import        MapTaskMapPanel         from "./MapTaskMapPanel";
import        PlanningCardPanel       from "./PlanningCardPanel";


// ================================================================================
// Task Panel
// ================================================================================
// The panel for the chat's task (or a speech elicitation chat's threads, once it ends)
export default function TaskPanel({mode, card, reveal}: {
    mode   : ChatMode;            // The chat type running: what goes beside the avatar, and its icon
    card   : TaskCard | null;     // The participant's latest task card (null until the first)
    reveal : TaskReveal | null;   // What the backend revealed as the chat ended (null until then; a planning reveal isn't shown here)
}): ReactElement {
    const text = useChatText();

    // A speech elicitation chat's threads
    if (reveal?.kind === "speech_elicitation") return <ElicitationThreadsPanel reveal={reveal} />;

    // A planning chat type's card (the page puts the avatar's, once revealed, across the page)
    if (mode.panel === "card") return isPlanningKind(card) ? <PlanningCardPanel card={card} /> : <TaskWaiting icon={mode.icon} words={text.cardComing} />;

    // The Map Task map, with the avatar's drawn in once revealed
    if (card?.kind !== "map_task") return <TaskWaiting icon={mode.icon} words={text.mapComing} />;
    return <MapTaskMapPanel map={card} reveal={(reveal?.kind === "map_task") ? reveal : null} />;
}


// Where the participant's task materials go until the backend sends them (they come once the chat starts)
function TaskWaiting({words, icon: Icon}: {words: string; icon: IconType}): ReactElement {
    return (
        <div className="flex h-full min-h-64 flex-col items-center justify-center gap-4! rounded-3xl border-2 border-dashed border-chat-border bg-chat-panel/50 p-8 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-chat-accentSoft text-3xl text-chat-accent">
                <Icon aria-hidden="true" />
            </span>
            <div className="max-w-xs text-lg text-balance text-chat-subtext">{words}</div>
        </div>
    );
}
