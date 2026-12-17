/* Map of the room the vision program builds while Buddy drives around.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/RoomMap`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Seen from above and drawn to scale, with the way Buddy faced when its app started
pointing up. The program sends the whole map every second: the floor and the
edges as a small image of 10 cm squares, the objects it has placed, and the path.
Buddy itself is drawn from the newest camera image, so it moves between two maps.
The drawing fits whatever has been mapped so far. It is redrawn only for a new
map or when Buddy moves, not for every camera image.

The floor and the edges come from the Surfaces layer, and the objects from the
Objects layer, so the map says when one of them is off and that part is not
growing.

*/
import type { ReactElement } from "react";
import      { memo         } from "react";

// From this project
import type { DrivenPath                                             } from "../drivenPath";
import type { PlacedObject, RoomMapData, VisionCommand, VisionStatus } from "../mediaFrames";
import type { VisionState, VisionStore                               } from "../visionStore";
import      { layerOn, useVision                                     } from "../visionStore";

// Least floor shown, and the space left around what is mapped
const LEAST_WIDE_M = 6;
const LEAST_TALL_M = 4;
const MARGIN_M     = 0.5;

// How far the squares go on past the fitted part, as a share of its height (the panel is wider than most rooms)
const SQUARES_PAST_SHARE = 2;

// Buddy's base, 35 cm across, and the arrow on it (points in meters, its front up)
const BUDDY_RADIUS_M = 0.175;
const FRONT_MARK     = "0,-0.12 -0.07,0.08 0.07,0.08";

// Sizes as a share of the drawing's height, so that they look the same at every scale
const LINE_SHARE = 0.006;
const DOT_SHARE  = 0.012;
const NAME_SHARE = 0.04;

// What the colors mean (the program draws the first two)
const LEGEND: [string, string][] = [["Open floor", "bg-green-500/45"], ["Edge", "bg-slate-900"], ["Path", "bg-admin-accent"], ["Object", "bg-orange-500"]];


// ================================================================================
// Room Map
// ================================================================================
// The map, what it needs to keep growing, and the button that clears it
export default memo(function RoomMap({vision, path, onCommand}: {
    vision    : VisionStore;                        // What the vision program last sent
    path      : DrivenPath | null;                  // Where Buddy is now (null when it does not say)
    onCommand : (command: VisionCommand) => void;   // Send the program a command
}): ReactElement {
    const status = useVision(vision, (state: VisionState): VisionStatus | null => state.status);
    const map    = useVision(vision, (state: VisionState): RoomMapData  | null => state.map);

    // What is missing for the map to grow (null when nothing is)
    let missing: string | null = null;
    if      (status === null)              missing = "The vision program is not running, so there is no map.";
    else if (path === null)                missing = "Buddy has not said where it is. Its position comes with the camera images, from a robot build of December 16, 2026 or later.";
    else if (!layerOn(status, "surfaces")) missing = "Surfaces is off, so the floor and the edges are not growing.";
    else if (!layerOn(status, "objects"))  missing = "Objects is off, so no objects are added.";

    return (
        <section className="flex flex-col rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden">
            {/* Title, the colors, and Start over */}
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-admin-border bg-admin-muted px-3 py-1.5">
                <div className="text-sm font-semibold text-admin-text">Room Map</div>
                <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-xs text-admin-subtext">
                    {LEGEND.map(([name, color]: [string, string]): ReactElement => <span key={name} className="flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-sm ${color}`} />{name}</span>)}
                    <span>Each square is 1 m</span>
                    <button type="button" className="rounded-lg! border! border-admin-border! bg-admin-panel px-2.5 py-0.5 text-admin-text hover:bg-admin-muted2 disabled:opacity-50 disabled:cursor-not-allowed" disabled={map === null} title="Clear the map for everyone watching, and begin again from where Buddy is. Do this after someone has picked Buddy up, or when the map has become crooked." onClick={(): void => onCommand({name: "clear_room_map", data: null})}>
                        Start over
                    </button>
                </div>
            </header>

            {(missing !== null) ? <p className="m-0 border-b border-admin-border bg-admin-muted2 px-4 py-1.5 text-xs text-admin-subtext">{missing}</p> : null}
            <div className="h-[460px] bg-admin-panel">{((map !== null) && (path !== null)) ? <MapDrawing map={map} path={path} /> : null}</div>
        </section>
    );
});


// --------------------------------------------------------------------------------
// Map Drawing
// --------------------------------------------------------------------------------
// The floor seen from above, in meters: ahead is up, and Buddy's left is on the left
function MapDrawing({map, path}: {
    map  : RoomMapData;
    path : DrivenPath;
}): ReactElement {
    // 1) Fit the image, the path, and Buddy, with at least a small room's worth of floor
    const acrosses = [-map.left_m, map.wide_m - map.left_m, -path.now.y_m, ...map.path.map(([, y]: [number, number]): number => -y)];
    const downs    = [-map.top_m,  map.tall_m - map.top_m,  -path.now.x_m, ...map.path.map(([x]: [number, number]): number => -x)];
    const [left, right, top, bottom] = [Math.min(...acrosses), Math.max(...acrosses), Math.min(...downs), Math.max(...downs)];
    const wide = Math.max(LEAST_WIDE_M, right - left + (2 * MARGIN_M));
    const tall = Math.max(LEAST_TALL_M, bottom - top + (2 * MARGIN_M));
    const x0   = ((left + right) - wide) / 2;
    const y0   = ((top + bottom) - tall) / 2;

    // 2) Lines a meter apart, from where the app started, out to the panel's sides
    const gridX0   = Math.floor(x0 - (tall * SQUARES_PAST_SHARE));
    const gridWide = Math.ceil(wide + (2 * tall * SQUARES_PAST_SHARE));
    const columns  = Array.from({length: gridWide + 1                             }, (_: unknown, index: number): number => gridX0 + index       );
    const rows     = Array.from({length: Math.floor(y0 + tall) - Math.ceil(y0) + 1}, (_: unknown, index: number): number => Math.ceil(y0) + index);

    return (
        <svg viewBox={`${x0} ${y0} ${wide} ${tall}`} className="no-transition block h-full w-full">
            <g className="stroke-admin-border" strokeWidth={tall * LINE_SHARE / 3}>
                {columns.map((x: number): ReactElement => <line key={`x${x}`} x1={x} y1={y0} x2={x} y2={y0 + tall} />)}
                {rows   .map((y: number): ReactElement => <line key={`y${y}`} x1={gridX0} y1={y} x2={gridX0 + gridWide} y2={y} />)}
            </g>

            {/* Floor and edges, then the path up to where Buddy is */}
            <image href={`data:image/png;base64,${map.png}`} x={-map.left_m} y={-map.top_m} width={map.wide_m} height={map.tall_m} preserveAspectRatio="none" style={{imageRendering: "pixelated"}} />
            <polyline points={[...map.path.map(([x, y]: [number, number]): string => `${-y},${-x}`), `${-path.now.y_m},${-path.now.x_m}`].join(" ")} fill="none" strokeWidth={tall * LINE_SHARE} strokeLinecap="round" strokeLinejoin="round" className="stroke-admin-accent" />

            {/* Objects, by name */}
            {map.objects.map(({name, x_m, y_m}: PlacedObject, index: number): ReactElement => (
                <g key={index}>
                    <circle cx={-y_m} cy={-x_m} r={tall * DOT_SHARE} className="fill-orange-500" />
                    <text x={-y_m + (tall * DOT_SHARE * 1.5)} y={-x_m + (tall * NAME_SHARE / 3)} fontSize={tall * NAME_SHARE} strokeWidth={tall * NAME_SHARE / 5} paintOrder="stroke" textRendering="geometricPrecision" className="fill-admin-text stroke-white font-semibold">{name}</text>
                </g>
            ))}

            {/* Buddy, turned the way it faces (a turn to the left is counterclockwise) */}
            <g transform={`translate(${-path.now.y_m} ${-path.now.x_m}) rotate(${-path.now.heading_deg})`}>
                <circle r={BUDDY_RADIUS_M} className="fill-admin-text" />
                <polygon points={FRONT_MARK} className="fill-white" />
            </g>
        </svg>
    );
}
