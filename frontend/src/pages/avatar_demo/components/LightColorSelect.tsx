/* A light color picker on the demo page, with a swatch of the color beside it.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/components/LightColorSelect`

Used by the State Lights group for each state's light and for the color the
lights rest on. It is always two pieces, a picker and a square swatch, so a
column of them lines up. The picker lists the avatar's own color, every color
name, and "custom". The swatch shows a name in the Robot's shade of it (the
Robot is the avatar drawn with lights), and a custom color's swatch opens the
browser's color picker.

*/
import type { ChangeEvent, ReactElement } from "react";

// From this project
import type { LightColor         } from "@/hooks/live-chat/avatarPlanFrames";
import      { LIGHT_COLORS       } from "@/hooks/live-chat/avatarPlanFrames";
import      { ROBOT_LIGHT_COLORS } from "@/pages/common/avatar/robot/render_2d/robotColors";
import      { rgbString          } from "@/pages/common/avatar/smiley/render_2d/gradients2D";

// A picker on the demo page
export const DEMO_ROW_SELECT = "rounded border border-admin-border bg-white px-2 py-1 text-sm disabled:opacity-50";

// The picker's two choices that aren't color names, and the color a custom one starts on
const DEMO_COLOR_OWN        = "own";
const DEMO_COLOR_CUSTOM     = "custom";
const DEMO_COLOR_CUSTOM_HEX = "#33ddaa";


// Which of the picker's choices a color is: the avatar's own, one of the names, or a custom one
function colorChoice(color: string | null): string {
    if (color === null) return DEMO_COLOR_OWN;
    return LIGHT_COLORS.some((name: string) => name === color) ? color : DEMO_COLOR_CUSTOM;
}

// A color as CSS: a name in the Robot's shade of it, a custom color as given
function cssColor(color: string): string {
    const name = LIGHT_COLORS.find((each: LightColor) => each === color);
    return (name === undefined) ? color : rgbString(ROBOT_LIGHT_COLORS[name]);
}


// --------------------------------------------------------------------------------
// Light Color Select
// --------------------------------------------------------------------------------
// Pick the avatar's own color, a named one, or a custom one, beside a swatch of it
export default function LightColorSelect({color, label, ownLabel, ownSwatch, onChange}: {
    color     : string | null;                     // A color name or "#rrggbb" (null for the avatar's own)
    label     : string;                            // What the picker is for, for screen readers
    ownLabel  : string;                            // What the avatar's own color is called in the list
    ownSwatch : string | null;                     // The color the swatch shows for the avatar's own (null leaves it empty)
    onChange  : (color: string | null) => void;    // Replace the color
}): ReactElement {
    const choice = colorChoice(color);
    const shown  = color ?? ownSwatch;

    // The avatar's own, a named one, or a custom one (which starts on a first color to change)
    const pick = (value: string): void => {
        if      (value === DEMO_COLOR_OWN)    onChange(null);
        else if (value === DEMO_COLOR_CUSTOM) onChange(DEMO_COLOR_CUSTOM_HEX);
        else                                  onChange(value);
    };

    return (
        <>
            <select className={DEMO_ROW_SELECT} aria-label={label} value={choice} onChange={(event: ChangeEvent<HTMLSelectElement>) => pick(event.target.value)}>
                <option value={DEMO_COLOR_OWN}>{ownLabel}</option>
                {LIGHT_COLORS.map((name: string) => <option key={name} value={name}>{name}</option>)}
                <option value={DEMO_COLOR_CUSTOM}>custom</option>
            </select>

            {/* The swatch (empty with no color to show; a custom color's opens the browser's picker) */}
            <span
                className = {`relative block h-7 w-7 shrink-0 rounded-md border ${(shown === null) ? "border-dashed border-admin-borderStrong" : "border-admin-border"}`}
                style     = {(shown === null) ? undefined : {background: cssColor(shown)}}
            >
                {((choice === DEMO_COLOR_CUSTOM) && (color !== null)) ? (
                    <input type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label={`${label} (custom)`} value={color} onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)} />
                ) : null}
            </span>
        </>
    );
}
