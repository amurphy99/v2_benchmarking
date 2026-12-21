/* The switch that lets the keyboard move the robot: W A S D, the arrows, and C.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/KeyboardSwitch`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
The keys are off when the page opens, and turn off again each time Video starts
on Buddy, so a camera that comes on cannot set Buddy moving from a key pressed
for something else. While they are off they do what they usually do in the
browser, and the pads' buttons still work with the mouse. The switch sits in
the camera's header in every display mode, grayed out while Video is off;
`RobotConsole` keeps the video session it was switched on in.

*/
import type { ReactElement              } from "react";
import      { LuKeyboard, LuKeyboardOff } from "react-icons/lu";


// ================================================================================
// Keyboard Switch
// ================================================================================
// One labelled button: gray while the keys are off, filled blue while they move Buddy
export default function KeyboardSwitch({on, disabled, onChange}: {
    on       : boolean;                 // The keys move Buddy now
    disabled : boolean;                 // No command can go out (the viewer socket or Video is off)
    onChange : (on: boolean) => void;   // Switch the keys on or off
}): ReactElement {
    // What a click would do, or why it cannot
    let help: string;
    if      (disabled) help = "The keyboard can move Buddy only while Video is on";
    else if (on)       help = "W A S D drive Buddy, the arrow keys turn its head, and C straightens it. Click to turn the keys off.";
    else               help = "Click to let W A S D drive Buddy, the arrow keys turn its head, and C straighten it, until Video turns off";

    // Filled while on (the text size has a `!`, as Bootstrap's reset makes a button inherit its parent's)
    const look = on ? "border-admin-accent! bg-admin-accent font-semibold text-white shadow-sm" : "border-admin-border bg-admin-panel font-medium text-admin-subtext hover:text-admin-text";
    return (
        <button type="button" aria-pressed={on} disabled={disabled} title={help} onClick={(): void => onChange(!on)} className={`inline-flex items-center gap-1.5 rounded-lg! border px-2.5 py-1 text-xs! leading-4! transition-colors ${look} ${disabled ? "cursor-not-allowed opacity-50" : ""}`}>
            {on ? <LuKeyboard className="text-sm" /> : <LuKeyboardOff className="text-sm" />}
            {on ? "Keys on" : "Keys off"}
        </button>
    );
}
