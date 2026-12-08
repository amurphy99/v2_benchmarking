/* The robot page's status pills: the user's stream, the last event, the socket.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/RobotHeaderPills`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
The page header's pills, without three that the monitor page shows there. The
message count and the chat's length sit in the Chat History panel's header, and
the latency bar under the page header stands in for the latency pill.

*/
import type { ReactElement } from "react";

// From this project
import      { useNow                           } from "@/hooks/useNow";
import type { StreamStatus                     } from "@/pages/admin/components/admin_header/StatusComponents";
import      { ConnectionPill, StreamStatusPill } from "@/pages/admin/components/admin_header/StatusComponents";
import      { Pill                             } from "@/pages/admin/components/ui/Pill";
import      { formatAgo                        } from "@/utils/styling/numFormatting";

// How often the time since the last event refreshes
const LAST_EVENT_TICK_MS = 1_000;


// ================================================================================
// Robot Header Pills
// ================================================================================
// The user's stream status, the time since the chat's last event, and the listener socket's state
export default function RobotHeaderPills({streamStatus, lastEventAt, connected}: {
    streamStatus : StreamStatus;   // The user's chat: active, paused, or ended
    lastEventAt  : Date | null;    // When the listener socket last heard from the chat (null before the first event)
    connected    : boolean;        // The listener socket is open
}): ReactElement {
    // Redraw every second, so the time since the last event keeps counting
    useNow(LAST_EVENT_TICK_MS);

    return (
        <div className="flex items-center gap-2 flex-wrap justify-end">
            <StreamStatusPill status={streamStatus} label="User" />
            <Pill label={(streamStatus === "ended") ? "Chat ended" : "Last event"} value={formatAgo(lastEventAt)} />
            <ConnectionPill wsState={connected ? "connected" : "disconnected"} label="Monitor" />
        </div>
    );
}
