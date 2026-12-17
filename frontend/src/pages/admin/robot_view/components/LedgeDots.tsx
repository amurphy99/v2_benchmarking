/* The seven ledge sensors as numbered dots, colored by what each reports.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/LedgeDots`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
One dot per ledge sensor, in sensor order, with its number inside: green when
quiet, red for an alarm, amber for an error, and hollow before Buddy has
reported it. Where each sensor sits on the base is not known yet, so the dots
stand in a row. A sensor the page ignores when it warns
(`LEDGE_SENSORS_IGNORED`) keeps its color but is dimmed. The area map and the
Telemetry tab both show this row.

*/
import type { ReactElement } from "react";

// From this project
import type { LedgeReading          } from "../telemetryFields";
import      { LEDGE_SENSORS_IGNORED } from "../telemetryFields";

// Each state's dot on a white panel and on the black camera panel
const LEDGE_DOT_TONES = {
    light : {missing: "border border-admin-borderStrong text-admin-subtext", quiet: "bg-status-live text-white", alarm: "bg-status-error text-white", error: "bg-status-paused text-white"},
    dark  : {missing: "border border-white/30 text-white/50",                quiet: "bg-status-live text-white", alarm: "bg-red-500 text-white",      error: "bg-status-paused text-white"},
} as const;

// Each state in words, for a dot's hover text
const LEDGE_STATE_WORDS: Record<LedgeReading, string> = {missing: "not reported", quiet: "quiet", alarm: "alarm", error: "error"};


// ================================================================================
// Ledge Dots
// ================================================================================
// One numbered dot per ledge sensor, in sensor order
export default function LedgeDots({ledges, tone}: {
    ledges : LedgeReading[];     // Each sensor's state, in sensor order (`readLedges`)
    tone   : "light" | "dark";   // Light on a white panel, dark on the black camera panel
}): ReactElement {
    const colors = LEDGE_DOT_TONES[tone];

    return (
        <span className="flex items-center gap-[2px]">
            {ledges.map((ledge: LedgeReading, index: number): ReactElement => {
                // An ignored sensor keeps its state's color, dimmed
                const ignored = LEDGE_SENSORS_IGNORED.includes(index + 1);
                return (
                    <span key={index} title={`Ledge sensor ${index + 1}: ${LEDGE_STATE_WORDS[ledge]}${ignored ? " (ignored by this page's warnings)" : ""}`} className={`flex h-3.5 w-3.5 items-center justify-center rounded-full text-[9px] font-bold leading-none tabular-nums ${colors[ledge]} ${ignored ? "opacity-50" : ""}`}>
                        {index + 1}
                    </span>
                );
            })}
        </span>
    );
}
