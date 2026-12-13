/* The panel under the avatar: a prop's look settings, or its example plans.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/components/PropBottomPanel`

The laptop and the hologram screens have look settings (`PropLookSettings`), so
their panel starts with a switch between those and the prop's example plans
(`PropExamples`). The map and the card are drawn the same way for every avatar
and have nothing to set, so their panel is their example plans.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";

// From this project
import type { PropName                 } from "@/hooks/live-chat/avatarPlanFrames";
import        ChoiceButtons              from "@/pages/avatar_demo/components/ChoiceButtons";
import      { DEMO_DIVIDER, DEMO_PANEL } from "@/pages/avatar_demo/utils/demoStyles";
import type { PlanExample              } from "@/pages/avatar_demo/utils/planExamples";
import type { RobotPropLooks           } from "@/pages/common/avatar/robot/props/robotPropLooks";
import        PropExamples               from "./PropExamples";
import        PropLookSettings           from "./PropLookSettings";

// What the panel can show for a prop with look settings
type PanelView = "look" | "examples";
const PREVIEW_PANEL_VIEWS: [PanelView, string][] = [["look", "Look settings"], ["examples", "Example plans"]];


// --------------------------------------------------------------------------------
// Prop Bottom Panel
// --------------------------------------------------------------------------------
// One prop's panel: its look settings and its example plans behind a switch, or its example plans alone
export default function PropBottomPanel({prop, looks, changed, room, onChange, onReset, onRunExample}: {
    // The prop and the looks
    prop    : PropName;         // The prop on the page
    looks   : RobotPropLooks;   // The looks now
    changed : boolean;          // Some setting differs from the Robot's own
    room    : number;           // Room beside the avatar in the box on the page, in face units (the screens are sized to it)

    // Changing the looks
    onChange : (looks: RobotPropLooks) => void;   // The looks with a setting changed
    onReset  : () => void;                        // Back to the Robot's own

    // Example plans
    onRunExample : (example: PlanExample) => void;   // Run one of the prop's example plans
}): ReactElement {
    // Which of the two the panel shows for the laptop and the screens (it stays as chosen from one to the other)
    const [view, setView] = useState<PanelView>("look");

    return (
        <div className={DEMO_PANEL}>
            {((prop === "laptop") || (prop === "hologram")) ? (
                <>
                    <ChoiceButtons label="" value={view} options={PREVIEW_PANEL_VIEWS} onChange={setView} />
                    <div className={DEMO_DIVIDER} />
                    {(view === "look")
                        ? <PropLookSettings changed={changed} looks={looks} onChange={onChange} onReset={onReset} prop={prop} room={room} />
                        : <PropExamples prop={prop} onRun={onRunExample} />}
                </>
            ) : <PropExamples prop={prop} onRun={onRunExample} />}
        </div>
    );
}
