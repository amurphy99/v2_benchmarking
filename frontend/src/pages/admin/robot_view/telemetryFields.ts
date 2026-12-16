/* The readings the robot page picks out of Buddy's telemetry.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/telemetryFields`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Buddy sends every public field of its SDK sensor classes under the SDK's own
names. This file names the few the page shows on their own: the six distance
sensors around the base, the seven ledge sensors, the battery, and the wheel
speeds. The names are `BodySensorData` and `MotorMotionData` fields from
BuddySDK USB 0.0.23, as listed in the robot repository
(`docs/buddy-docs/user-guide/sdk-2.4.4/02-usb.md`).

A distance of 0 means the sensor sees no object; 65535 (ToF) or a negative
value means it is switched off (BuddySDK guide 2.4, pp. 43-44). The readings
here follow the same rules as `WheelSafety` in the robot app, which refuses a
wheel step on them, with one exception: the page ignores the ledge sensors in
`LEDGE_SENSORS_IGNORED` when it warns, though they are still read and shown,
while the robot app still counts them. The SDK's "left" ToF aims at Buddy's
right side and its "right" ToF at Buddy's left.

Each distance sensor also carries where it sits on the base, which way it
looks, and how wide it sees, for the area map (`AreaMap`). Angles are clockwise
from straight ahead, so a negative angle is on Buddy's left. Only the order of
the front sensors and the way the side ToFs cross come from the guide's photo
(p. 43); the angles and widths are guesses until the base is measured.

NOTE: None of these sensors has been checked on the robot yet.

*/
// Distance a ToF sensor reports while it is disabled
const TOF_DISABLED_MM = 65_535;

// Closest an object may be before Buddy refuses a wheel step toward it (`WheelSafety.STOP_DISTANCE_MM` in the robot app)
export const WHEEL_STOP_DISTANCE_MM = 150;

// Ledge sensors on the base (`tof1` to `tof7` in `BodySensorData`)
const LEDGE_SENSOR_COUNT = 7;

// Ledge sensors whose error or alarm never turns a warning red on this page (sensor 3 was in error
// in 96% of the readings on 2026-12-14); they are still read and shown with the others
export const LEDGE_SENSORS_IGNORED = [3];

// Millimeters in a centimeter, for distances shown in centimeters
export const MM_PER_CM = 10;

// Farthest each kind of distance sensor reads (the guide's "theoretical" ranges, pp. 43-44)
const US_RANGE_MM  =   800;
const TOF_RANGE_MM = 1_300;

// How wide each kind of distance sensor sees (guesses: the guide does not say)
const US_WIDTH_DEG  = 40;
const TOF_WIDTH_DEG = 25;


// --------------------------------------------------------------------------------
// Distance Sensors
// --------------------------------------------------------------------------------
// One distance sensor: its name on the page, its SDK fields, and where it sits and looks (estimates)
export type DistanceSensor = {
    label    : string;   // Name on the page
    distance : string;   // SDK field with the distance to the first object it sees
    error    : string;   // SDK field with its error flag
    toward   : string;   // Where what it sees lies, in words ("front-left")
    rimDeg   : number;   // Where it sits on the edge of the base
    aimDeg   : number;   // Which way it looks
    widthDeg : number;   // How wide it sees
    rangeMm  : number;   // Farthest it reads
};

// The five front sensors, in their order across the base from Buddy's left to its right
export const FRONT_SENSORS: DistanceSensor[] = [
    {label: "US-L",  distance: "distanceUSFL",       error: "USLError",       toward: "front-left",  rimDeg: -50, aimDeg: -50, widthDeg: US_WIDTH_DEG,  rangeMm: US_RANGE_MM },
    {label: "ToF-L", distance: "distance1ObjLeft",   error: "leftTofError",   toward: "front-right", rimDeg: -15, aimDeg:  25, widthDeg: TOF_WIDTH_DEG, rangeMm: TOF_RANGE_MM},
    {label: "ToF-C", distance: "distance1ObjCenter", error: "centerTofError", toward: "ahead",       rimDeg:   0, aimDeg:   0, widthDeg: TOF_WIDTH_DEG, rangeMm: TOF_RANGE_MM},
    {label: "ToF-R", distance: "distance1ObjRight",  error: "rightTofError",  toward: "front-left",  rimDeg:  15, aimDeg: -25, widthDeg: TOF_WIDTH_DEG, rangeMm: TOF_RANGE_MM},
    {label: "US-R",  distance: "distanceUSFR",       error: "USRError",       toward: "front-right", rimDeg:  50, aimDeg:  50, widthDeg: US_WIDTH_DEG,  rangeMm: US_RANGE_MM },
];

// The one sensor facing backward
export const BACK_SENSOR: DistanceSensor = {label: "Back", distance: "distance1ObjBack", error: "backTofError", toward: "behind", rimDeg: 180, aimDeg: 180, widthDeg: TOF_WIDTH_DEG, rangeMm: TOF_RANGE_MM};

// What one distance sensor reports (`close` is nearer than Buddy allows a wheel step toward)
export type DistanceReading =
    | {kind: "missing"                           }   // No body reading yet, or the field is not in it
    | {kind: "error"                             }   // The sensor's error flag is set
    | {kind: "off"                               }   // The sensor is switched off
    | {kind: "clear"                             }   // It sees no object
    | {kind: "object"; mm: number; close: boolean};

// Read one distance sensor from the newest body reading
export function readDistance(body: Record<string, unknown> | undefined, sensor: DistanceSensor): DistanceReading {
    const distance: unknown = body?.[sensor.distance];
    if (typeof distance !== "number")                     return {kind: "missing"};
    if (body?.[sensor.error] === true)                    return {kind: "error"  };
    if ((distance < 0) || (distance === TOF_DISABLED_MM)) return {kind: "off"    };
    if (distance === 0)                                   return {kind: "clear"  };
    return {kind: "object", mm: distance, close: distance < WHEEL_STOP_DISTANCE_MM};
}

// A distance reading in a few characters
export function distanceText(reading: DistanceReading): string {
    switch (reading.kind) {
        case "missing" : return "—";
        case "error"   : return "error";
        case "off"     : return "off";
        case "clear"   : return "clear";
        case "object"  : return `${reading.mm}`;
    }
}

// Whether a reading would make Buddy refuse a wheel step toward that sensor
export function blocksWheels(reading: DistanceReading): boolean {
    return (reading.kind === "error") || (reading.kind === "off") || ((reading.kind === "object") && reading.close);
}


// --------------------------------------------------------------------------------
// Ledge Sensors, Battery, and Wheels
// --------------------------------------------------------------------------------
// What one ledge sensor reports
export type LedgeReading = "missing" | "error" | "alarm" | "quiet";

// Read the seven ledge sensors, in sensor order
export function readLedges(body: Record<string, unknown> | undefined): LedgeReading[] {
    return Array.from({length: LEDGE_SENSOR_COUNT}, (_: unknown, index: number): LedgeReading => {
        const alarm: unknown = body?.[`tof${index + 1}Alarm`];
        if (typeof alarm !== "boolean")               return "missing";
        if (body?.[`tof${index + 1}Error`] === true) return "error";
        return alarm ? "alarm" : "quiet";
    });
}

// One numeric field of a reading (null when the reading or the field is missing)
export function readNumber(values: Record<string, unknown> | undefined, field: string): number | null {
    const value: unknown = values?.[field];
    return (typeof value === "number") ? value : null;
}
