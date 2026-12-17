/* How well the vision program keeps up, layer by layer.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/VisionRates`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
A section of the Telemetry tab. For each layer that is on: how many images it
handles a second, how long its model takes, and how long after its image a result
reaches this page. A layer keeps up when its first number matches the rate images
arrive at. The checkbox is this page's own choice of how results are drawn, for
comparing the two ways.

*/
import type { ReactElement } from "react";

// From this project
import type { LayerStatus, VisionStatus } from "../mediaFrames";
import type { ModelLayer, VisionStore   } from "../visionStore";
import      { MODEL_LAYERS, useVision   } from "../visionStore";

// Each layer's name on the page
const LAYER_LABELS: Record<ModelLayer, string> = {surfaces: "Surfaces", objects: "Objects", depth: "Depth"};


// ================================================================================
// Vision Rates
// ================================================================================
// One row per layer, and the choice of sliding results along
export default function VisionRates({vision}: {
    vision : VisionStore;   // What the vision program last sent
}): ReactElement {
    const status  = useVision(vision, ({status }): VisionStatus | null => status);
    const results = useVision(vision, ({results}) => results);
    const slide   = useVision(vision, ({slide  }): boolean => slide);

    // One layer in words ("6.8 a second · 44 ms · 61 ms behind")
    const summary = (layer: ModelLayer, {on, rate_hz, took_ms, error}: LayerStatus): string => {
        if (error !== null) return `stopped: ${error}`;
        if (!on)            return "off";
        const behindMs = results[layer]?.behindMs;
        return `${rate_hz} a second · ${took_ms ?? "—"} ms · ${behindMs ?? "—"} ms behind`;
    };

    return (
        <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-admin-subtext" title="Images handled a second, time per image, and how long after its image each result arrives">Vision program</div>
            {(status === null) ? <p className="m-0 py-0.5 text-xs text-admin-subtext">Not running</p> : MODEL_LAYERS.map((layer: ModelLayer): ReactElement => (
                <div key={layer} className="flex items-baseline justify-between gap-3 py-0.5 text-xs">
                    <span className="text-admin-subtext">{LAYER_LABELS[layer]}</span>
                    <span className="text-admin-text font-mono text-right">{summary(layer, status.layers[layer])}</span>
                </div>
            ))}
            <label className="mt-0.5 flex! items-center gap-1.5 text-xs text-admin-subtext">
                <input type="checkbox" checked={slide} onChange={(event): void => vision.setSlide(event.target.checked)} />
                Slide results along with the picture
            </label>
        </div>
    );
}
