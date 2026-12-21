/* Switches for what the vision program draws on the robot's camera image.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/LayerSwitches`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
One bar in the camera's header, named Vision, with a button for each layer: a
click turns the layer on, and another turns it off. Surfaces and Depth both
color the whole image, so turning one on turns the other off. Objects and
Corners go on top of either. A button starts or stops its layer in the program,
for everyone watching, and shows what the program says it is running, not what
was last clicked. A layer that stopped on an error is red. While the program is
not running, the bar gives way to a gray "Vision off".

*/
import type { ReactElement                    } from "react";
import      { Fragment                        } from "react";
import      { LuEye, LuEyeOff, LuTriangleAlert } from "react-icons/lu";

// From this project
import type { LayerName, VisionCommand, VisionStatus } from "../mediaFrames";
import type { VisionStore                            } from "../visionStore";
import      { layerOn, useVision                     } from "../visionStore";

// One layer's button: its name, and what it draws
type LayerButton = {layer: LayerName; label: string; help: string};

// The layers that color the whole image (one at a time), then the ones drawn on top
const LAYER_GROUPS: LayerButton[][] = [
    [
        {layer: "surfaces", label: "Surfaces", help: "Color the floor, walls, doors, windows, and furniture"},
        {layer: "depth",    label: "Depth",    help: "Color what is near (red) and far (blue)"              },
    ],
    [
        {layer: "objects",  label: "Objects",  help: "Name people, furniture, and other things"             },
        {layer: "corners",  label: "Corners",  help: "Show the points used to follow how the image moves"   },
    ],
];


// ================================================================================
// Layer Switches
// ================================================================================
// The bar's name and its two groups of buttons, each after a line
export default function LayerSwitches({vision, onCommand}: {
    vision    : VisionStore;                        // What the vision program last sent
    onCommand : (command: VisionCommand) => void;   // Send the program a command
}): ReactElement {
    const status = useVision(vision, ({status}): VisionStatus | null => status);
    if (status === null) return (
        <span title="The vision program is not running (docker compose up in robot-navigation-v1)" className="inline-flex items-center gap-1.5 rounded-lg border border-admin-border px-2.5 py-1 text-xs leading-4 text-admin-subtext opacity-80">
            <LuEyeOff aria-hidden="true" className="text-sm" />
            Vision off
        </span>
    );

    // Turn one layer on or off (a color also turns the other color off)
    const flip = (layer: LayerName): void => {
        const change  = {[layer]: !layerOn(status, layer)};
        const isColor = (layer === "surfaces") || (layer === "depth");
        onCommand({name: "set_layers", data: isColor ? {surfaces: false, depth: false, ...change} : change});
    };

    // One button: tinted while its layer runs, red when the layer stopped on an error
    const button = ({layer, label, help}: LayerButton): ReactElement => {
        const on    = layerOn(status, layer);
        const error = status.layers[layer].error;
        let look: string;
        if      (error !== null) { look = "bg-status-error/10 font-semibold text-status-error";   }
        else if (on)             { look = "bg-admin-accentSoft font-semibold text-admin-accent2"; }
        else                     { look = "text-admin-subtext hover:text-admin-text";             }

        return (
            <button key={layer} type="button" aria-pressed={on} title={(error !== null) ? `${label} stopped: ${error}` : help} className={`inline-flex items-center gap-1 rounded-md! px-2 py-0.5 transition-colors ${look}`} onClick={(): void => flip(layer)}>
                {(error !== null) ? <LuTriangleAlert aria-hidden="true" /> : null}
                {label}
            </button>
        );
    };

    // The buttons take their text size from the bar (Bootstrap's reset makes a button inherit it)
    return (
        <div className="inline-flex items-center rounded-lg border border-admin-border bg-admin-panel p-0.5 text-xs leading-4">
            <span className="inline-flex items-center gap-1.5 pl-2 pr-1 font-medium text-admin-text"><LuEye aria-hidden="true" className="text-sm" />Vision</span>
            {LAYER_GROUPS.map((group: LayerButton[]): ReactElement => (
                <Fragment key={group[0].layer}>
                    <span className="mx-1.5 h-3.5 w-px bg-admin-borderStrong" />
                    <span className="inline-flex gap-0.5">{group.map(button)}</span>
                </Fragment>
            ))}
        </div>
    );
}
