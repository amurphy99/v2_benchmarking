/* A row of buttons for picking one of a few named options.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/components/ChoiceButtons`

The prop preview page's choices are all short lists (which prop, which box,
a look's color), so each shows every option as a small button. The chosen one
is filled dark and the others are white.

*/
import type { ReactElement } from "react";

// From this project
import { PREVIEW_LABEL, previewButton } from "../utils/previewStyles";


// --------------------------------------------------------------------------------
// Choice Buttons
// --------------------------------------------------------------------------------
// One button per option, under a small label
export default function ChoiceButtons<T extends string>({label, value, options, onChange}: {
    label    : string;               // What is being chosen, over the buttons ("" for no label)
    value    : T;                    // The option chosen now
    options  : [T, string][];        // Each option's value, and what its button says
    onChange : (value: T) => void;   // Choose another
}): ReactElement {
    return (
        <div className="flex flex-col gap-1">
            {(label !== "") ? <span className={PREVIEW_LABEL}>{label}</span> : null}
            <div className="flex flex-wrap gap-1">
                {options.map(([option, name]: [T, string]) => (
                    <button key={option} className={previewButton((option === value) ? "on" : "plain", true)} aria-pressed={option === value} onClick={() => onChange(option)}>{name}</button>
                ))}
            </div>
        </div>
    );
}
