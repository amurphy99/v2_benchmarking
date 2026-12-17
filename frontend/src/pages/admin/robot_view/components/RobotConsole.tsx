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
the right. On a narrower one the page scrolls: the camera runs across the top,
and the chat column moves under it, beside Robot Controls (under them where
even that does not fit). The
chat column's Telemetry tab gets what it shows through `TelemetryContext`,
since no props can be passed into `children`. It is the one part of the chat
column an arriving image redraws.

*/
import type { ReactElement, ReactNode } from "react";

// From this project
import { TelemetryContext, useMediaViewer } from "../useMediaViewer";
import { aroundRows, streamRows           } from "../videoReadouts";
import   LatencyBar                         from "./LatencyBar";
import   RobotControls                      from "./RobotControls";
import   VideoFeed                          from "./VideoFeed";


// ================================================================================
// Robot Console
// ================================================================================
// Everything the viewer socket feeds, around the chat column the page passes in
export default function RobotConsole({sessionId, children}: {
    sessionId : string | undefined;   // Chat session whose robot is watched
    children  : ReactNode;            // The chat column: chat history and tabs
}): ReactElement {
    const media = useMediaViewer(sessionId);
    const {connected, session, robotState, image, arrivals, telemetry} = media;

    // The body sensors' newest reading, for the area maps (missing until Buddy has sent one)
    const body: Record<string, unknown> | undefined = telemetry["body"]?.sample.values;

    return (
        <>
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
                        aroundRows = {aroundRows(telemetry)}
                        streamRows = {streamRows(arrivals, media.latency, telemetry)}
                    />
                </div>

                {/* Robot controls (they scroll in their panel when a wide window is too short) */}
                <div className="min-h-0 flex flex-col self-start xl:self-stretch xl:col-start-1">
                    <RobotControls
                        connected   = {connected}
                        session     = {session}
                        robotState  = {robotState}
                        body        = {body}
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
                    <TelemetryContext.Provider value={{connected, session, robotState, arrivals, telemetry}}>{children}</TelemetryContext.Provider>
                </div>
            </main>
        </>
    );
}
