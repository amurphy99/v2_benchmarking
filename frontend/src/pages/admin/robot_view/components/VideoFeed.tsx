/* Robot camera image, between what is around Buddy and how the stream is doing.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/VideoFeed`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Shows the newest image the robot sent, as large as the panel's height allows
(Buddy sends 640×480). Two short columns of white text sit against its sides,
in the black space, with only what matters while Buddy is being moved: what is
around it and where its head points on the left, and the stream on the right
(`videoReadouts`). A reading that would make Buddy refuse a wheel step turns
red, in a box that says why. Under the right column's readings, a map shows
what the sensors see around Buddy (`AreaMap`). Before the first image, and
after Video turns off, a message says what the camera is waiting for, and why
when Buddy reports that it is dropping its frames, so a problem during testing
is visible without reading the backend logs.

What the vision program finds is drawn over the image (`VisionOverlay`). Its
switches are in the header (`LayerSwitches`), beside a mark that shows while the
program is saving the images.

*/
import type { CSSProperties, ReactElement, ReactNode } from "react";
import      { LuTriangleAlert                        } from "react-icons/lu";

// From this project
import      { useNow                                       } from "@/hooks/useNow";
import type { PillVariant                                  } from "@/pages/admin/components/ui/Pill";
import      { Pill                                         } from "@/pages/admin/components/ui/Pill";
import type { DrivenPath                                   } from "../drivenPath";
import type { MediaSession, MediaSessionStatus, RobotState, VisionCommand } from "../mediaFrames";
import      { formatValue                                  } from "../mediaFrames";
import type { ShownImage                                   } from "../useMediaViewer";
import type { ReadoutRow                                   } from "../videoReadouts";
import type { VisionStore                                  } from "../visionStore";
import      { useVision                                    } from "../visionStore";
import        AreaMap                                        from "./AreaMap";
import        HeadMap                                        from "./HeadMap";
import        LayerSwitches                                  from "./LayerSwitches";
import        VisionOverlay                                  from "./VisionOverlay";

// How often the frame-age label refreshes
const FRAME_AGE_TICK_MS = 1_000;

// Frame age past which the image is dimmed as stale
const FRAME_STALE_MS = 5_000;

// Shape of the image area before the first image (Buddy sends 640×480)
const EMPTY_IMAGE_ASPECT = "4 / 3";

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
export default function VideoFeed({connected, session, image, robotState, body, path, aroundRows, streamRows, vision, onVision}: {
    // Camera
    connected  : boolean;             // Viewer socket is open
    session    : MediaSession;        // Robot media socket's lifecycle
    image      : ShownImage | null;   // Newest image (null before the first)
    robotState : RobotState | null;   // State from Buddy's newest ack (null until the first heartbeat)

    // The columns beside the image
    body       : Record<string, unknown> | undefined;   // Newest body reading's fields, for the area map (undefined before the first)
    path       : DrivenPath | null;                     // Where Buddy is and the way it came, for the area map (null when it does not say)
    aroundRows : ReadoutRow[];                          // Nearest object in front and behind, and the ledge sensors
    streamRows : ReadoutRow[];                          // Frame rate, video delay, input latency, and battery

    // The vision program
    vision   : VisionStore;                        // What it last sent
    onVision : (command: VisionCommand) => void;   // Send it a command
}): ReactElement {
    const recording = useVision(vision, ({status}): boolean => (status !== null) && status.recording);

    // Frame age, refreshed every second even when no image arrives
    const now   = useNow(FRAME_AGE_TICK_MS);
    const ageMs = (image !== null) ? Math.max(0, now - image.receivedAt) : null;
    const stale = (ageMs !== null) && (ageMs > FRAME_STALE_MS);

    // Rotation and mirroring the robot says the image still needs
    const transforms: string[] = [];
    if ((image !== null) && (image.header.rotation_deg !== null) && (image.header.rotation_deg !== 0)) transforms.push(`rotate(${image.header.rotation_deg}deg)`);
    if ((image !== null) && (image.header.mirrored === true))                                          transforms.push("scaleX(-1)");
    const imageStyle: CSSProperties | undefined = (transforms.length > 0) ? {transform: transforms.join(" ")} : undefined;

    // The image area takes the image's shape, so the columns beside it sit against the picture
    const aspect = (image !== null) ? `${image.header.width} / ${image.header.height}` : EMPTY_IMAGE_ASPECT;

    // Message over the image area when there is no current image
    const live    = (image !== null) && (session.status === "ready");
    const message = connected ? EMPTY_MESSAGE[session.status] : "Viewer disconnected. Reconnecting…";

    // Why no image has come since the camera started, when Buddy says it is dropping its frames
    const waiting  = connected && (session.status === "ready") && (image === null);
    const dropNote = (waiting && (robotState !== null) && (robotState.video.frames_dropped > 0))
        ? `Buddy has dropped ${robotState.video.frames_dropped} camera frames: ${formatValue(robotState.last_error)}`
        : null;

    // --------------------------------------------------------------------------------
    // Columns Beside the Image
    // --------------------------------------------------------------------------------
    // One reading: its label on the left and its value on the right (red for an alert)
    const reading = (label: string, value: ReactNode, alert: boolean): ReactElement => (
        <div className="flex items-baseline justify-between gap-2">
            <span className={`flex items-center gap-1 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider ${alert ? "text-red-400" : "text-white/50"}`}>{alert ? <LuTriangleAlert className="text-xs" /> : null}{label}</span>
            <span className={`whitespace-nowrap text-[15px] font-semibold leading-5 tabular-nums ${alert ? "text-red-400" : "text-white"}`}>{value}</span>
        </div>
    );

    // One column: a title over its readings (hidden where the panel is too narrow for it)
    const column = (title: string, rows: ReadoutRow[], last: ReactElement | null): ReactElement => (
        <div className="hidden md:flex shrink-0 w-[200px] self-start flex-col gap-2 px-4 py-4">
            <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">{title}</div>
            {rows.map(({label, value, alert}: ReadoutRow): ReactElement => (alert === null) ? <div key={label}>{reading(label, value, false)}</div> : (
                <div key={label} className="-mx-2 rounded-md bg-red-500/15 px-2 py-1 ring-1 ring-red-400/50">
                    {reading(label, value, true)}
                    <div className="text-right text-[10px] leading-4 text-red-300">{alert}</div>
                </div>
            ))}
            {last}
        </div>
    );

    // Where the head points, as a map under its label
    const headMap = (
        <div className="mt-1 flex flex-col items-start gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-white/50">Head</span>
            <HeadMap head={robotState?.head} tone="dark" />
        </div>
    );

    // What the sensors see around Buddy, as a map under its label (the left column has no room for it)
    const areaMap = (
        <div className="mt-1 flex flex-col items-start gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-white/50">Map</span>
            <AreaMap body={body} path={path} tone="dark" />
        </div>
    );

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <section className="h-full min-h-0 flex flex-col rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden">
            {/* Title and the status pills */}
            <header className="shrink-0 flex items-center justify-between gap-3 px-3 py-1.5 border-b border-admin-border bg-admin-muted flex-wrap">
                <div className="text-sm font-semibold text-admin-text">Robot Camera</div>
                <div className="flex items-center gap-2 flex-wrap justify-end">
                    <LayerSwitches vision={vision} onCommand={onVision} />
                    {recording ? <Pill dot variant="severity-severe" value="Recording" /> : null}
                    <Pill dot variant={STATUS_VARIANT[session.status]} label="Camera" value={session.status} />
                    <Pill variant={stale ? "paused" : "info"} label="Last image" value={(ageMs !== null) ? `${(ageMs / 1_000).toFixed(1)} s ago` : "—"} />
                </div>
            </header>

            {/* What is around Buddy, the image (dimmed when stale or not live), and the stream, all from the top */}
            <div className="relative flex-1 min-h-0 flex items-stretch justify-center bg-black overflow-hidden">
                {column("Around Buddy", aroundRows, headMap)}
                <div className="relative h-full min-w-0 flex items-center justify-center" style={{aspectRatio: aspect}}>
                    {(image !== null) ? (
                        <img
                            src       = {image.url}
                            alt       = "Robot camera"
                            className = {`h-full w-full object-contain object-top ${(live && !stale) ? "" : "opacity-50"}`}
                            style     = {imageStyle}
                        />
                    ) : null}
                    {(live && !stale) ? <VisionOverlay vision={vision} mediaSessionId={session.media_session_id} header={image.header} style={imageStyle} /> : null}
                </div>
                {column("Stream", streamRows, areaMap)}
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
