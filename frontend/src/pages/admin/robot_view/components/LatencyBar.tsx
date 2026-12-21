/* Latency tiles with each stage's two averages, in a bar or beside the camera.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/LatencyBar`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Five numbers, in the look of the chat page's debug timing pills. Each shows its
recent average large (it leans on the newest readings, so it follows a change
within a few of them) and its average over the whole session beside it. The
first is what a pilot feels, the next three are the parts it is made of, and
the last is one command's round trip, close to the two links before it added up:

- Input latency: from a click on this page to the first image Buddy grabbed
  after answering that command arriving here. This is the wait before a pilot
  can see a command begin to take effect, timed on this page's clock alone. It
  has a reading only for this page's own commands, and only from a robot build
  that stamps its images with `commands_handled`.
- Video delay: how old the camera image is when it arrives here, one way,
  worked out from the three clocks (`linkTiming`), so it is an estimate.
- Robot ↔ Server: the backend's heartbeat to Buddy and back, once a second. It
  includes the time Buddy takes to get to the command.
- Server ↔ Page: this page's ping to the backend and back.
- Command total: from a page's click to Buddy's answer (a short text, not a
  picture) reaching that page. It is the command's round trip, the nearest
  thing here to a game's ping: Buddy's part plus that page's round trip.

Where the window is too narrow for all five, tiles drop out in reverse order of
how much they matter while driving: Command total first, then Server ↔ Page,
Robot ↔ Server, and Video delay. Input latency always stays.

Command total and Robot ↔ Server come from the backend (`link`), so every open
page shows the same values. The other three are this page's own. Hovering a
tile says what it measures, and the command tile's hover adds the newest
command's two parts.

In the medium and max display modes the bar is gone, and the two links' tiles,
Robot ↔ Server and Server ↔ Page, sit dark and stacked in the camera's right
column instead, under the head map. That column's Stream readings already show
the video delay and the input latency, and the command total is left out.

*/
import type { ReactElement } from "react";
import type { IconType     } from "react-icons";
import      { BsArrowLeftRight, BsCameraVideo, BsJoystick, BsRobot, BsWifi } from "react-icons/bs";

// From this project
import      { averageOf, formatMs } from "@/pages/common/debug/useChatTimings";
import type { LinkState           } from "../mediaFrames";
import type { PageLatency         } from "../useMediaViewer";

// One tile: what it measures, its two averages, and its look
type LatencyTile = {
    label   : string;
    help    : string;          // Shown on hover
    icon    : IconType;
    show    : string;          // Window width it appears from ("" for always): a narrower window keeps only the tiles that matter most
    camera  : boolean;         // Also beside the camera, in the medium and max display modes
    colors  : string;          // Border, fill, and label color in the bar
    recent  : number | null;   // The average that leans on the newest readings
    session : number | null;   // The average of every reading since the stream started
};


// ================================================================================
// Latency Bar
// ================================================================================
// One row of tiles at the right of the page, or the two links' tiles stacked beside the camera
export default function LatencyBar({link, latency, look}: {
    link    : LinkState | null;    // The backend's timing of its link to Buddy (null until Buddy's first ack)
    latency : PageLatency;         // This page's own round trip, each image's age, and each command's input latency
    look    : "bar" | "camera";    // A light row under the page's header, or dark tiles in the camera's right column
}): ReactElement {
    // The newest command's name and two parts, for its tile's hover text
    const command = (link !== null) ? link.last_command : null;
    const parts   = (command === null) ? "No command sent yet." : `Newest: ${command.name}, robot ${formatMs(command.robot_ms)} + page ${formatMs(command.page_rtt_ms)}.`;

    // --------------------------------------------------------------------------------
    // Tiles
    // --------------------------------------------------------------------------------
    // What a pilot feels first, then its parts, then one command's round trip
    const tiles: LatencyTile[] = [
        {
            label   : "Input latency",
            show    : "",
            camera  : false,
            help    : "From a click on this page to the first picture Buddy took after answering that command, arriving here: the wait before you can see a command take effect. Only this page's own commands are timed.",
            icon    : BsJoystick,
            colors  : "border-rose-200 bg-rose-50 text-rose-700",
            recent  : latency.input.recent,
            session : averageOf(latency.input),
        },
        {
            label   : "Video delay ≈",
            show    : "hidden min-[470px]:block",
            camera  : false,
            help    : "One way: how old the camera image is when it arrives on this page. An estimate: it depends on comparing three clocks.",
            icon    : BsCameraVideo,
            colors  : "border-emerald-200 bg-emerald-50 text-emerald-700",
            recent  : latency.video.recent,
            session : averageOf(latency.video),
        },
        {
            label   : "Robot ↔ Server",
            show    : "hidden min-[680px]:block",
            camera  : true,
            help    : "Round trip: the backend's heartbeat to Buddy and back, once a second. It includes the time Buddy takes to get to the command.",
            icon    : BsRobot,
            colors  : "border-violet-200 bg-violet-50 text-violet-700",
            recent  : (link !== null) ? link.robot_rtt_recent_ms : null,
            session : (link !== null) ? link.robot_rtt_avg_ms    : null,
        },
        {
            label   : "Server ↔ Page",
            show    : "hidden min-[890px]:block",
            camera  : true,
            help    : "Round trip: this page's ping to the backend and back.",
            icon    : BsWifi,
            colors  : "border-sky-200 bg-sky-50 text-sky-700",
            recent  : latency.page.recent,
            session : averageOf(latency.page),
        },
        {
            label   : "Command total",
            show    : "hidden min-[1100px]:block",
            camera  : false,
            help    : `Round trip: from a page's click to Buddy's answer reaching that page. It stops at the answer, a short text, where Input latency waits for the picture. ${parts}`,
            icon    : BsArrowLeftRight,
            colors  : "border-amber-200 bg-amber-50 text-amber-700",
            recent  : (link !== null) ? link.command_total_recent_ms : null,
            session : (link !== null) ? link.command_total_avg_ms    : null,
        },
    ];

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    // Beside the camera: the two links, dark and stacked, in the look of the column's readings
    if (look === "camera") return (
        <div className="mt-2 flex flex-col gap-2">
            {tiles.filter((tile: LatencyTile): boolean => tile.camera).map(({label, help, icon: Icon, recent, session}: LatencyTile): ReactElement => (
                <div key={label} title={help} className="rounded-lg bg-white/5 px-2 py-1.5 ring-1 ring-white/10">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase leading-4 tracking-wider text-white/50">
                        <Icon aria-hidden="true" className="shrink-0" />
                        {label}
                    </div>
                    <div className="flex items-baseline justify-between gap-1">
                        <span className="whitespace-nowrap text-[15px] font-semibold leading-5 tabular-nums text-white">{formatMs(recent)}</span>
                        <span className="whitespace-nowrap text-[10px] tabular-nums text-white/40">session {formatMs(session)}</span>
                    </div>
                </div>
            ))}
        </div>
    );

    // Under the page's header: every tile that fits, in a row
    return (
        <div className="shrink-0 flex items-stretch gap-2 overflow-x-auto border-b border-admin-border bg-admin-panel px-4 md:px-6 py-2">
            {tiles.map(({label, help, show, icon: Icon, colors, recent, session}: LatencyTile): ReactElement => (
                <div key={label} title={help} className={`shrink-0 min-w-[176px] rounded-xl border px-3 py-1.5 first:ml-auto ${show} ${colors}`}>
                    {/* What it measures */}
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase leading-4 tracking-wider">
                        <Icon aria-hidden="true" className="shrink-0" />
                        {label}
                    </div>

                    {/* The recent average, then the whole session's */}
                    <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-[6.5ch] text-base font-semibold leading-5 tabular-nums text-admin-text">{formatMs(recent)}</span>
                        <span className="whitespace-nowrap text-xs tabular-nums">session {formatMs(session)}</span>
                    </div>
                </div>
            ))}
        </div>
    );
}
