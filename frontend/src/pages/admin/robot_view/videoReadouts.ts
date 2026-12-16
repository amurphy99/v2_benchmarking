/* The readings beside the robot's camera image, and the stream's full numbers.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/videoReadouts`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Each function builds rows from what the viewer socket has sent. Two short
columns sit beside the image, and they hold only what matters while Buddy is
being moved. The left one says what is around Buddy: the nearest object in
front (the closest of the five front sensors), the nearest one behind, and the
ledge sensors. A row carries an alert when its reading would make Buddy refuse
a wheel step, except that an ignored ledge sensor (`LEDGE_SENSORS_IGNORED`) is
named in its row without turning it red. The right one says how the picture is
doing: the frame rate arriving here, the video delay, the input latency, and
the battery.

The rest of the stream's numbers (what was asked for, where Buddy spends its
time, its send queue and counters) are built here too, for the Telemetry tab.
A value Buddy has not sent shows as a dash.

*/
// From this project
import      { formatMs                                                     } from "@/pages/common/debug/useChatTimings";
import type { RobotState                                                   } from "./mediaFrames";
import      { formatValue                                                  } from "./mediaFrames";
import type { DistanceReading, DistanceSensor, LedgeReading                } from "./telemetryFields";
import      { BACK_SENSOR, FRONT_SENSORS, LEDGE_SENSORS_IGNORED, MM_PER_CM } from "./telemetryFields";
import      { WHEEL_STOP_DISTANCE_MM, readDistance, readLedges, readNumber } from "./telemetryFields";
import type { ImageArrivals, PageLatency, SourceTelemetry                  } from "./useMediaViewer";

// Bytes in a kilobyte, for the send queue
const BYTES_PER_KB = 1_024;

// One row beside the image: a short label, its value, and why it needs attention
export type ReadoutRow = {
    label : string;
    value : string;
    alert : string | null;   // Why this reading stops a wheel step (the row is then drawn in red), else null
};


// --------------------------------------------------------------------------------
// Around Buddy
// --------------------------------------------------------------------------------
// The nearest object in front and behind, and the ledge sensors
export function aroundRows(telemetry: Record<string, SourceTelemetry>): ReadoutRow[] {
    const body: Record<string, unknown> | undefined = telemetry["body"]?.sample.values;

    // The ledge sensors in one row: "ok", or which are flagged (an ignored one never turns it red)
    const ledges   = readLedges(body);
    const flagged  = ledges.map((ledge: LedgeReading, index: number): string => ((ledge === "alarm") || (ledge === "error")) ? `${ledge} ${index + 1}` : "").filter((text: string): boolean => text !== "");
    const alerting = ledges.some((ledge: LedgeReading, index: number): boolean => ((ledge === "alarm") || (ledge === "error")) && !LEDGE_SENSORS_IGNORED.includes(index + 1));
    const reported = ledges.some((ledge: LedgeReading): boolean => ledge !== "missing");
    return [
        distanceRow("Front", FRONT_SENSORS.map((sensor: DistanceSensor): DistanceReading => readDistance(body, sensor))),
        distanceRow("Back",  [readDistance(body, BACK_SENSOR)]),
        {label: "Ledge", value: !reported ? "—" : ((flagged.length > 0) ? flagged.join(", ") : "ok"), alert: alerting ? "blocks every wheel step" : null},
    ];
}

// One side's row from its sensors: the nearest object, and why Buddy would refuse a step that way
function distanceRow(label: string, readings: DistanceReading[]): ReadoutRow {
    // Nearest object any of the sensors sees (null when none sees one)
    const distances = readings.flatMap((reading: DistanceReading): number[] => (reading.kind === "object") ? [reading.mm] : []);
    const nearest   = (distances.length > 0) ? Math.min(...distances) : null;
    const kinds     = readings.map((reading: DistanceReading): string => reading.kind);

    // The distance when there is one, else what the sensors say
    let value: string;
    if      (nearest !== null)        value = `${Math.floor(nearest / MM_PER_CM)} cm`;
    else if (kinds.includes("error")) value = "error";
    else if (kinds.includes("off"))   value = "off";
    else if (kinds.includes("clear")) value = "clear";
    else                              value = "—";

    // Why Buddy would refuse a step that way (the checks `WheelSafety` makes in the robot app)
    let alert: string | null;
    if      ((nearest !== null) && (nearest < WHEEL_STOP_DISTANCE_MM)) alert = `blocked: closer than ${WHEEL_STOP_DISTANCE_MM / MM_PER_CM} cm`;
    else if (kinds.includes("error"))                                  alert = "blocked: a sensor reports an error";
    else if (kinds.includes("off"))                                    alert = "blocked: a sensor is switched off";
    else                                                               alert = null;
    return {label, value, alert};
}


// --------------------------------------------------------------------------------
// Stream
// --------------------------------------------------------------------------------
// The frame rate arriving, the video delay, the input latency, and the battery
export function streamRows(arrivals: ImageArrivals, latency: PageLatency, telemetry: Record<string, SourceTelemetry>): ReadoutRow[] {
    const battery = readNumber(telemetry["body"]?.sample.values, "batteryLevel");
    return [
        {label: "FPS",           value: oneDecimal(arrivals.fps),                              alert: null},
        {label: "Video delay",   value: formatMs(latency.video.recent),                        alert: null},
        {label: "Input latency", value: formatMs(latency.input.recent),                        alert: null},
        {label: "Battery",       value: (battery !== null) ? `${formatValue(battery)}%` : "—", alert: null},
    ];
}

// Every stream number, for the Telemetry tab: the rates, and where Buddy spends its time
export function streamDetailRows(robotState: RobotState | null, arrivals: ImageArrivals): [string, string][] {
    const video = robotState?.video;
    const queue = video?.queue_bytes;
    return [
        ["Asked",    `${formatValue(video?.requested_fps)} fps`                                                                           ],
        ["Arriving", `${oneDecimal(arrivals.fps)} fps`                                                                                    ],
        ["Capture",  `${oneDecimal(video?.capture_ms)} ms`                                                                                ],
        ["Frame",    ((video !== undefined) && (video.width !== null) && (video.height !== null)) ? `${video.width}×${video.height}` : "—"],
        ["Size",     `${oneDecimal(video?.frame_kb)} KB`                                                                                  ],
        ["Data",     `${(arrivals.kbPerSec !== null) ? Math.round(arrivals.kbPerSec) : "—"} KB/s`                                         ],
        ["Queue",    `${(queue !== undefined) ? Math.round(queue / BYTES_PER_KB) : "—"} KB`                                               ],
        ["Dropped",  formatValue(video?.frames_dropped)                                                                                   ],
        ["Sent",     formatValue(video?.frames_sent)                                                                                      ],
    ];
}

// A measurement to one decimal place (a dash when Buddy has not sent it)
function oneDecimal(value: number | null | undefined): string {
    return ((value === null) || (value === undefined)) ? "—" : value.toFixed(1);
}
