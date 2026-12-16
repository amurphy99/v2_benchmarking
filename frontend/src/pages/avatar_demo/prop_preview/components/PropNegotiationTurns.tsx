/* One prop's turns in a Negotiation chat, each behind a button.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/components/PropNegotiationTurns`

The turns the Negotiation chat type sends with the laptop or with the hologram
screens (`utils/negotiationTurns`), at the pace of a saved chat, under the
page's words for that prop (`utils/negotiationTurnText`). Each button runs one
whole turn with its captions, so the caption bar and the column's state row
follow it, as they do for the turns the page builds.

*/
import type { ReactElement } from "react";

// From this project
import        ExampleButtons            from "@/pages/avatar_demo/components/ExampleButtons";
import      { DEMO_HEADING, DEMO_HINT } from "@/pages/avatar_demo/utils/demoStyles";
import type { PlanExample             } from "@/pages/avatar_demo/utils/planExamples";
import type { NegotiationPropName     } from "../utils/negotiationTurnText";
import      { NEGOTIATION_TURN_TEXT   } from "../utils/negotiationTurnText";
import      { NEGOTIATION_TURNS       } from "../utils/negotiationTurns";
import type { PreviewTurn             } from "../utils/propTurns";


// --------------------------------------------------------------------------------
// Prop Negotiation Turns
// --------------------------------------------------------------------------------
// The Negotiation chat's turns with one prop, and the pace they run at
export default function PropNegotiationTurns({prop, onRun}: {
    prop  : NegotiationPropName;           // The prop on the page
    onRun : (turn: PreviewTurn) => void;   // Run one turn, with its captions
}): ReactElement {
    const turns = NEGOTIATION_TURNS[prop];
    const text  = NEGOTIATION_TURN_TEXT[prop];

    // Run the turn a button's example belongs to
    const run = (example: PlanExample): void => {
        for (const turn of turns) { if (turn.example === example) onRun(turn); }
    };

    // The buttons start over with each prop (the turns' names are the same, and what they show isn't)
    return (
        <>
            <div className={DEMO_HEADING}>{text.heading}</div>
            <p className={`${DEMO_HINT} mb-[8px]!`}>
                At the pace of saved chats: the reply check answers 0.6 s after the user stops, the reply's text is ready 0.3 s later, and its voice is heard 1.7 s after that.
                {" "}{text.about}
            </p>
            <ExampleButtons key={prop} examples={turns.map((turn: PreviewTurn): PlanExample => turn.example)} onRun={run} />
        </>
    );
}
