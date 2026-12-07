/* Latency tiles under the robot page's header: each stage's last and average.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/LatencyBar`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Four numbers, each with its latest value over its average, in the look of the
chat page's debug timing pills:

- Robot ↔ Server: the backend's heartbeat to Buddy and back, once a second. It
  includes the time Buddy takes to get to the command.
- Server ↔ Page: this page's ping to the backend and back.
- Command total: the newest command any page sent, from that page's click to
  Buddy's answer reaching it (Buddy's part plus that page's round trip).
- Video delay: how old the camera image is when it arrives here, worked out
  from the three clocks (`linkTiming`), so it is an estimate.

The first and third come from the backend (`link`), so every open page shows
the same values and averages. The other two are this page's own.

*/
import type { ReactElement } from "react";
import type { IconType     } from "react-icons";
import      { BsCameraVideo, BsJoystick, BsRobot, BsWifi } from "react-icons/bs";

// From this project
import      { formatMs    } from "@/pages/common/debug/useChatTimings";
import      { averageOf   } from "../linkTiming";
import type { LinkState   } from "../mediaFrames";
import type { PageLatency } from "../useMediaViewer";

// One tile: what it measures, its two numbers, and its look
type LatencyTile = {
    label   : string;
    help    : string;          // Shown on hover
    icon    : IconType;
    colors  : string;          // Border, fill, and label color
    last    : number | null;
    average : number | null;
    note    : string;          // One line under the numbers: where the number comes from, or the command's two parts
};


// ================================================================================
// Latency Bar
// ================================================================================
// One row of tiles across the page, with room on the right for more
export default function LatencyBar({link, latency}: {
    link    : LinkState | null;   // The backend's timing of its link to Buddy (null until Buddy's first ack)
    latency : PageLatency;        // This page's own round trip, and each image's age
}): ReactElement {
    // The newest command's name and parts, once one has been sent
    const command = (link !== null) ? link.last_command : null;
    const parts   = (command === null) ? "no command sent yet" : `${command.name}: robot ${formatMs(command.robot_ms)} + page ${formatMs(command.page_rtt_ms)}`;

    const tiles: LatencyTile[] = [
        {
            label   : "Robot ↔ Server",
            help    : "The backend's heartbeat to Buddy and back, once a second. It includes the time Buddy takes to get to the command.",
            icon    : BsRobot,
            colors  : "border-violet-200 bg-violet-50 text-violet-700",
            last    : (link !== null) ? link.robot_rtt_ms     : null,
            average : (link !== null) ? link.robot_rtt_avg_ms : null,
            note    : "heartbeat, once a second",
        },
        {
            label   : "Server ↔ Page",
            help    : "This page's ping to the backend and back.",
            icon    : BsWifi,
            colors  : "border-sky-200 bg-sky-50 text-sky-700",
            last    : latency.page.last,
            average : averageOf(latency.page),
            note    : "this page's ping",
        },
        {
            label   : "Command total",
            help    : "The newest command any page sent: from that page's click to Buddy's answer reaching it.",
            icon    : BsJoystick,
            colors  : "border-amber-200 bg-amber-50 text-amber-700",
            last    : (command !== null) ? command.total_ms          : null,
            average : (link    !== null) ? link.command_total_avg_ms : null,
            note    : parts,
        },
        {
            label   : "Video delay ≈",
            help    : "How old the camera image is when it arrives on this page. An estimate: it depends on comparing three clocks.",
            icon    : BsCameraVideo,
            colors  : "border-emerald-200 bg-emerald-50 text-emerald-700",
            last    : latency.video.last,
            average : averageOf(latency.video),
            note    : "capture to this page",
        },
    ];

    return (
        <div className="shrink-0 flex items-stretch gap-2 overflow-x-auto border-b border-admin-border bg-admin-panel px-4 md:px-6 py-2">
            {tiles.map(({label, help, icon: Icon, colors, last, average, note}: LatencyTile): ReactElement => (
                <div key={label} title={help} className={`shrink-0 min-w-[176px] rounded-xl border px-3 py-1.5 ${colors}`}>
                    {/* What it measures */}
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase leading-4 tracking-wider">
                        <Icon aria-hidden="true" className="shrink-0" />
                        {label}
                    </div>

                    {/* The latest value, then the average */}
                    <div className="flex items-baseline gap-2">
                        <span className="min-w-[6.5ch] text-base font-semibold leading-5 tabular-nums text-admin-text">{formatMs(last)}</span>
                        <span className="text-xs tabular-nums">avg {formatMs(average)}</span>
                    </div>
                    <div className="whitespace-nowrap text-[10px] leading-4 opacity-80">{note}</div>
                </div>
            ))}
        </div>
    );
}
