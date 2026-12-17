/* Everything Buddy reports: key readings, the video stream, and every field.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/TelemetryPanel`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
The Telemetry tab under the chat history: the detail behind the few readings
beside the camera image. The top picks out what matters for moving Buddy and
for checking its sensors: the distances around the base, the seven ledge
sensors, the battery, the wheel speeds, the head motors' angles
(`telemetryFields`), and where the wheels say Buddy is (`drivenPath`). Under them are the video stream's numbers
(`videoReadouts`), and how well the vision program keeps up (`VisionRates`).
Below, each sensor source opens into a table of every field Buddy sent, under the
SDK's names. A closed source draws no rows, so only an open one is redrawn as
readings arrive. The folded connection details are last.

The tab's data comes from `TelemetryContext`, which `RobotConsole` fills: the
tab is built by the page, outside the tree `RobotConsole` passes props down.
The stream numbers include the rate images arrive at, so the tab is redrawn
with every image.

Buddy resends a source's last reading until the sensor reports again, so the
age shown is the time since that source's `seq` last changed. A missing value
shows as a dash, never as zero.

*/
import type { ReactElement         } from "react";
import      { useContext, useState } from "react";

// From this project
import      { useNow                 } from "@/hooks/useNow";
import      { Pill                   } from "@/pages/admin/components/ui/Pill";
import      { formatValue            } from "../mediaFrames";
import      { readLedges, readNumber } from "../telemetryFields";
import      { TelemetryContext       } from "../useMediaViewer";
import      { streamDetailRows       } from "../videoReadouts";
import        LedgeDots                from "./LedgeDots";
import        ProximityMap             from "./ProximityMap";
import type { InputModeState         } from "./RobotStatePanel";
import        RobotStatePanel          from "./RobotStatePanel";
import        VisionRates              from "./VisionRates";

// How often the reading-age labels refresh
const SAMPLE_AGE_TICK_MS = 1_000;

// Time without a new reading after which a source is marked stale
const SAMPLE_STALE_MS = 2_000;


// ================================================================================
// Telemetry Panel
// ================================================================================
// Key readings, the video stream, one table per sensor source, and the connection details
export default function TelemetryPanel({inputMode}: {
    inputMode : InputModeState | null;   // From the primary chat socket's control state
}): ReactElement {
    // What the viewer socket has sent
    const {connected, session, robotState, arrivals, path, telemetry, vision} = useContext(TelemetryContext);

    // The clock for reading ages, which sources are open, and the sources in a steady order
    const now                 = useNow(SAMPLE_AGE_TICK_MS);
    const [opened, setOpened] = useState<Record<string, boolean>>({});
    const sources             = Object.keys(telemetry).sort();

    // The sources the key readings come from (each is missing until Buddy has sent it)
    const body  : Record<string, unknown> | undefined = telemetry["body"        ]?.sample.values;
    const motion: Record<string, unknown> | undefined = telemetry["motor_motion"]?.sample.values;
    const head  : Record<string, unknown> | undefined = telemetry["motor_head"  ]?.sample.values;
    const ledges = readLedges(body);

    // --------------------------------------------------------------------------------
    // Key Reading Rows
    // --------------------------------------------------------------------------------
    // Battery, wheel speeds, and the head motors' angles (the SDK's "yes" motor is pitch, its "no" motor yaw)
    const charging = (body?.["chargingState"] === true) ? " (charging)" : "";
    const rows: [string, string][] = [
        ["Battery",                    `${formatValue(readNumber(body, "batteryLevel"))} %${charging}`                                                ],
        ["Wheel speed (left / right)", `${formatValue(readNumber(motion, "leftWheelSpeed"))} / ${formatValue(readNumber(motion, "rightWheelSpeed"))}`],
        ["Head pitch / yaw",           `${formatValue(readNumber(head, "yesPosition"))}° / ${formatValue(readNumber(head, "noPosition"))}°`           ],
    ];

    // Where the wheels say Buddy is, since the app started on it
    if (path !== null) {
        rows.push(["Driven (ahead / left)", `${path.now.x_m.toFixed(2)} m / ${path.now.y_m.toFixed(2)} m`]);
        rows.push(["Turned left",           `${path.now.heading_deg.toFixed(0)}°`                         ]);
    }

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <div className="rounded-xl border border-admin-border bg-admin-panel shadow-sm p-3 space-y-3">
            {(sources.length === 0) ? <p className="m-0 text-sm text-admin-subtext">No telemetry yet. It starts with the robot's camera.</p> : null}

            {/* -------------------------------------------------------------------------------- */}
            {/* Key Readings */}
            {/* -------------------------------------------------------------------------------- */}
            <ProximityMap body={body} />

            <div>
                {/* Ledge sensors, in sensor order (where each one sits on the base is not known yet) */}
                <div className="flex items-center justify-between gap-3 py-0.5 text-xs">
                    <span className="text-admin-subtext" title="Green: quiet. Red: alarm. Amber: sensor error. Hollow: not reported. A dimmed dot is ignored by the page's warnings.">Ledge sensors 1–7</span>
                    <LedgeDots ledges={ledges} tone="light" />
                </div>

                {rows.map(([label, value]: [string, string]): ReactElement => (
                    <div key={label} className="flex items-baseline justify-between gap-3 py-0.5 text-xs">
                        <span className="text-admin-subtext">{label}</span>
                        <span className="text-admin-text font-mono text-right">{value}</span>
                    </div>
                ))}
            </div>

            {/* -------------------------------------------------------------------------------- */}
            {/* Video Stream */}
            {/* -------------------------------------------------------------------------------- */}
            <div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-admin-subtext">Video stream</div>
                <div className="mt-0.5 grid grid-cols-2 gap-x-5">
                    {streamDetailRows(robotState, arrivals).map(([label, value]: [string, string]): ReactElement => (
                        <div key={label} className="flex items-baseline justify-between gap-3 py-0.5 text-xs">
                            <span className="text-admin-subtext">{label}</span>
                            <span className="text-admin-text font-mono text-right">{value}</span>
                        </div>
                    ))}
                </div>
            </div>

            <VisionRates vision={vision} />

            {/* -------------------------------------------------------------------------------- */}
            {/* Every Field, by Source */}
            {/* -------------------------------------------------------------------------------- */}
            {sources.map((source: string): ReactElement => {
                // Time since this source last sent a new reading
                const {sample, changedAt} = telemetry[source];
                const ageMs  = Math.max(0, now - changedAt);
                const fields = Object.entries(sample.values);
                const open   = (opened[source] === true);

                return (
                    <div key={source} className="rounded-lg border border-admin-border overflow-hidden">
                        {/* Source summary (click to show or hide its fields) */}
                        <button type="button" aria-expanded={open} onClick={(): void => setOpened((prev: Record<string, boolean>): Record<string, boolean> => ({...prev, [source]: !open}))} className="w-full flex items-center justify-between gap-2 bg-admin-muted2 px-2.5 py-1.5 text-left">
                            <span className="text-xs font-semibold text-admin-text">{open ? "▾" : "▸"} {source} <span className="font-normal text-admin-subtext">({fields.length} fields)</span></span>
                            <span className="flex items-center gap-1.5">
                                <Pill variant={(ageMs > SAMPLE_STALE_MS) ? "paused" : "live"} dot value={`${(ageMs / 1_000).toFixed(1)} s ago`} />
                                <Pill label="seq" value={sample.seq} />
                            </span>
                        </button>

                        {/* Values, as the SDK reports them */}
                        {open ? (
                            <table className="w-full text-xs">
                                <tbody>
                                    {fields.map(([field, value]: [string, unknown]): ReactElement => (
                                        <tr key={field} className="border-t border-admin-border/60">
                                            <td className="px-2.5 py-0.5 text-admin-subtext font-mono">{field}</td>
                                            <td className="px-2.5 py-0.5 text-admin-text font-mono text-right break-all">{formatValue(value)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        ) : null}
                    </div>
                );
            })}

            {/* -------------------------------------------------------------------------------- */}
            {/* Connection Details */}
            {/* -------------------------------------------------------------------------------- */}
            <RobotStatePanel connected={connected} session={session} robotState={robotState} inputMode={inputMode} />
        </div>
    );
}
