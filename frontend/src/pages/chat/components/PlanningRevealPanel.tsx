/* The avatar's card, shown across the chat page once a planning chat ends.
--------------------------------------------------------------------------------
`@frontend/src/pages/chat/components/PlanningRevealPanel`

From the backend's `task_reveal`: the avatar's brief and its private
constraints, quoted as the avatar was told them (worded to it, as the
participant's card is worded to them). Each constraint says whether the avatar
brought it up during the chat. The page puts it under the avatar and the
participant's card, above the end bar, so it runs the page's full width: the
brief across the top, and the constraints side by side (stacked on phones).

*/
import type { ReactElement                } from "react";
import      { BsChatQuoteFill, BsEyeSlash } from "react-icons/bs";

// From this project
import type { PlanningReveal, PlanningRevealConstraint } from "@/hooks/live-chat/taskRevealFrame";
import      { useChatText                              } from "../chatText";


// ================================================================================
// Planning Reveal Panel
// ================================================================================
// What the avatar was told, and which of its constraints it mentioned
export default function PlanningRevealPanel({reveal}: {
    reveal : PlanningReveal;  // The avatar's side, from the backend's reveal
}): ReactElement {
    const text  = useChatText();
    const words = text.planningReveal;

    return (
        <section className="rounded-2xl border border-chat-border! bg-chat-panel p-6 shadow-sm">
            {/* Heading, and the avatar's brief */}
            <div className="text-xs font-semibold uppercase tracking-widest text-chat-subtext">{words.kicker}</div>
            <h2 className="mt-1 text-2xl font-semibold text-chat-text">{words.title}</h2>
            <p className="mt-3! mb-0 max-w-4xl text-lg leading-snug text-chat-text">{words.told(reveal.brief)}</p>

            {/* Its own constraints, side by side, each with whether it brought it up */}
            <div className="mt-5! text-sm font-semibold text-chat-subtext">{words.only}</div>
            <div className="mt-2 grid gap-3 md:grid-cols-3">
                {reveal.constraints.map((constraint: PlanningRevealConstraint) => (
                    <div key={constraint.text} className="flex flex-col justify-between gap-2 rounded-xl border border-chat-border! bg-chat-stage px-4! py-3!">
                        <div className="text-lg leading-snug text-chat-text">{text.quoted(constraint.text)}</div>
                        {constraint.mentioned ? (
                            <div className="flex items-center gap-1.5 text-sm font-semibold text-chat-accent">
                                <BsChatQuoteFill aria-hidden="true" /> {words.mentioned}
                            </div>
                        ) : (
                            <div className="flex items-center gap-1.5 text-sm text-chat-subtext">
                                <BsEyeSlash aria-hidden="true" /> {words.notMentioned}
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </section>
    );
}
