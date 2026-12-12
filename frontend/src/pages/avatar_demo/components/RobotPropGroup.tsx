/* Demo controls for one of the Robot's props: its moves by hand, and examples.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/components/RobotPropGroup`

One group each for the laptop and the hologram screens, shown for avatars whose
plan catalog has that prop. Every button sends plans the way a chat would
(`utils/robotPropExamples`): bringing the prop out also sends a chat's setup,
and each example brings it out itself. Putting it away also clears the setup,
so the page drives the conversation state and the automatic behaviors again.

*/
import type { ReactElement } from "react";

// From this project
import      { btnClass, groupDivStyle } from "@/hooks/chat-listener/chat-controls/styles";
import type { PlanExample             } from "../utils/planExamples";
import        ExampleButtons            from "./ExampleButtons";

// Each section's small label
const DEMO_SECTION_LABEL = "text-xs opacity-60";


// --------------------------------------------------------------------------------
// Robot Prop Group
// --------------------------------------------------------------------------------
// The controls that move one prop, and the examples that use it
export default function RobotPropGroup({label, controls, putAway, examples, onRun, onClearSetup, setupOn}: {
    // The prop
    label    : string;          // Its name, over its moves ("Laptop")
    controls : PlanExample[];   // Its moves by hand, each a one-step plan (but the one that puts it away)
    putAway  : PlanExample;     // The move that puts it away
    examples : PlanExample[];   // Example plans that use it

    // The page
    onRun        : (example: PlanExample) => void;   // Run one example (each hand control is a one-step one)
    onClearSetup : () => void;                       // Forget the setup the examples send
    setupOn      : boolean;                          // That setup is on
}): ReactElement {
    // Put the prop away, and hand the avatar back to the page
    const away = (): void => {
        onRun(putAway);
        onClearSetup();
    };

    return (
        <div className={groupDivStyle}>
            {/* Whether the setup is on (while on, the face controls can't set the state) */}
            <div className="text-right text-xs opacity-60">{setupOn ? "Setup on: plans set the conversation state" : "No setup"}</div>

            <div className="mt-2 flex flex-col gap-4">
                {/* The prop by hand */}
                <div>
                    <div className={DEMO_SECTION_LABEL}>{label}</div>
                    <div className="mt-1 grid grid-cols-2 gap-2 md:grid-cols-4">
                        {controls.map((control: PlanExample) => (
                            <button key={control.name} className={btnClass(false, "secondary")} title={control.blurb} onClick={() => onRun(control)}>{control.name}</button>
                        ))}
                        <button className={btnClass(false, "secondary")} title={putAway.blurb} onClick={away}>{putAway.name}</button>
                    </div>
                </div>

                {/* Example plans that use it */}
                <div>
                    <div className={DEMO_SECTION_LABEL}>Example plans</div>
                    <ExampleButtons examples={examples} onRun={onRun} />
                </div>
            </div>
        </div>
    );
}
