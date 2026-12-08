/* The robot side of the robot page: latency bar, camera, and controls.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/RobotConsole`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Owns the viewer socket (`useMediaViewer`). Camera images arrive up to 20 times a
second, and each one redraws this component, so the chat column is handed in as
`children`: the page builds it from the listener socket, and an image arriving
here leaves it alone.

The latency bar runs across the page. Under it, the camera takes the height
that is left above Robot Controls, and the chat column is on the right. The
chat column's Telemetry tab gets its readings through `TelemetryContext`, since
no props can be passed into `children`.

*/
import type { ReactElement, ReactNode } from "react";

// From this project
import      { TelemetryContext, useMediaViewer } from "../useMediaViewer";
import      { drivingRows, streamRows          } from "../videoReadouts";
import        LatencyBar                         from "./LatencyBar";
import        RobotControls                      from "./RobotControls";
import type { InputModeState                   } from "./RobotStatePanel";
import        VideoFeed                          from "./VideoFeed";


// ================================================================================
// Robot Console
// ================================================================================
// Everything the viewer socket feeds, around the chat column the page passes in
export default function RobotConsole({sessionId, inputMode, children}: {
    sessionId : string | undefined;      // Chat session whose robot is watched
    inputMode : InputModeState | null;   // From the primary chat socket's control state
    children  : ReactNode;               // The chat column: chat history and tabs
}): ReactElement {
    const media = useMediaViewer(sessionId);
    const {robotState, image} = media;

    return (
        <>
            <LatencyBar link={media.link} latency={media.latency} />

            <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[minmax(0,1fr)] gap-3 px-4 md:px-6 pt-3 pb-4">
                {/* Camera, over the robot controls (which scroll inside their panel past half the height) */}
                <div className="min-h-0 flex flex-col gap-3">
                    <div className="flex-1 min-h-[240px]">
                        <VideoFeed
                            connected   = {media.connected}
                            session     = {media.session}
                            image       = {image}
                            robotState  = {robotState}
                            drivingRows = {drivingRows(media.telemetry, robotState)}
                            streamRows  = {streamRows(robotState, media.arrivals, image)}
                        />
                    </div>
                    <div className="shrink-0 flex flex-col lg:max-h-[50%]">
                        <RobotControls
                            connected   = {media.connected}
                            session     = {media.session}
                            robotState  = {robotState}
                            inputMode   = {inputMode}
                            commands    = {media.commands}
                            sendCommand = {media.sendCommand}
                            stopWheels  = {media.stopWheels}
                        />
                    </div>
                </div>

                {/* Chat history and tabs, from the page */}
                <TelemetryContext.Provider value={media.telemetry}>{children}</TelemetryContext.Provider>
            </main>
        </>
    );
}
