/* The robot page's chat history: a short message list under the chat's totals.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/ChatHistoryPanel`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
It fills the box the page gives it: a fixed-height one above the tabs beside the
camera, or the History tab elsewhere. Its header carries what two of the page
header's pills used to: the chat's length on the left and the message count on
the right, either side of the title. The list is the admin pages'
`ChatMessages` in its compact form, and it scrolls inside the panel.

The length counts up every second and holds from the moment the chat pauses or
ends, as the monitor page's duration pill does.

*/
import type { ReactElement        } from "react";
import      { useEffect, useState } from "react";

// From this project
import type { LocalChatMessage  } from "@/hooks/live-chat";
import      { useNow            } from "@/hooks/useNow";
import type { StreamStatus      } from "@/pages/admin/components/admin_header/StatusComponents";
import      { ChatMessages      } from "@/pages/admin/components/common/ChatMessages";
import      { formatElapsedTime } from "@/utils/styling/numFormatting";

// How often the chat's length refreshes
const DURATION_TICK_MS = 1_000;


// ================================================================================
// Chat History Panel
// ================================================================================
// The chat's length, the title, and the message count, over a few messages at a time
export default function ChatHistoryPanel({messages, startTsUnix, streamStatus}: {
    messages     : LocalChatMessage[];   // The chat so far, oldest first
    startTsUnix  : number | null;        // When the chat started, in seconds since the epoch (null until the session info arrives)
    streamStatus : StreamStatus;         // The user's chat: active, paused, or ended
}): ReactElement {
    // The chat's length: counting while the chat is active, held from the moment it paused or ended
    const now                 = useNow(DURATION_TICK_MS);
    const [heldAt, setHeldAt] = useState<number | null>(null);
    useEffect((): void => {
        if (streamStatus === "active") setHeldAt(null);
        else                           setHeldAt((held: number | null): number | null => (held !== null) ? held : Date.now());
    }, [streamStatus]);
    const endMs    = (heldAt !== null) ? heldAt : now;
    const duration = (startTsUnix === null) ? "—" : formatElapsedTime(Math.max(0, Math.floor(endMs / 1_000) - startTsUnix));

    return (
        <div className="h-full rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden flex flex-col">
            {/* The chat's length, the title, and the message count */}
            <div className="shrink-0 grid grid-cols-[1fr_auto_1fr] items-baseline gap-2 border-b border-admin-border px-3 py-2">
                <span className="text-xs tabular-nums text-admin-subtext">Duration {duration}</span>
                <span className="text-sm font-semibold text-admin-text">Chat History</span>
                <span className="text-right text-xs tabular-nums text-admin-subtext">{messages.length} {(messages.length === 1) ? "message" : "messages"}</span>
            </div>

            {/* A few messages at a time (the list scrolls inside the panel) */}
            <div className="flex-1 min-h-0"><ChatMessages messages={messages} heading={null} compact /></div>
        </div>
    );
}
