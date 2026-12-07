/* Robot camera image between its driving readings and its stream numbers.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/VideoFeed`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Shows the newest image the robot sent, as large as the panel's height allows
(Buddy sends 640×480). The black space beside it holds two columns of white
text (`videoReadouts`): what to watch while moving the head or wheels on the
left, and how the stream is doing on the right. Before the first image, and
after Video turns off, a message says what the camera is waiting for, and why
when Buddy reports that it is dropping its frames, so a problem during testing
is visible without reading the backend logs.

*/
import type { CSSProperties, ReactElement } from "react";

// From this project
import      { useNow                                       } from "@/hooks/useNow";
import type { PillVariant                                  } from "@/pages/admin/components/ui/Pill";
import      { Pill                                         } from "@/pages/admin/components/ui/Pill";
import type { MediaSession, MediaSessionStatus, RobotState } from "../mediaFrames";
import      { formatValue                                  } from "../mediaFrames";
import type { ShownImage                                   } from "../useMediaViewer";
import type { ReadoutRow                                   } from "../videoReadouts";

// How often the frame-age label refreshes
const FRAME_AGE_TICK_MS = 1_000;

// Frame age past which the image is dimmed as stale
const FRAME_STALE_MS = 5_000;

// What the camera area says when it has no current image
const EMPTY_MESSAGE: Record<MediaSessionStatus, string> = {
    none      : "Camera not connected. Turn on Video on the robot.",
    connected : "Robot connected. Waiting for its camera to start.",
    ready     : "Camera started. Waiting for the first image.",
    ended     : "Camera off. Video was turned off on the robot, or the chat ended.",
};

// Pill color for each camera status
const STATUS_VARIANT: Record<MediaSessionStatus, PillVariant> = {none: "offline", connected: "accent", ready: "live", ended: "offline"};


// ================================================================================
// Video Feed
// ================================================================================
// Newest camera image between its two columns of readings, under a row of status pills
export default function VideoFeed({connected, session, image, robotState, controls, drivingRows, streamRows}: {
    // Camera
    connected  : boolean;             // Viewer socket is open
    session    : MediaSession;        // Robot media socket's lifecycle
    image      : ShownImage | null;   // Newest image (null before the first)
    robotState : RobotState | null;   // State from Buddy's newest ack (null until the first heartbeat)
    controls   : ReactElement;        // The frame-rate buttons, shown in the header

    // The columns beside the image
    drivingRows : ReadoutRow[];   // Distances, ledge sensors, battery, head, wheels
    streamRows  : ReadoutRow[];   // Frame rates, image age, capture time, queue
}): ReactElement {
    // Frame age, refreshed every second even when no image arrives
    const now   = useNow(FRAME_AGE_TICK_MS);
    const ageMs = (image !== null) ? Math.max(0, now - image.receivedAt) : null;
    const stale = (ageMs !== null) && (ageMs > FRAME_STALE_MS);

    // Rotation and mirroring the robot says the image still needs
    const transforms: string[] = [];
    if ((image !== null) && (image.header.rotation_deg !== null) && (image.header.rotation_deg !== 0)) transforms.push(`rotate(${image.header.rotation_deg}deg)`);
    if ((image !== null) && (image.header.mirrored === true))                                          transforms.push("scaleX(-1)");
    const imageStyle: CSSProperties | undefined = (transforms.length > 0) ? {transform: transforms.join(" ")} : undefined;

    // Message over the image area when there is no current image
    const live    = (image !== null) && (session.status === "ready");
    const message = connected ? EMPTY_MESSAGE[session.status] : "Viewer disconnected. Reconnecting…";

    // Why no image has come since the camera started, when Buddy says it is dropping its frames
    const waiting  = connected && (session.status === "ready") && (image === null);
    const dropNote = (waiting && (robotState !== null) && (robotState.video.frames_dropped > 0))
        ? `Buddy has dropped ${robotState.video.frames_dropped} camera frames: ${formatValue(robotState.last_error)}`
        : null;

    // One column of white text on the black area (hidden where the panel is too narrow for it)
    const readout = (title: string, rows: ReadoutRow[]): ReactElement => (
        <div className="hidden md:block shrink-0 w-[176px] self-start px-3 py-3 font-mono text-[11px] leading-5 text-white/90">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-white/50">{title}</div>
            {rows.map(({label, value, alert}: ReadoutRow): ReactElement => (
                <div key={label} className="flex items-baseline justify-between gap-2">
                    <span className="text-white/60">{label}</span>
                    <span className={`whitespace-nowrap text-right tabular-nums ${alert ? "font-semibold text-red-400" : ""}`}>{value}</span>
                </div>
            ))}
        </div>
    );

    return (
        <section className="h-full min-h-0 flex flex-col rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden">
            {/* Title, the frame-rate buttons, and the status pills */}
            <header className="shrink-0 flex items-center justify-between gap-3 px-3 py-1.5 border-b border-admin-border bg-admin-muted flex-wrap">
                <div className="flex items-center gap-4 flex-wrap">
                    <div className="text-sm font-semibold text-admin-text">Robot Camera</div>
                    {controls}
                </div>
                <div className="flex items-center gap-2 flex-wrap justify-end">
                    <Pill dot variant={STATUS_VARIANT[session.status]} label="Camera" value={session.status} />
                    <Pill variant={stale ? "paused" : "info"} label="Last image" value={(ageMs !== null) ? `${(ageMs / 1_000).toFixed(1)} s ago` : "—"} />
                </div>
            </header>

            {/* Readings, the image (dimmed when stale or no longer live), and stream numbers */}
            <div className="relative flex-1 min-h-0 flex items-stretch bg-black overflow-hidden">
                {readout("Driving", drivingRows)}
                <div className="flex-1 min-w-0 min-h-0 flex items-center justify-center">
                    {(image !== null) ? (
                        <img
                            src       = {image.url}
                            alt       = "Robot camera"
                            className = {`h-full w-full object-contain ${(live && !stale) ? "" : "opacity-50"}`}
                            style     = {imageStyle}
                        />
                    ) : null}
                </div>
                {readout("Stream", streamRows)}
                {!live ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-4 text-center text-sm text-white/80 pointer-events-none">
                        <div>{message}</div>
                        {(dropNote !== null) ? <div className="font-semibold text-red-400">{dropNote}</div> : null}
                    </div>
                ) : null}
            </div>
        </section>
    );
}
