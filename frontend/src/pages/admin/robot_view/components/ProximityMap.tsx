/* Top-down view of what the distance sensors around Buddy's base report.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/ProximityMap`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
The five front sensors sit in a row above a box standing for Buddy, in their
order across the base, and the one back sensor sits below it. A reading that
would make Buddy refuse a wheel step toward that sensor is shown in red: an
error, a sensor that is switched off, or an object nearer than the stop
distance (`telemetryFields`).

*/
import type { ReactElement } from "react";

// From this project
import type { DistanceReading, DistanceSensor                                                            } from "../telemetryFields";
import      { BACK_SENSOR, FRONT_SENSORS, WHEEL_STOP_DISTANCE_MM, blocksWheels, distanceText, readDistance } from "../telemetryFields";


// ================================================================================
// Proximity Map
// ================================================================================
// Each distance sensor's reading, placed where the sensor is on the base
export default function ProximityMap({body}: {
    body : Record<string, unknown> | undefined;   // Newest body reading's fields (undefined before the first)
}): ReactElement {
    // One sensor: its name over its reading, red when it would block a wheel step
    const cell = (sensor: DistanceSensor): ReactElement => {
        const reading: DistanceReading = readDistance(body, sensor);
        const tone = blocksWheels(reading) ? "text-status-error font-semibold" : ((reading.kind === "object") ? "text-admin-text font-semibold" : "text-admin-subtext");
        return (
            <div key={sensor.label} className="min-w-0 text-center">
                <div className="text-[10px] uppercase tracking-wide text-admin-subtext">{sensor.label}</div>
                <div className={`font-mono text-sm tabular-nums ${tone}`}>{distanceText(reading)}</div>
            </div>
        );
    };

    return (
        <div className="rounded-lg border border-admin-border bg-admin-muted2 px-2 py-2">
            {/* Front sensors, from Buddy's left to its right */}
            <div className="text-center text-[10px] font-semibold uppercase tracking-wide text-admin-subtext">Front distances (mm)</div>
            <div className="mt-1 grid grid-cols-5 gap-1">{FRONT_SENSORS.map(cell)}</div>

            {/* Buddy, facing up, with the back sensor behind it */}
            <div className="mx-auto my-1.5 w-28 rounded-md border border-admin-borderStrong bg-admin-panel py-1 text-center text-xs text-admin-subtext">▲ Buddy</div>
            <div className="mx-auto w-24">{cell(BACK_SENSOR)}</div>

            {/* How to read it */}
            <p className="m-0 mt-1.5 text-center text-[10px] leading-snug text-admin-subtext">
                Red blocks a wheel step (under {WHEEL_STOP_DISTANCE_MM} mm, off, or in error). ToF-L aims at Buddy's right, ToF-R at its left.
            </p>
        </div>
    );
}
