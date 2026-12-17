/* Top-down map of what Buddy's distance and ledge sensors report around it.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/AreaMap`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Display only. The circle is 2 m of floor seen from above and drawn to scale,
with Buddy in the middle as a solid circle 35 cm across, its front up, so its
left is on the left as in the camera image. Each square is 25 cm, and the dashed
ring is the stop distance from the edge of the base. Each distance sensor's view
is a faint wedge from where it sits. An object it sees is an arc across the
wedge at the distance it reads, since a sensor tells how far an object is, not
where in its view. An object close to its sensor gets a wider arc than the
sensor sees, so that it stays visible. The arc is red inside the stop distance,
where Buddy refuses a wheel step toward it. A sensor that reports an error or is
switched off is a red cross where it sits. Under the map, a line names the
nearest object and the sensor that sees it, and the seven ledge sensors stand in
a row of numbered dots (`LedgeDots`), since where each sits on the base is not
known yet.

The way Buddy came is a line behind it (`drivenPath`). Buddy stays in the middle
with its front up, so the line turns and slides as Buddy drives.

NOTE: Where each distance sensor sits, which way it looks, and how wide it sees
      (`telemetryFields`), are estimates.

*/
import type { ReactElement } from "react";

// From this project
import type { DrivenPath, FloorPoint                                                                              } from "../drivenPath";
import      { fromBuddy                                                                                           } from "../drivenPath";
import type { DistanceReading, DistanceSensor                                                                     } from "../telemetryFields";
import      { BACK_SENSOR, FRONT_SENSORS, MM_PER_CM, WHEEL_STOP_DISTANCE_MM, distanceText, readDistance, readLedges } from "../telemetryFields";
import        LedgeDots                                                                                             from "./LedgeDots";

// Buddy's base, 35 cm across (the manufacturer's specifications: 560 × 350 × 350 mm)
const BUDDY_BASE_RADIUS_MM = 175;

// The floor shown: a circle this far from Buddy's center, in squares this size
const AREA_MAP_REACH_MM  = 1_000;
const AREA_MAP_SQUARE_MM =   250;

// Millimeters in a meter (positions come in meters)
const MM_PER_M = 1_000;

// Drawing size of the circle, and the scale it gives
const AREA_MAP_SIZE_PX   = 160;
const AREA_MAP_PX_PER_MM = AREA_MAP_SIZE_PX / (2 * AREA_MAP_REACH_MM);

// Buddy's front arrow: how far its tip and its two back corners are from Buddy's center
const FRONT_MARK_TIP_MM     = 120;
const FRONT_MARK_CORNER_MM  = 100;
const FRONT_MARK_CORNER_DEG = 140;

// Shortest arc drawn for an object, and the most it may widen to that length (either side of its aim)
const OBJECT_MIN_ARC_PX   = 12;
const OBJECT_MAX_HALF_DEG = 90;

// Half the width of the cross on a faulty sensor
const FAULT_CROSS_PX = 3;

// How wide the line of the way Buddy came is
const PATH_LINE_PX = 2;

// Colors on a white panel and on the black camera panel
const AREA_MAP_TONES = {
    light : {box: "border-admin-border bg-admin-muted2", grid: "stroke-admin-subtext/15", stop: "stroke-status-error/40", view: "fill-admin-accent/10", path: "stroke-admin-accent", object: "stroke-admin-text", alarm: "stroke-status-error", buddy: "fill-admin-text", front: "fill-white", main: "text-admin-text", alert: "text-status-error", detail: "text-admin-subtext"},
    dark  : {box: "border-white/15 bg-white/5",          grid: "stroke-white/10",         stop: "stroke-red-400/50",      view: "fill-blue-400/15",     path: "stroke-blue-400",     object: "stroke-white",      alarm: "stroke-red-400",      buddy: "fill-zinc-100",   front: "fill-black", main: "text-white",      alert: "text-red-400",      detail: "text-white/50"     },
} as const;


// --------------------------------------------------------------------------------
// Geometry
// --------------------------------------------------------------------------------
// A point in the box, in px from its top-left corner
type Point = {x: number; y: number};

// One distance sensor, its newest reading, and where it sits in the box
type SensorView = {sensor: DistanceSensor; reading: DistanceReading; at: Point};

// Move `mm` from a point, at `deg` clockwise from straight ahead (straight ahead is up)
function towards(from: Point, deg: number, mm: number): Point {
    const rad = deg * Math.PI / 180;
    return {x: from.x + (Math.sin(rad) * mm * AREA_MAP_PX_PER_MM), y: from.y - (Math.cos(rad) * mm * AREA_MAP_PX_PER_MM)};
}

// An arc `mm` from a sensor, `halfDeg` either side of its aim (path points, left end first)
function arcAcross(sensor: DistanceSensor, at: Point, mm: number, halfDeg: number): string {
    const left   = towards(at, sensor.aimDeg - halfDeg, mm);
    const right  = towards(at, sensor.aimDeg + halfDeg, mm);
    const radius = mm * AREA_MAP_PX_PER_MM;
    return `${left.x} ${left.y} A ${radius} ${radius} 0 0 1 ${right.x} ${right.y}`;
}

// A spot on the floor in the box, with Buddy in the middle and its front up
function inBox(path: DrivenPath, point: FloorPoint): string {
    const {aheadM, leftM} = fromBuddy(path.now, point);
    return `${CENTER.x - (leftM * MM_PER_M * AREA_MAP_PX_PER_MM)},${CENTER.y - (aheadM * MM_PER_M * AREA_MAP_PX_PER_MM)}`;
}

// How far an object's arc runs either side of its aim (wider than its sensor sees, when too short)
function objectHalfDeg(sensor: DistanceSensor, mm: number): number {
    const minHalfDeg = (OBJECT_MIN_ARC_PX / 2) / (mm * AREA_MAP_PX_PER_MM) * 180 / Math.PI;
    return Math.min(OBJECT_MAX_HALF_DEG, Math.max(sensor.widthDeg / 2, minHalfDeg));
}

// Buddy's center, its radius, and the stop distance around it, in the box
const CENTER: Point = {x: AREA_MAP_SIZE_PX / 2, y: AREA_MAP_SIZE_PX / 2};
const BUDDY_PX      = BUDDY_BASE_RADIUS_MM * AREA_MAP_PX_PER_MM;
const STOP_RING_PX  = (BUDDY_BASE_RADIUS_MM + WHEEL_STOP_DISTANCE_MM) * AREA_MAP_PX_PER_MM;

// The arrow on Buddy, pointing at its front
const FRONT_MARK_POINTS = [
    towards(CENTER, 0,                      FRONT_MARK_TIP_MM   ),
    towards(CENTER, -FRONT_MARK_CORNER_DEG, FRONT_MARK_CORNER_MM),
    towards(CENTER,  FRONT_MARK_CORNER_DEG, FRONT_MARK_CORNER_MM),
].map((point: Point): string => `${point.x},${point.y}`).join(" ");

// Where the grid's lines run across the drawing, in px (the round border clips them)
const SQUARES_EACH_WAY = AREA_MAP_REACH_MM / AREA_MAP_SQUARE_MM;
const GRID_LINES_PX    = Array.from({length: (2 * SQUARES_EACH_WAY) - 1}, (_: unknown, index: number): number => (index + 1) * AREA_MAP_SQUARE_MM * AREA_MAP_PX_PER_MM);


// ================================================================================
// Area Map
// ================================================================================
// Draw the floor around Buddy with what its sensors see, and name the nearest object
export default function AreaMap({body, path, tone}: {
    body : Record<string, unknown> | undefined;   // Newest body reading's fields (undefined before the first)
    path : DrivenPath | null;                     // Where Buddy is and the way it came (null when it does not say)
    tone : "light" | "dark";                      // Light on a white panel, dark on the black camera panel
}): ReactElement {
    const colors = AREA_MAP_TONES[tone];

    // Each distance sensor's reading and where it sits
    const views = [...FRONT_SENSORS, BACK_SENSOR].map((sensor: DistanceSensor): SensorView => ({sensor, reading: readDistance(body, sensor), at: towards(CENTER, sensor.rimDeg, BUDDY_BASE_RADIUS_MM)}));

    // The nearest object any sensor sees (null when none sees one)
    let nearest: {sensor: DistanceSensor; mm: number; close: boolean} | null = null;
    for (const {sensor, reading} of views) {
        if ((reading.kind === "object") && ((nearest === null) || (reading.mm < nearest.mm))) nearest = {sensor, mm: reading.mm, close: reading.close};
    }

    // The line under the map: the nearest object in words and its sensor, or that none is seen
    const close  = (nearest !== null) && nearest.close;
    const main   = (nearest !== null) ? `${Math.floor(nearest.mm / MM_PER_CM)} cm ${nearest.sensor.toward}` : ((body !== undefined) ? "Nothing seen" : "—");
    const detail = (nearest !== null) ? nearest.sensor.label : "";

    return (
        <div className="flex shrink-0 flex-col items-center gap-1" style={{width: AREA_MAP_SIZE_PX}} title="Buddy seen from above, front up, with what its sensors report. Each square is 25 cm, the dashed ring is the stop distance, and the line is the way Buddy came. Where each sensor sits and looks is an estimate.">
            {/* The floor around Buddy, to scale */}
            <div className={`overflow-hidden rounded-full border ${colors.box}`} style={{width: AREA_MAP_SIZE_PX, height: AREA_MAP_SIZE_PX}}>
                <svg viewBox={`0 0 ${AREA_MAP_SIZE_PX} ${AREA_MAP_SIZE_PX}`} className="block h-full w-full">
                    {/* Grid squares, and the stop distance around the base */}
                    {GRID_LINES_PX.map((px: number): ReactElement => (
                        <g key={px} className={colors.grid}>
                            <line x1={px} y1={0}  x2={px}               y2={AREA_MAP_SIZE_PX} />
                            <line x1={0}  y1={px} x2={AREA_MAP_SIZE_PX} y2={px}               />
                        </g>
                    ))}
                    <circle cx={CENTER.x} cy={CENTER.y} r={STOP_RING_PX} fill="none" strokeDasharray="3 3" className={colors.stop} />

                    {/* What each sensor sees: its view out to the object or its range, then the object */}
                    {views.map(({sensor, reading, at}: SensorView): ReactElement | null => {
                        if ((reading.kind !== "clear") && (reading.kind !== "object")) return null;
                        const reachMm = (reading.kind === "object") ? reading.mm : sensor.rangeMm;
                        return (
                            <g key={sensor.label}>
                                <title>{`${sensor.label}: ${distanceText(reading)}${(reading.kind === "object") ? " mm" : ""}`}</title>
                                <path d={`M ${at.x} ${at.y} L ${arcAcross(sensor, at, reachMm, sensor.widthDeg / 2)} Z`} className={colors.view} />
                                {(reading.kind === "object") ? <path d={`M ${arcAcross(sensor, at, reading.mm, objectHalfDeg(sensor, reading.mm))}`} fill="none" strokeWidth={3} strokeLinecap="round" className={reading.close ? colors.alarm : colors.object} /> : null}
                            </g>
                        );
                    })}

                    {/* The way Buddy came, up to where it stands */}
                    {(path !== null) ? <polyline points={[...path.points, path.now].map((point: FloorPoint): string => inBox(path, point)).join(" ")} fill="none" strokeWidth={PATH_LINE_PX} strokeLinecap="round" strokeLinejoin="round" className={colors.path} /> : null}

                    {/* Buddy, solid, with its front marked */}
                    <circle cx={CENTER.x} cy={CENTER.y} r={BUDDY_PX} className={colors.buddy} />
                    <polygon points={FRONT_MARK_POINTS} className={colors.front} />

                    {/* A cross on each sensor that reports an error or is switched off */}
                    {views.filter(({reading}: SensorView): boolean => (reading.kind === "error") || (reading.kind === "off")).map(({sensor, reading, at}: SensorView): ReactElement => (
                        <g key={sensor.label} strokeWidth={2} strokeLinecap="round" className={colors.alarm}>
                            <title>{`${sensor.label}: ${distanceText(reading)}`}</title>
                            <line x1={at.x - FAULT_CROSS_PX} y1={at.y - FAULT_CROSS_PX} x2={at.x + FAULT_CROSS_PX} y2={at.y + FAULT_CROSS_PX} />
                            <line x1={at.x - FAULT_CROSS_PX} y1={at.y + FAULT_CROSS_PX} x2={at.x + FAULT_CROSS_PX} y2={at.y - FAULT_CROSS_PX} />
                        </g>
                    ))}
                </svg>
            </div>

            {/* The nearest object and the sensor that sees it */}
            <div className="flex items-baseline gap-2 whitespace-nowrap tabular-nums">
                <span className={`text-[12px] font-semibold ${close ? colors.alert : colors.main}`}>{main}</span>
                {(detail !== "") ? <span className={`text-[11px] ${colors.detail}`}>{detail}</span> : null}
            </div>

            {/* The ledge sensors, in sensor order */}
            <div className="flex items-center gap-1.5" title="Ledge sensors in sensor order. Green: quiet. Red: alarm. Amber: sensor error. Hollow: not reported. A dimmed dot is ignored by the page's warnings.">
                <span className={`text-[9px] font-semibold uppercase tracking-wider ${colors.detail}`}>Ledge</span>
                <LedgeDots ledges={readLedges(body)} tone={tone} />
            </div>
        </div>
    );
}
