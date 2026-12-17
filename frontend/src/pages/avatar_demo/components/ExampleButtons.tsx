/* Buttons that each run one example plan, with the last one's description.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/components/ExampleButtons`

Used wherever the demo pages list example plans: the avatar demo's Plans tab
and its light groups, and each prop's examples on the prop preview page.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";

// From this project
import      { DEMO_BUTTON_ROW, DEMO_HINT, demoButton } from "../utils/demoStyles";
import type { PlanExample                            } from "../utils/planExamples";


// --------------------------------------------------------------------------------
// Example Buttons
// --------------------------------------------------------------------------------
// One button per example (the last one clicked is filled in), and that one's description
export default function ExampleButtons({examples, onRun}: {
    examples : PlanExample[];                    // Examples to offer, in order
    onRun    : (example: PlanExample) => void;   // Run one
}): ReactElement {
    // The example clicked last (null until one is)
    const [shown, setShown] = useState<PlanExample | null>(null);

    // Run one, and describe it
    const run = (example: PlanExample): void => {
        setShown(example);
        onRun(example);
    };

    return (
        <div>
            <div className={DEMO_BUTTON_ROW}>
                {examples.map((example: PlanExample) => (
                    <button key={example.name} className={demoButton((example.name === shown?.name) ? "on" : "plain", true)} title={example.blurb} onClick={() => run(example)}>
                        {example.name}
                    </button>
                ))}
            </div>

            {/* What the last one shows */}
            {(shown !== null) ? (
                <p className={`${DEMO_HINT} mt-[8px]`}><b className="text-admin-text">{shown.name}:</b> {shown.blurb}</p>
            ) : null}
        </div>
    );
}
