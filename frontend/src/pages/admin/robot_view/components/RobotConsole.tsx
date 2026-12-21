/* The robot side of the robot page: latency bar, camera, and controls.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/RobotConsole`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Owns the viewer socket (`useMediaViewer`). Camera images arrive up to 20 times a
second, and each one redraws this component, so the chat column is handed in as
`children`: the page builds it from the listener socket, and an image arriving
here leaves it alone.

On a wide window the page has three display modes, picked in the camera's
header. A narrower window always has the default one.

- Default: the latency bar runs across the page. Under it, the camera takes the
  height that is left above Robot Controls, and the chat column is on the
  right. All of that fills the window, and the room map is below it, reached by
  scrolling. On a narrower window the whole page scrolls: the camera runs
  across the top, and the chat column moves under it, beside Robot Controls
  (under them where even that does not fit).
- Medium: the camera runs across the window, over Robot Controls and the chat
  column, which takes Robot Controls' height. All of that fills the window.
- Max: the camera fills the window, with the two pads, dark, at the bottom of
  its side columns (Wheels left, Head right), and the frame rate dropdown in its
  header.
  Robot Controls is not drawn: each pad listens for its keys on the whole
  window, so it must be mounted only once. Below the camera, the room map, with
  the chat column beside it as tall as the map.

In the medium and max modes the page's header waits above the window, and
slides down while the pointer is at the window's top edge (or on the header).
The latency bar is gone too: the camera's right column holds the tiles of the
two links. Switching to or from the max mode moves the chat column to another
container, so it starts over; the camera and the room map keep their places.

The keyboard switch in the camera's header is on only for the video session it
was switched on in: it is off when the page opens, and off again whenever Video
starts anew, so a camera that comes on cannot set Buddy moving.

The chat column's Telemetry tab gets what it shows through `TelemetryContext`,
since no props can be passed into `children`. It is the one part of the chat
column an arriving image redraws.

*/
import type { ReactElement, ReactNode } from "react";
import      { useEffect, useState     } from "react";

// From this project
import      { TelemetryContext, useMediaViewer } from "../useMediaViewer";
import      { aroundRows, streamRows           } from "../videoReadouts";
import      { VisionStore                      } from "../visionStore";
import        CameraControls                     from "./CameraControls";
import        HeadControls                       from "./HeadControls";
import        KeyboardSwitch                     from "./KeyboardSwitch";
import        LatencyBar                         from "./LatencyBar";
import        RobotControls                      from "./RobotControls";
import        RoomMap                            from "./RoomMap";
import type { DisplayMode                      } from "./VideoFeed";
import        VideoFeed                          from "./VideoFeed";
import        WheelControls                      from "./WheelControls";

// Each display mode's classes: the first screen, its grid, and the three panels in the grid
// (`contain-size` gives the chat column the height of what is beside it instead of its own)
const LAYOUT: Record<DisplayMode, {screen: string; grid: string; camera: string; controls: string; chat: string}> = {
    default : {
        screen   : "xl:h-screen xl:overflow-hidden",
        grid     : "grid grid-cols-1 min-[900px]:grid-cols-[minmax(430px,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_400px] xl:grid-rows-[minmax(240px,1fr)_minmax(0,auto)] gap-3",
        camera   : "h-[45vh] min-h-[240px] min-[900px]:col-span-2 xl:col-span-1 xl:h-auto xl:min-h-0",
        controls : "self-start xl:self-stretch xl:col-start-1",
        chat     : "min-[900px]:max-xl:h-[440px] xl:col-start-2 xl:row-start-1 xl:row-span-2",
    },
    medium  : {
        screen   : "h-screen overflow-hidden",
        grid     : "grid grid-cols-[minmax(0,1fr)_400px] grid-rows-[minmax(240px,1fr)_minmax(0,auto)] gap-3",
        camera   : "col-span-2 min-h-0",
        controls : "",
        chat     : "contain-size",
    },
    max     : {
        screen   : "h-screen overflow-hidden",
        grid     : "",
        camera   : "h-full",
        controls : "",
        chat     : "contain-size",
    },
};


// ================================================================================
// Robot Console
// ================================================================================
// Everything the viewer socket feeds, around the chat column the page passes in
export default function RobotConsole({sessionId, header, mode, onMode, children}: {
    sessionId : string | undefined;            // Chat session whose robot is watched
    header    : ReactNode;                     // The page's header, which shares the first screen in the default mode
    mode      : DisplayMode;                   // How the page is laid out (always the default one on a narrower window)
    onMode    : (mode: DisplayMode) => void;   // Pick another display mode
    children  : ReactNode;                     // The chat column: chat history and tabs
}): ReactElement {
    const [vision] = useState((): VisionStore => new VisionStore());
    const media    = useMediaViewer(sessionId, vision.take);
    const {connected, session, robotState, image, arrivals, path, telemetry} = media;

    // The vision store times each result against its image's arrival
    useEffect(() => { if (image !== null) vision.imageArrived(image.header.seq, image.receivedAt); }, [image, vision]);

    // The body sensors' newest reading, for the area maps and battery (missing until Buddy sends one)
    const body: Record<string, unknown> | undefined = telemetry["body"]?.sample.values;

    // --------------------------------------------------------------------------------
    // Commands and the Keyboard
    // --------------------------------------------------------------------------------
    // Commands go to Buddy's media socket, which exists only while Video is on
    const disabled = !connected || (session.status !== "ready");

    // The video session the keyboard was switched on in (null while off), so a new one turns it off
    const [keyboardIn, setKeyboardIn] = useState<string | null>(null);
    const keys                        = !disabled && (keyboardIn !== null) && (keyboardIn === session.media_session_id);

    // The keyboard switch for the camera's header, and in the max mode the frame rate dropdown beside it
    const max      = (mode === "max");
    const switches = (
        <>
            <KeyboardSwitch on={keys} disabled={disabled} onChange={(on: boolean): void => setKeyboardIn(on ? session.media_session_id : null)} />
            {max ? <CameraControls look="dropdown" disabled={disabled} video={robotState?.video} command={media.commands.camera} onSetFps={media.setFps} /> : null}
        </>
    );

    // --------------------------------------------------------------------------------
    // Pads, Robot Controls, and the Chat Column
    // --------------------------------------------------------------------------------
    // This mode's classes, for them and for the render below
    const layout = LAYOUT[mode];

    // Max: the wheel pad, dark, for the bottom of the camera's left column
    const wheelPad = max ? (
        <WheelControls
            tone       = "dark"
            disabled   = {disabled}
            keys       = {keys}
            robotState = {robotState}
            body       = {body}
            path       = {path}
            command    = {media.commands.wheels}
            onStep     = {media.stepWheels}
            onDrive    = {media.driveWheels}
            onStop     = {media.stopWheels}
        />
    ) : null;

    // Max: the head pad, dark, for the bottom of its right column
    const headPad = max ? (
        <HeadControls
            tone     = "dark"
            disabled = {disabled}
            keys     = {keys}
            head     = {robotState?.head}
            command  = {media.commands.head}
            onMove   = {media.moveHead}
            onLook   = {media.driveHead}
            onStop   = {media.stopHead}
        />
    ) : null;

    // Robot Controls in the other modes (they scroll in their panel when a wide window is too short)
    const controls = max ? null : (
        <div className={`min-h-0 flex flex-col ${layout.controls}`}>
            <RobotControls
                disabled    = {disabled}
                keys        = {keys}
                robotState  = {robotState}
                body        = {body}
                path        = {path}
                commands    = {media.commands}
                moveHead    = {media.moveHead}
                stepWheels  = {media.stepWheels}
                setFps      = {media.setFps}
                driveWheels = {media.driveWheels}
                driveHead   = {media.driveHead}
                stopWheels  = {media.stopWheels}
                stopHead    = {media.stopHead}
            />
        </div>
    );

    // Chat history and tabs, from the page
    const chat = (
        <div className={`min-h-0 min-w-0 flex flex-col ${layout.chat}`}>
            <TelemetryContext.Provider value={{connected, session, robotState, arrivals, path, telemetry, vision}}>{children}</TelemetryContext.Provider>
        </div>
    );

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <>
            {/* The first screen (exactly as tall as the window, except in the default mode on a narrower window) */}
            <div className={`flex flex-col ${layout.screen}`}>
                {/* Default: header and latency bar across the page. Otherwise the header waits above the window */}
                {(mode === "default") ? header : (
                    <div className="group fixed inset-x-0 top-0 z-30 h-3">
                        <div className="-translate-y-full group-hover:translate-y-0 group-hover:shadow-lg group-focus-within:translate-y-0 group-focus-within:shadow-lg">{header}</div>
                    </div>
                )}
                {(mode === "default") ? <LatencyBar link={media.link} latency={media.latency} look="bar" /> : null}

                {/* Default: camera over controls, chat on the right (narrower: camera on top). Medium: camera over both */}
                <main className={`flex-1 min-h-0 px-4 md:px-6 pt-3 pb-4 ${layout.grid}`}>
                    <div className={layout.camera}>
                        <VideoFeed
                            connected  = {connected}
                            session    = {session}
                            image      = {image}
                            robotState = {robotState}
                            body       = {body}
                            path       = {path}
                            aroundRows = {aroundRows(telemetry)}
                            streamRows = {streamRows(arrivals, media.latency)}
                            links      = {(mode === "default") ? null : <LatencyBar link={media.link} latency={media.latency} look="camera" />}
                            wheelPad   = {wheelPad}
                            headPad    = {headPad}
                            vision     = {vision}
                            onVision   = {media.sendVision}
                            switches   = {switches}
                            mode       = {mode}
                            onMode     = {onMode}
                        />
                    </div>
                    {controls}
                    {max ? null : chat}
                </main>
            </div>

            {/* Below it: the room map, and in the max mode the chat column beside it */}
            <div className={`px-4 md:px-6 pb-4 ${max ? "grid grid-cols-[minmax(0,1fr)_400px] gap-3" : ""}`}>
                <RoomMap vision={vision} path={path} onCommand={media.sendVision} />
                {max ? chat : null}
            </div>
        </>
    );
}
