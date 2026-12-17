/* Switches for what the vision program draws on the robot's camera image.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/LayerSwitches`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Surfaces and Depth both color the whole image, so they are one choice. Objects and
Corners go on top of either. A switch starts or stops that layer in the program,
for everyone watching, and shows what the program says it is running, not what was
last clicked. While the program is not running, the switches are grayed out.

*/
import type { ReactElement } from "react";

// From this project
import type { LayerName, LayerStatus, VisionCommand, VisionStatus } from "../mediaFrames";
import type { VisionStore                                         } from "../visionStore";
import      { layerOn, useVision                                  } from "../visionStore";

// The layers that color the whole image, and "none" of them
const COLOR_CHOICES: {layer: "surfaces" | "depth" | null; label: string; title: string}[] = [
    {layer: null,       label: "None",     title: "No color over the image"                         },
    {layer: "surfaces", label: "Surfaces", title: "Color the floor, walls, doors, and furniture"    },
    {layer: "depth",    label: "Depth",    title: "Color what is near (red) and far (blue)"         },
];

// The layers drawn on top
const TOP_LAYERS: {layer: LayerName; label: string; title: string}[] = [
    {layer: "objects", label: "Objects", title: "Name people, furniture, and other things"          },
    {layer: "corners", label: "Corners", title: "Show the points used to follow how the image moves"},
];


// ================================================================================
// Layer Switches
// ================================================================================
// One choice of color, and a switch for each layer on top
export default function LayerSwitches({vision, onCommand}: {
    vision    : VisionStore;                        // What the vision program last sent
    onCommand : (command: VisionCommand) => void;   // Send the program a command
}): ReactElement {
    const status  = useVision(vision, ({status}): VisionStatus | null => status);
    const running = (status !== null);
    const color   = layerOn(status, "surfaces") ? "surfaces" : (layerOn(status, "depth") ? "depth" : null);

    // One button: filled in while its layer runs, red when the layer stopped on an error
    const button = (key: string, label: string, title: string, on: boolean, layer: LayerStatus | null, onClick: () => void): ReactElement => {
        const failed = (layer !== null) && (layer.error !== null);
        let look: string;
        if      (!running) { look = "text-admin-subtext cursor-not-allowed";                 }
        else if (failed)   { look = "bg-status-error/10 font-semibold text-status-error";    }
        else if (on)       { look = "bg-admin-accent font-semibold text-white shadow-sm";    }
        else               { look = "text-admin-subtext hover:text-admin-text";              }

        return (
            <button key={key} type="button" aria-pressed={on} className={`rounded-md! px-2.5 py-0.5 transition-colors ${look}`} disabled={!running} title={failed ? `${label} stopped: ${layer.error}` : title} onClick={onClick}>
                {label}
            </button>
        );
    };
    const group = `inline-flex items-center rounded-lg border border-admin-border bg-admin-panel p-0.5 leading-4 ${running ? "" : "opacity-60"}`;

    return (
        <div className="flex flex-wrap items-center justify-end gap-2 text-xs" title={running ? undefined : "The vision program is not running (python src/main.py in robot-navigation-v1)"}>
            {!running ? <span className="text-admin-subtext">Vision is off</span> : null}
            <div className={group}>
                {COLOR_CHOICES.map(({layer, label, title}): ReactElement => button(label, label, title, running && (color === layer), ((layer !== null) && running) ? status.layers[layer] : null, (): void => onCommand({name: "set_layers", data: {surfaces: layer === "surfaces", depth: layer === "depth"}})))}
            </div>
            {TOP_LAYERS.map(({layer, label, title}): ReactElement => (
                <div key={layer} className={group}>{button(layer, label, title, layerOn(status, layer), running ? status.layers[layer] : null, (): void => onCommand({name: "set_layers", data: {[layer]: !layerOn(status, layer)}}))}</div>
            ))}
        </div>
    );
}
