/* The history page's Voice detection card: the voice detector beside Google.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/VoiceComparisonCard`

The voice detector only watches a chat, and each reply saves what it heard of
the turn the reply answers (`ChatMessage.timing.voice`). This card shows, over
the chat's replies, what the avatar's cues would have done if they followed it
instead of Google (`voiceComparison`), drawn as on the chat page's debug mode
(`VoiceComparisonTable`). It shows only for a chat the detector heard: not one
from before it ran, and not a study session's, where it is off.

*/
import type { ReactElement } from "react";
import      { useMemo      } from "react";

// From this project
import type { ChatMessage, ChatSession, ReplyTiming } from "@/api";
import      { VoiceComparisonTable                  } from "@/pages/common/debug/VoiceComparisonTable";
import type { VoiceComparison                       } from "@/pages/common/debug/voiceComparison";
import      { voiceComparison                       } from "@/pages/common/debug/voiceComparison";


// ================================================================================
// Voice Comparison Card
// ================================================================================
// What the avatar's cues would have done if they followed the voice detector (nothing for a chat it didn't hear)
export function VoiceComparisonCard({session}: {
    session : ChatSession;  // The completed chat, with its messages
}): ReactElement | null {
    // Every reply's saved timing (a message without one adds nothing)
    const comparison = useMemo((): VoiceComparison | null => voiceComparison(session.messages.flatMap((message: ChatMessage): ReplyTiming[] => {
        const timing = message.timing ?? null;
        return (timing === null) ? [] : [timing];
    })), [session.messages]);
    if (comparison === null) return null;

    return (
        <section className="rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden">
            {/* Title, and what the card compares */}
            <div className="px-5 py-3 border-b border-admin-border">
                <div className="text-base font-semibold text-admin-text">Voice detection <span className="font-normal text-admin-subtext">(watching only)</span></div>
                <div className="text-xs text-admin-subtext mt-0.5">What the avatar's cues would have done if they followed the voice detector instead of Google. Hover a row for what it counts.</div>
            </div>

            {/* The comparison */}
            <div className="px-5 py-4">
                <VoiceComparisonTable comparison={comparison} />
            </div>
        </section>
    );
}
