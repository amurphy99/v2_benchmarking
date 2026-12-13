/* The settings for how one of the Robot's props looks.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/components/PropLookSettings`

For the laptop or the hologram screens, inside the panel under the avatar
(`PropBottomPanel`): lettered places to start from, then every setting of its
look (`pages/avatar_demo/utils/robotPropLookSettings`): the choices and the
checkboxes side by side, and under a thin line the sliders in a grid. Every
change is stored in the browser at once, and the avatar on the page takes it
while the prop is out. (How the avatar looks at the prop is in the page's
column of controls: `PropGazeFields`.)

The looks can be copied as text (the same fields the Robot's own looks are
written with in `pages/common/avatar/robot/props/`), or put back to the
Robot's own.

*/
import type { ReactElement } from "react";
import        toast          from "react-hot-toast";

// From this project
import      { DEMO_BUTTON_ROW, DEMO_DIVIDER, DEMO_HEADING } from "@/pages/avatar_demo/utils/demoStyles";
import      { DEMO_HINT, DEMO_SETTINGS_GRID, demoButton   } from "@/pages/avatar_demo/utils/demoStyles";
import type { LookProp, LookSetting                       } from "@/pages/avatar_demo/utils/robotPropLookSettings";
import      { DEMO_PROP_LOOK_SETTINGS                     } from "@/pages/avatar_demo/utils/robotPropLookSettings";
import      { hologramFit                                 } from "@/pages/common/avatar/robot/props/hologramLook";
import type { RobotPropLooks                              } from "@/pages/common/avatar/robot/props/robotPropLooks";
import type { LookPreset                                  } from "../utils/propPresets";
import      { PREVIEW_LOOK_PRESETS                        } from "../utils/propPresets";
import      { PREVIEW_PROP_LABELS                         } from "../utils/propTurns";
import        LookSettingField                              from "./LookSettingField";

// A preset's letter, by its place in the list (A, B, C, ...)
const PREVIEW_FIRST_LETTER = "A".charCodeAt(0);


// ================================================================================
// Prop Look Settings
// ================================================================================
// One prop's look settings, with the buttons that copy and reset the looks
export default function PropLookSettings({prop, looks, changed, room, onChange, onReset}: {
    // The prop and the looks
    prop    : LookProp;         // The prop on the page (one with a look of its own)
    looks   : RobotPropLooks;   // The looks now
    changed : boolean;          // Some setting differs from the Robot's own
    room    : number;           // Room beside the avatar in the box on the page, in face units (the screens are sized to it)

    // Changing them
    onChange : (looks: RobotPropLooks) => void;   // The looks with a setting changed
    onReset  : () => void;                        // Back to the Robot's own
}): ReactElement {
    // Copy every look as text (a browser that refuses says why)
    const copy = (): void => {
        navigator.clipboard.writeText(JSON.stringify(looks, null, 4)).then(
            ()             => { toast.success("Prop looks copied"); },
            (error: Error) => { toast.error(`Could not copy the prop looks (${error.message})`); },
        );
    };

    // Its settings by kind of control, and the screens' size in this box (for copying into the Robot's own fits)
    const settings = DEMO_PROP_LOOK_SETTINGS[prop].look;
    const fields   = (kind: LookSetting["kind"]): ReactElement[] => settings
        .filter((setting: LookSetting) => setting.kind === kind)
        .map((setting: LookSetting) => <LookSettingField key={setting.id} setting={setting} looks={looks} onChange={onChange} />);
    const fit      = hologramFit(room, looks.hologram.adjust);

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <>
            {/* -------------------------------------------------------------------------------- */}
            {/* Places to Start From, Copy, and Reset */}
            {/* -------------------------------------------------------------------------------- */}
            <div className="flex flex-wrap items-start justify-between gap-x-[18px]">
                <div className={DEMO_HEADING}>{PREVIEW_PROP_LABELS[prop]}: start from</div>
                <div className={DEMO_BUTTON_ROW}>
                    <button className={demoButton("plain", true)} onClick={copy}>Copy the looks</button>
                    <button className={demoButton("plain", true)} disabled={!changed} onClick={onReset}>Reset to the Robot's own</button>
                </div>
            </div>
            <div className={DEMO_BUTTON_ROW}>
                {PREVIEW_LOOK_PRESETS[prop].map((preset: LookPreset, i: number) => (
                    <button key={preset.name} className={demoButton("plain")} onClick={() => onChange(preset.apply(looks))}>
                        <b className="mr-[4px] text-admin-cyan">{String.fromCharCode(PREVIEW_FIRST_LETTER + i)}</b>{preset.name}
                    </button>
                ))}
            </div>

            {/* -------------------------------------------------------------------------------- */}
            {/* Settings */}
            {/* -------------------------------------------------------------------------------- */}
            {/* Choices, with the checkboxes as one more cell */}
            <div className={`${DEMO_SETTINGS_GRID} mt-[10px]`}>
                {fields("choice")}
                <div className="flex flex-col gap-[3px]">{fields("check")}</div>
            </div>

            {/* Sliders, under a line of their own */}
            <div className={DEMO_DIVIDER} />
            <div className={DEMO_SETTINGS_GRID}>{fields("slider")}</div>

            {/* The screens' size here, and where the looks are kept */}
            {(prop === "hologram") ? <p className={`${DEMO_HINT} mt-[8px]`}>In this box each screen is {Math.round(fit.w)} wide and {Math.round(fit.h)} tall, its middle {Math.round(fit.gap)} out from the avatar's.</p> : null}
            <p className={`${DEMO_HINT} mt-[8px]`}>{changed ? "Your settings are saved in this browser." : "These are the Robot's own looks. A change is saved in this browser."}</p>
        </>
    );
}
