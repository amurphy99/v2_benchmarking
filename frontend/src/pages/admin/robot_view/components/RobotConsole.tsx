/* The robot side of the robot page: latency bar, camera, and controls.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/RobotConsole`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Owns the viewer socket (`useMediaViewer`). Camera images arrive up to 20 times a
second, and each one redraws this component, so the chat column is handed in as
`children`: the page builds it from the listener socket, and an image arriving
here leaves it alone.

The latency bar runs across the page. Under it, on a wide window, the camera
takes the height that is left above Robot Controls, and the chat column is on
the right. All of that fills the window, and the room map is below it, reached
by scrolling. On a narrower one the whole page scrolls: the camera runs across the top,
and the chat column moves under it, beside Robot Controls (under them where
even that does not fit). The
chat column's Telemetry tab gets what it shows through `TelemetryContext`,
since no props can be passed into `children`. It is the one part of the chat
column an arriving image redraws.

*/
import type { ReactElement, ReactNode } from "react";
import      { useEffect, useState     } from "react";

// From this project
import { TelemetryContext, useMediaViewer } from "../useMediaViewer";
import { aroundRows, streamRows           } from "../videoReadouts";
import { VisionStore                      } from "../visionStore";
import   LatencyBar                         from "./LatencyBar";
import   RobotControls                      from "./RobotControls";
import   RoomMap                            from "./RoomMap";
import   VideoFeed                          from "./VideoFeed";


// ================================================================================
// Robot Console
// ================================================================================
// Everything the viewer socket feeds, around the chat column the page passes in
export default function RobotConsole({sessionId, header, children}: {
    sessionId : string | undefined;   // Chat session whose robot is watched
    header    : ReactNode;            // The page's header, which shares the first screen
    children  : ReactNode;            // The chat column: chat history and tabs
}): ReactElement {
    const [vision] = useState((): VisionStore => new VisionStore());
    const media    = useMediaViewer(sessionId, vision.take);
    const {connected, session, robotState, image, arrivals, path, telemetry} = media;

    // The vision store times each result against its image's arrival
    useEffect(() => { if (image !== null) vision.imageArrived(image.header.seq, image.receivedAt); }, [image, vision]);

    // The body sensors' newest reading, for the area maps (missing until Buddy has sent one)
    const body: Record<string, unknown> | undefined = telemetry["body"]?.sample.values;

    return (
        <>
            {/* The first screen (on a wide window it is exactly as tall as the window) */}
            <div className="flex flex-col xl:h-screen xl:overflow-hidden">
                {header}
                <LatencyBar link={media.link} latency={media.latency} />

                {/* Wide: camera over controls, chat on the right. Narrower: camera on top, controls beside the chat */}
                <main className="flex-1 min-h-0 grid grid-cols-1 min-[900px]:grid-cols-[minmax(430px,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_400px] xl:grid-rows-[minmax(240px,1fr)_minmax(0,auto)] gap-3 px-4 md:px-6 pt-3 pb-4">
                    <div className="h-[45vh] min-h-[240px] min-[900px]:col-span-2 xl:col-span-1 xl:h-auto xl:min-h-0">
                        <VideoFeed
                            connected  = {connected}
                            session    = {session}
                            image      = {image}
                            robotState = {robotState}
                            body       = {body}
                            path       = {path}
                            aroundRows = {aroundRows(telemetry)}
                            streamRows = {streamRows(arrivals, media.latency, telemetry)}
                            vision     = {vision}
                            onVision   = {media.sendVision}
                        />
                    </div>

                    {/* Robot controls (they scroll in their panel when a wide window is too short) */}
                    <div className="min-h-0 flex flex-col self-start xl:self-stretch xl:col-start-1">
                        <RobotControls
                            connected   = {connected}
                            session     = {session}
                            robotState  = {robotState}
                            body        = {body}
                            path        = {path}
                            commands    = {media.commands}
                            sendCommand = {media.sendCommand}
                            driveWheels = {media.driveWheels}
                            driveHead   = {media.driveHead}
                            stopWheels  = {media.stopWheels}
                            stopHead    = {media.stopHead}
                        />
                    </div>

                    {/* Chat history and tabs, from the page */}
                    <div className="min-h-0 min-w-0 flex flex-col min-[900px]:max-xl:h-[440px] xl:col-start-2 xl:row-start-1 xl:row-span-2">
                        <TelemetryContext.Provider value={{connected, session, robotState, arrivals, path, telemetry, vision}}>{children}</TelemetryContext.Provider>
                    </div>
                </main>
            </div>

            {/* Below it */}
            <div className="px-4 md:px-6 pb-4"><RoomMap vision={vision} path={path} onCommand={media.sendVision} /></div>
        </>
    );
}
