/* The two columns of numbers beside the robot's camera image.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/videoReadouts`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Each function builds one column's rows from what the viewer socket has sent.
The driving column is what to watch while moving the head or wheels: the
distances around the base, the ledge sensors, the battery, the head's pose, and
the wheel lock. The stream column says how the camera stream is doing: the
frame rate asked for and arriving, the image's age, and where Buddy spends its
time. A value Buddy has not sent shows as a dash.

*/
// From this project
import type { StreamRating                                                                                 } from "./linkTiming";
import type { RobotState                                                                                   } from "./mediaFrames";
import      { formatValue                                                                                  } from "./mediaFrames";
import type { DistanceReading, DistanceSensor, LedgeReading                                                } from "./telemetryFields";
import      { BACK_SENSOR, FRONT_SENSORS, blocksWheels, distanceText, readDistance, readLedges, readNumber } from "./telemetryFields";
import type { ImageArrivals, ShownImage, SourceTelemetry                                                   } from "./useMediaViewer";

// Bytes in a kilobyte, for the send queue
const BYTES_PER_KB = 1_024;

// One row beside the image: a short label, its value, and whether it needs attention
export type ReadoutRow = {
    label : string;
    value : string;
    alert : boolean;   // Drawn in red: a blocked direction, a ledge alarm, a struggling stream
};


// --------------------------------------------------------------------------------
// Driving Column
// --------------------------------------------------------------------------------
// Distances, ledge sensors, battery, head pose, and wheel lock
export function drivingRows(telemetry: Record<string, SourceTelemetry>, robotState: RobotState | null): ReadoutRow[] {
    const body: Record<string, unknown> | undefined = telemetry["body"]?.sample.values;

    // One row per distance sensor, red when it would block a wheel step
    const distanceRow = (sensor: DistanceSensor): ReadoutRow => {
        const reading: DistanceReading = readDistance(body, sensor);
        return {label: sensor.label, value: (reading.kind === "object") ? `${reading.mm} mm` : distanceText(reading), alert: blocksWheels(reading)};
    };

    // The ledge sensors in one row: "quiet", or which ones are in alarm or error
    const ledges   = readLedges(body);
    const flagged  = ledges.map((ledge: LedgeReading, index: number): string => ((ledge === "alarm") || (ledge === "error")) ? `${ledge} ${index + 1}` : "").filter((text: string): boolean => text !== "");
    const reported = ledges.some((ledge: LedgeReading): boolean => ledge !== "missing");
    const ledgeRow: ReadoutRow = {label: "Ledge", value: !reported ? "—" : ((flagged.length > 0) ? flagged.join(", ") : "quiet"), alert: flagged.length > 0};

    // Wheel lock and movement (an older robot build reports no wheels)
    const wheels    = robotState?.wheels;
    const wheelText = (wheels === undefined) ? "—" : (wheels.moving ? "moving" : (wheels.unlocked ? "unlocked" : "locked"));
    return [
        ...FRONT_SENSORS.map(distanceRow),
        distanceRow(BACK_SENSOR),
        ledgeRow,
        {label: "Battery", value: `${formatValue(readNumber(body, "batteryLevel"))} %`,                                     alert: false},
        {label: "Head",    value: `${formatValue(robotState?.head.pitch_deg)}° / ${formatValue(robotState?.head.yaw_deg)}°`, alert: false},
        {label: "Wheels",  value: wheelText,                                                                                alert: false},
    ];
}


// --------------------------------------------------------------------------------
// Stream Column
// --------------------------------------------------------------------------------
// Rating, frame rates, image age, and Buddy's capture time, frame size, send queue, and drops
export function streamRows(
    robotState : RobotState | null,     // Buddy's newest state (its camera counters)
    arrivals   : ImageArrivals,         // Images arriving on this page
    image      : ShownImage | null,     // Newest image (its size and age)
    rating     : StreamRating | null,   // How well the stream is keeping up
): ReadoutRow[] {
    const video = robotState?.video;
    const queue = video?.queue_bytes;
    return [
        {label: "Stream",   value: formatValue(rating),                                                               alert: (rating === "overloaded")},
        {label: "Asked",    value: `${formatValue(video?.requested_fps)} fps`,                                        alert: false                    },
        {label: "Arriving", value: `${oneDecimal(arrivals.fps)} fps`,                                                 alert: false                    },
        {label: "Delay",    value: ((image !== null) && (image.delayMs !== null)) ? `≈ ${Math.round(image.delayMs)} ms` : "—", alert: false},
        {label: "Capture",  value: `${oneDecimal(video?.capture_ms)} ms`,                                             alert: false                    },
        {label: "Frame",    value: (image !== null) ? `${image.header.width}×${image.header.height}` : "—",           alert: false                    },
        {label: "Size",     value: `${oneDecimal(video?.frame_kb)} KB`,                                               alert: false                    },
        {label: "Data",     value: `${(arrivals.kbPerSec !== null) ? Math.round(arrivals.kbPerSec) : "—"} KB/s`,      alert: false                    },
        {label: "Queue",    value: `${(queue !== undefined) ? Math.round(queue / BYTES_PER_KB) : "—"} KB`,            alert: false                    },
        {label: "Dropped",  value: formatValue(video?.frames_dropped),                                                alert: false                    },
        {label: "Sent",     value: formatValue(video?.frames_sent),                                                   alert: false                    },
    ];
}

// A measurement to one decimal place (a dash when Buddy has not sent it)
function oneDecimal(value: number | null | undefined): string {
    return ((value === null) || (value === undefined)) ? "—" : value.toFixed(1);
}
