/* Buddy's sensor readings: the key ones on top, then every field by source.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/TelemetryPanel`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
The top of the panel picks out what matters for moving Buddy and for checking
its sensors: the distances around the base, the seven ledge sensors, the
battery, the wheel speeds, and the head motors' angles (`telemetryFields`).
Below, each sensor source opens into a table of every field Buddy sent, under
the SDK's names. A closed source draws no rows, so only an open one is redrawn
as readings arrive.

Buddy resends a source's last reading until the sensor reports again, so the
age shown is the time since that source's `seq` last changed. A missing value
shows as a dash, never as zero.

*/
import type { ReactElement   } from "react";
import      { memo, useState } from "react";

// From this project
import      { useNow                 } from "@/hooks/useNow";
import      { Pill                   } from "@/pages/admin/components/ui/Pill";
import      { formatValue            } from "../mediaFrames";
import type { LedgeReading           } from "../telemetryFields";
import      { readLedges, readNumber } from "../telemetryFields";
import type { SourceTelemetry        } from "../useMediaViewer";
import        ProximityMap             from "./ProximityMap";

// How often the reading-age labels refresh
const SAMPLE_AGE_TICK_MS = 1_000;

// Time without a new reading after which a source is marked stale
const SAMPLE_STALE_MS = 2_000;

// Dot color for each ledge sensor state
const LEDGE_DOT: Record<LedgeReading, string> = {
    missing : "border border-admin-borderStrong bg-transparent",
    quiet   : "bg-status-live",
    alarm   : "bg-status-error",
    error   : "bg-status-paused",
};


// ================================================================================
// Telemetry Panel
// ================================================================================
// Key readings, then one collapsible table per sensor source
export default memo(function TelemetryPanel({telemetry}: {
    telemetry : Record<string, SourceTelemetry>;   // Newest reading per source
}): ReactElement {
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

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <section className="h-full min-h-0 flex flex-col rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden">
            <header className="shrink-0 px-3 py-2 border-b border-admin-border bg-admin-muted text-sm font-semibold text-admin-text">Telemetry</header>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-3">
                {(sources.length === 0) ? <p className="m-0 text-sm text-admin-subtext">No telemetry yet. It starts with the robot's camera.</p> : null}

                {/* -------------------------------------------------------------------------------- */}
                {/* Key Readings */}
                {/* -------------------------------------------------------------------------------- */}
                <ProximityMap body={body} />

                <div>
                    {/* Ledge sensors, in sensor order (where each one sits on the base is not known yet) */}
                    <div className="flex items-center justify-between gap-3 py-0.5 text-xs">
                        <span className="text-admin-subtext" title="Green: quiet. Red: alarm. Amber: sensor error. Hollow: not reported.">Ledge sensors 1–7</span>
                        <span className="flex items-center gap-1.5">
                            {ledges.map((ledge: LedgeReading, index: number): ReactElement => <span key={index} title={`Sensor ${index + 1}: ${ledge}`} className={`h-2.5 w-2.5 rounded-full ${LEDGE_DOT[ledge]}`} />)}
                        </span>
                    </div>

                    {rows.map(([label, value]: [string, string]): ReactElement => (
                        <div key={label} className="flex items-baseline justify-between gap-3 py-0.5 text-xs">
                            <span className="text-admin-subtext">{label}</span>
                            <span className="text-admin-text font-mono text-right">{value}</span>
                        </div>
                    ))}
                </div>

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
            </div>
        </section>
    );
});
