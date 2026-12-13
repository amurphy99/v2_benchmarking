/* A row of buttons for picking one of a few named options.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/components/ChoiceButtons`

The demo pages' choices are mostly short lists (which prop, which box, a hold
time, a look's color), so each shows every option as a small button. The chosen
one is filled dark and the others are white.

*/
import type { ReactElement } from "react";

// From this project
import { DEMO_LABEL, demoButton } from "../utils/demoStyles";


// --------------------------------------------------------------------------------
// Choice Buttons
// --------------------------------------------------------------------------------
// One button per option, under a small label
export default function ChoiceButtons<T extends string | number>({label, value, options, onChange}: {
    label    : string;               // What is being chosen, over the buttons ("" for no label)
    value    : T | null;             // The option chosen now (null while none is)
    options  : [T, string][];        // Each option's value, and what its button says
    onChange : (value: T) => void;   // Choose another
}): ReactElement {
    return (
        <div className="flex flex-col gap-1">
            {(label !== "") ? <span className={DEMO_LABEL}>{label}</span> : null}
            <div className="flex flex-wrap gap-1">
                {options.map(([option, name]: [T, string]) => (
                    <button key={option} className={demoButton((option === value) ? "on" : "plain", true)} aria-pressed={option === value} onClick={() => onChange(option)}>{name}</button>
                ))}
            </div>
        </div>
    );
}
