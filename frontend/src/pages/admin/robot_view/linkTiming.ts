/* Latency math for the robot page: clocks and video delay.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/linkTiming`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Three clocks are involved: Buddy's, the backend's, and this page's. The backend
reports how far Buddy's clock is from its own (`link.robot_clock_offset_ms`), and
each pong on the viewer socket shows how far the backend's clock is from this
page's. With both, an image's capture time can be put on this page's clock, which
gives the video delay: how old the picture is when it arrives.

Each offset takes the other side's clock reading as the middle of one round
trip, so it can be wrong by up to half that round trip. The quickest recent
round trip is used, and the delay is shown as an estimate. The averages the
page shows beside each reading are shared with the chat page's debug mode
(`RunningStat` in `pages/common/debug/useChatTimings`).

*/
// Recent pongs the backend's clock offset is picked from (the quickest one)
const CLOCK_SAMPLES_KEPT = 10;


// --------------------------------------------------------------------------------
// Clocks and Video Delay
// --------------------------------------------------------------------------------
// One pong's reading: the round trip, and the backend's clock minus this page's
export type ClockSample = {rttMs: number; offsetMs: number};

// Read one pong (the backend's clock reading is taken as the middle of the round trip)
export function clockSample(clientTs: number, serverTsSec: number, now: number): ClockSample {
    const rttMs = now - clientTs;
    return {rttMs, offsetMs: (serverTsSec * 1_000) - (clientTs + (rttMs / 2))};
}

// Add a pong's sample to the recent ones, dropping the oldest
export function keepClockSample(samples: ClockSample[], sample: ClockSample): ClockSample[] {
    return [...samples, sample].slice(-CLOCK_SAMPLES_KEPT);
}

// How old an image was when it arrived (null until Buddy's capture time and both clock offsets are known)
export function videoDelayMs(
    capturedMs    : number | undefined,  // Buddy's clock when it grabbed the frame (an older robot build sends none)
    robotOffsetMs : number | null,       // Buddy's clock minus the backend's, as the backend reports it
    serverSamples : ClockSample[],       // Recent pongs (the quickest gives the backend's clock minus this page's)
    arrivedAt     : number,              // This page's clock when the image arrived
): number | null {
    if ((capturedMs === undefined) || (robotOffsetMs === null) || (serverSamples.length === 0)) return null;

    // Capture time on this page's clock: off Buddy's clock, then off the backend's
    const quickest = serverSamples.reduce((best: ClockSample, sample: ClockSample): ClockSample => (sample.rttMs < best.rttMs) ? sample : best);
    return arrivedAt - (capturedMs - robotOffsetMs - quickest.offsetMs);
}

