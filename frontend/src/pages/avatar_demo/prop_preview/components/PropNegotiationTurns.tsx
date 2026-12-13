/* The hologram screens' turns in a Negotiation chat, each behind a button.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/components/PropNegotiationTurns`

The turns the Negotiation chat type is planned to send with the screens
(`utils/negotiationTurns`), at the pace of a saved chat. Each button runs one
whole turn with its captions, so the caption bar and the column's state row
follow it, as they do for the turns the page builds.

*/
import type { ReactElement } from "react";

// From this project
import        ExampleButtons            from "@/pages/avatar_demo/components/ExampleButtons";
import      { DEMO_HEADING, DEMO_HINT } from "@/pages/avatar_demo/utils/demoStyles";
import type { PlanExample             } from "@/pages/avatar_demo/utils/planExamples";
import      { NEGOTIATION_TURNS       } from "../utils/negotiationTurns";
import type { PreviewTurn             } from "../utils/propTurns";


// --------------------------------------------------------------------------------
// Prop Negotiation Turns
// --------------------------------------------------------------------------------
// The Negotiation chat's turns with the screens, and the pace they run at
export default function PropNegotiationTurns({onRun}: {
    onRun : (turn: PreviewTurn) => void;   // Run one turn, with its captions
}): ReactElement {
    // Run the turn a button's example belongs to
    const run = (example: PlanExample): void => {
        for (const turn of NEGOTIATION_TURNS) { if (turn.example === example) onRun(turn); }
    };

    return (
        <>
            <div className={DEMO_HEADING}>Hologram screens: turns of a Negotiation chat</div>
            <p className={`${DEMO_HINT} mb-[8px]!`}>
                At the pace of saved chats: the reply check answers 0.6 s after the user stops, the reply's text is ready 0.3 s later, and its voice is heard 1.7 s after that.
                The right screen is what the avatar can offer, and the left one is the customer's booking.
            </p>
            <ExampleButtons examples={NEGOTIATION_TURNS.map((turn: PreviewTurn): PlanExample => turn.example)} onRun={run} />
        </>
    );
}
