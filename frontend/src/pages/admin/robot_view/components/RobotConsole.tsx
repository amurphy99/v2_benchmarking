/* The robot side of the robot page: latency bar, camera, controls, telemetry.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/RobotConsole`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Owns the viewer socket (`useMediaViewer`). Camera images arrive up to 20 times a
second, and each one redraws this component, so the chat column is handed in as
`children`: the page builds it from the listener socket, and an image arriving
here leaves it alone.

The latency bar runs across the page. Under it, the camera takes the height
that is left above Robot Controls and Telemetry, which sit side by side, and
the chat column is on the right.

*/
import type { ReactElement, ReactNode } from "react";

// From this project
import      { rateStream              } from "../linkTiming";
import      { useMediaViewer          } from "../useMediaViewer";
import      { drivingRows, streamRows } from "../videoReadouts";
import        CameraControls            from "./CameraControls";
import        LatencyBar                from "./LatencyBar";
import        RobotControls             from "./RobotControls";
import type { InputModeState          } from "./RobotStatePanel";
import        TelemetryPanel            from "./TelemetryPanel";
import        VideoFeed                 from "./VideoFeed";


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
    const {sendCommand, robotState, image} = media;

    // How well the stream keeps up, from the rate Buddy was asked for and the newest image's age
    const rating = rateStream(media.arrivals.fps, (robotState !== null) ? robotState.video.requested_fps : null, (image !== null) ? image.delayMs : null);

    // Commands go to Buddy's media socket, which exists only while Video is on
    const disabled = !media.connected || (media.session.status !== "ready");

    return (
        <>
            <LatencyBar link={media.link} latency={media.latency} />

            <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[minmax(0,1fr)] gap-3 px-4 md:px-6 pt-3 pb-4">
                {/* Camera, over the robot controls and telemetry */}
                <div className="min-h-0 flex flex-col gap-3">
                    <div className="flex-1 min-h-[300px]">
                        <VideoFeed
                            connected   = {media.connected}
                            session     = {media.session}
                            image       = {image}
                            rating      = {rating}
                            controls    = {<CameraControls disabled={disabled} video={robotState?.video} command={media.commands.camera} onSetFps={(fps: number): void => sendCommand("camera", "set_video_config", {fps}, `${fps} fps`)} />}
                            drivingRows = {drivingRows(media.telemetry, robotState)}
                            streamRows  = {streamRows(robotState, media.arrivals, image, rating)}
                        />
                    </div>
                    <div className="shrink-0 lg:h-[32vh] lg:min-h-[250px] grid grid-cols-1 md:grid-cols-2 gap-3">
                        <RobotControls
                            connected   = {media.connected}
                            session     = {media.session}
                            robotState  = {robotState}
                            inputMode   = {inputMode}
                            commands    = {media.commands}
                            sendCommand = {sendCommand}
                            stopWheels  = {media.stopWheels}
                        />
                        <TelemetryPanel telemetry={media.telemetry} />
                    </div>
                </div>

                {/* Chat history and tabs, from the page */}
                {children}
            </main>
        </>
    );
}
