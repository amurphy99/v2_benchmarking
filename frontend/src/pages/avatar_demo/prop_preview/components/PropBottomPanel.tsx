/* The panel under the avatar: a prop's look settings, or its example plans.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/components/PropBottomPanel`

The laptop and the hologram screens have look settings (`PropLookSettings`), so
their panel starts with a switch between those and the prop's example plans
(`PropExamples`). The screens have a third view: their turns in a Negotiation
chat, at a chat's pace (`PropNegotiationTurns`). The map and the card are drawn
the same way for every avatar and have nothing to set, so their panel is their
example plans.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";

// From this project
import type { PropName                 } from "@/hooks/live-chat/avatarPlanFrames";
import        ChoiceButtons              from "@/pages/avatar_demo/components/ChoiceButtons";
import      { DEMO_DIVIDER, DEMO_PANEL } from "@/pages/avatar_demo/utils/demoStyles";
import type { PlanExample              } from "@/pages/avatar_demo/utils/planExamples";
import type { RobotPropLooks           } from "@/pages/common/avatar/robot/props/robotPropLooks";
import type { PreviewTurn              } from "../utils/propTurns";
import        PropExamples               from "./PropExamples";
import        PropLookSettings           from "./PropLookSettings";
import        PropNegotiationTurns       from "./PropNegotiationTurns";

// What the panel can show for a prop with look settings (only the screens have a chat's turns so far)
type PanelView = "look" | "negotiation" | "examples";
const PREVIEW_PANEL_VIEWS: Record<"laptop" | "hologram", [PanelView, string][]> = {
    laptop   : [["look", "Look settings"], ["examples", "Example plans"]],
    hologram : [["look", "Look settings"], ["negotiation", "Negotiation turns"], ["examples", "Example plans"]],
};


// --------------------------------------------------------------------------------
// Prop Bottom Panel
// --------------------------------------------------------------------------------
// One prop's panel: its look settings, its turns in a chat, and its example plans behind a switch, or its example plans alone
export default function PropBottomPanel({prop, looks, changed, room, onChange, onReset, onRunExample, onRunTurn}: {
    // The prop and the looks
    prop    : PropName;         // The prop on the page
    looks   : RobotPropLooks;   // The looks now
    changed : boolean;          // Some setting differs from the Robot's own
    room    : number;           // Room beside the avatar in the box on the page, in face units (the screens are sized to it)

    // Changing the looks
    onChange : (looks: RobotPropLooks) => void;   // The looks with a setting changed
    onReset  : () => void;                        // Back to the Robot's own

    // Example plans, and a chat's turns
    onRunExample : (example: PlanExample) => void;   // Run one of the prop's example plans
    onRunTurn    : (turn: PreviewTurn) => void;      // Run one whole turn of a chat, with its captions
}): ReactElement {
    // Which view the panel shows for the laptop and the screens (it stays as chosen from one to the other,
    // and a view the laptop doesn't have shows its look settings)
    const [view, setView] = useState<PanelView>("look");

    // The map and the card: their example plans alone
    if ((prop !== "laptop") && (prop !== "hologram")) return <div className={DEMO_PANEL}><PropExamples prop={prop} onRun={onRunExample} /></div>;

    const views = PREVIEW_PANEL_VIEWS[prop];
    const shown = views.some(([name]: [PanelView, string]) => name === view) ? view : "look";
    return (
        <div className={DEMO_PANEL}>
            <ChoiceButtons label="" value={shown} options={views} onChange={setView} />
            <div className={DEMO_DIVIDER} />
            {(shown === "look")        ? <PropLookSettings changed={changed} looks={looks} onChange={onChange} onReset={onReset} prop={prop} room={room} /> : null}
            {(shown === "negotiation") ? <PropNegotiationTurns onRun={onRunTurn} />                                                                          : null}
            {(shown === "examples")    ? <PropExamples prop={prop} onRun={onRunExample} />                                                                   : null}
        </div>
    );
}
