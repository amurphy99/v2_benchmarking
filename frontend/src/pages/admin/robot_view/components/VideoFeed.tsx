/* Robot camera image, between what is around Buddy and how the stream is doing.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/VideoFeed`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Shows the newest image the robot sent, as large as the panel's height allows
(Buddy sends 640×480). Two short columns of white text sit against its sides,
in the black space, with only what matters while Buddy is being moved: Status
on the left, over a map of what the sensors see (`AreaMap`), and Stream on the
right, over where the head points (`HeadMap`), as the wheels and the head sit on
those sides in Robot Controls (`videoReadouts`). Across from each title is a
pill: what is left of Buddy's battery, and how old the newest image is. A
reading that would make Buddy refuse a wheel step turns red, in a box that says
why. Before the first image, and after Video turns off, a message says what the
camera is waiting for, and why when Buddy reports that it is dropping its
frames, so a problem during testing is visible without reading the backend logs.

What the vision program finds is drawn over the image (`VisionOverlay`). Its
switches come first in the header (`LayerSwitches`), beside a mark that shows
while the program is saving the images. The page's own switches are at the
header's right end: the keyboard's, in the max mode the frame rate's
(`RobotConsole` hands both in), and the display mode's (`RobotConsole` lays the
page out by it; a narrower window has only the default mode, and no switch).

In the medium and max modes, the right column also holds two latency tiles,
under the head map. In the max mode the pads sit at the bottom of the columns,
dark: Wheels on the left and Head on the right. Each column's upper part
scrolls on its own when the window is too short for it, so neither a map nor a
pad is ever cut off.

*/
import type { CSSProperties, ReactElement, ReactNode    } from "react";
import type { IconType                                  } from "react-icons";
import      { LuBatteryMedium, LuImage, LuTriangleAlert } from "react-icons/lu";

// From this project
import      { useNow                                       } from "@/hooks/useNow";
import      { Pill                                         } from "@/pages/admin/components/ui/Pill";
import type { DrivenPath                                   } from "../drivenPath";
import type { MediaSession, MediaSessionStatus, RobotState, VisionCommand } from "../mediaFrames";
import      { formatValue                                  } from "../mediaFrames";
import      { readNumber                                   } from "../telemetryFields";
import type { ShownImage                                   } from "../useMediaViewer";
import      { IMAGE_STALE_MS                               } from "../useMediaViewer";
import type { ReadoutRow                                   } from "../videoReadouts";
import type { VisionStore                                  } from "../visionStore";
import      { useVision                                    } from "../visionStore";
import        AreaMap                                        from "./AreaMap";
import        HeadMap                                        from "./HeadMap";
import        LayerSwitches                                  from "./LayerSwitches";
import        VisionOverlay                                  from "./VisionOverlay";

// How often the frame-age label refreshes
const FRAME_AGE_TICK_MS = 1_000;

// Shape of the image area before the first image (Buddy sends 640×480)
const EMPTY_IMAGE_ASPECT = "4 / 3";

// What the camera area says when it has no current image
const EMPTY_MESSAGE: Record<MediaSessionStatus, string> = {
    none      : "Camera not connected. Turn on Video on the robot.",
    connected : "Robot connected. Waiting for its camera to start.",
    ready     : "Camera started. Waiting for the first image.",
    ended     : "Camera off. Video was turned off on the robot, or the chat ended.",
};

// The page's display modes (`RobotConsole` describes each)
export type DisplayMode = "default" | "medium" | "max";

// The display-mode switch's buttons, in order
const DISPLAY_MODES: {mode: DisplayMode; label: string; help: string}[] = [
    {mode: "default", label: "Default", help: "The camera over Robot Controls, with the chat column on the right"},
    {mode: "medium",  label: "Medium",  help: "The camera across the window, over Robot Controls and the chat column"},
    {mode: "max",     label: "Max",     help: "The camera filling the window, with the pads in its side columns; below it, the room map and the chat column"},
];


// ================================================================================
// Video Feed
// ================================================================================
// Newest camera image between its two columns of readings, under a row of status pills
export default function VideoFeed({connected, session, image, robotState, body, path, aroundRows, streamRows, links, wheelPad, headPad, vision, onVision, switches, mode, onMode}: {
    // Camera
    connected  : boolean;             // Viewer socket is open
    session    : MediaSession;        // Robot media socket's lifecycle
    image      : ShownImage | null;   // Newest image (null before the first)
    robotState : RobotState | null;   // State from Buddy's newest ack (null until the first heartbeat)

    // The columns beside the image
    body       : Record<string, unknown> | undefined;   // Newest body reading's fields, for the area map and the battery (undefined before the first)
    path       : DrivenPath | null;                     // Where Buddy is and the way it came, for the area map (null when it does not say)
    aroundRows : ReadoutRow[];                          // Nearest object in front and behind, and the ledge sensors
    streamRows : ReadoutRow[];                          // Frame rate, video delay, and input latency
    links      : ReactNode;                             // Latency tiles for the two links, under the head map (null in the default mode)
    wheelPad   : ReactNode;                             // The dark Wheels pad, at the bottom of the left column (null outside the max mode)
    headPad    : ReactNode;                             // The dark Head pad, at the bottom of the right column (null outside the max mode)

    // The vision program
    vision   : VisionStore;                        // What it last sent
    onVision : (command: VisionCommand) => void;   // Send it a command

    // The header's other switches
    switches : ReactNode;                     // The keyboard switch, and the frame rate dropdown in the max mode, before the display modes
    mode     : DisplayMode;                   // The page's display mode
    onMode   : (mode: DisplayMode) => void;   // Pick another
}): ReactElement {
    const recording = useVision(vision, ({status}): boolean => (status !== null) && status.recording);

    // What is left of the battery, for its pill (a dash until the first body reading)
    const battery = readNumber(body, "batteryLevel");

    // Frame age, refreshed every second even when no image arrives
    const now   = useNow(FRAME_AGE_TICK_MS);
    const ageMs = (image !== null) ? Math.max(0, now - image.receivedAt) : null;
    const stale = (ageMs !== null) && (ageMs > IMAGE_STALE_MS);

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

    // The pill across from a column's title: an icon and a value (amber when it needs attention)
    const titlePill = (Icon: IconType, help: string, value: string, alert: boolean): ReactElement => (
        <span title={help} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 tabular-nums ring-1 ${alert ? "bg-amber-400/15 text-amber-300 ring-amber-400/40" : "bg-white/5 text-white/80 ring-white/10"}`}>
            <Icon aria-hidden="true" className="shrink-0 text-sm" />
            {value}
        </span>
    );

    // The left column's pill, and the right one's (a dash before the first image)
    const batteryPill = titlePill(LuBatteryMedium, "Buddy's battery", (battery !== null) ? `${formatValue(battery)}%` : "—", false);
    const agePill     = titlePill(LuImage, "Time since the newest image arrived", (ageMs !== null) ? `${(ageMs / 1_000).toFixed(1)} s ago` : "—", stale);

    // One column: a title and its pill, readings, and what follows them (scrolling when the window is
    // too short), then a foot at the bottom (the column is hidden where the panel is too narrow for it)
    const column = (title: string, pill: ReactElement, rows: ReadoutRow[], more: ReactNode, foot: ReactNode): ReactElement => (
        <div className="hidden md:flex shrink-0 w-[200px] flex-col gap-4 py-4">
            {/* A pixel above and below, so the scroll box does not cut off the pill's and tiles' edges */}
            <div className="min-h-0 flex flex-col gap-2 overflow-y-auto px-4 py-px">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">{title}</span>
                    {pill}
                </div>
                {rows.map(({label, value, alert}: ReadoutRow): ReactElement => (alert === null) ? <div key={label}>{reading(label, value, false)}</div> : (
                    <div key={label} className="-mx-2 rounded-md bg-red-500/15 px-2 py-1 ring-1 ring-red-400/50">
                        {reading(label, value, true)}
                        <div className="text-right text-[10px] leading-4 text-red-300">{alert}</div>
                    </div>
                ))}
                {more}
            </div>
            {(foot !== null) ? <div className="mt-auto shrink-0 px-4">{foot}</div> : null}
        </div>
    );

    // Where the head points, as a map under its label
    const headMap = (
        <div className="mt-1 flex flex-col items-start gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-white/50">Head</span>
            <HeadMap head={robotState?.head} tone="dark" />
        </div>
    );

    // What the sensors see around Buddy, as a map under its label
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
            {/* Title and the vision program's switches, then the page's own switches at the right end */}
            <header className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-admin-border bg-admin-muted">
                <div className="pr-2 text-sm font-semibold text-admin-text">Camera Feed</div>
                <LayerSwitches vision={vision} onCommand={onVision} />
                {recording ? <Pill dot variant="severity-severe" value="Recording" /> : null}

                <div className="ml-auto flex items-center gap-2">
                    {switches}

                    {/* The display modes (none on a narrower window; the buttons take their text size from here) */}
                    <div className="hidden xl:inline-flex items-center rounded-lg border border-admin-border bg-admin-panel p-0.5 text-xs leading-4">
                        {DISPLAY_MODES.map(({mode: choice, label, help}): ReactElement => (
                            <button key={choice} type="button" aria-pressed={mode === choice} title={help} className={`rounded-md! px-2.5 py-0.5 transition-colors ${(mode === choice) ? "bg-admin-accent font-semibold text-white shadow-sm" : "text-admin-subtext hover:text-admin-text"}`} onClick={(): void => onMode(choice)}>
                                {label}
                            </button>
                        ))}
                    </div>
                </div>
            </header>

            {/* Status, the image (dimmed when stale or not live), and the stream, all from the top */}
            <div className="relative flex-1 min-h-0 flex items-stretch justify-center bg-black overflow-hidden">
                {column("Status", batteryPill, aroundRows, areaMap, wheelPad)}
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
                {column("Stream", agePill, streamRows, <>{headMap}{links}</>, headPad)}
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
