/* The settings for how one of the Robot's props looks.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/components/PropLookPanel`

For the laptop or the hologram screens: lettered places to start from, then
every setting of its look (`pages/avatar_demo/utils/robotPropLookSettings`):
the choices and the checkboxes side by side, and under a thin line the sliders
in a grid. Every change is stored in the browser at once, and the avatar on the
page takes it while the prop is out. (How the avatar looks at the prop is in
the page's column of controls: `PropGazeFields`.)

The looks can be copied as text (the same fields the Robot's own looks are
written with in `pages/common/avatar/robot/props/`), or put back to the
Robot's own. The map and the card have no settings: every avatar draws them
the same way.

*/
import type { ReactElement } from "react";
import        toast          from "react-hot-toast";

// From this project
import type { PropName                                    } from "@/hooks/live-chat/avatarPlanFrames";
import type { LookProp, LookSetting                       } from "@/pages/avatar_demo/utils/robotPropLookSettings";
import      { DEMO_PROP_LOOK_SETTINGS                     } from "@/pages/avatar_demo/utils/robotPropLookSettings";
import      { hologramFit                                 } from "@/pages/common/avatar/robot/props/hologramLook";
import type { RobotPropLooks                              } from "@/pages/common/avatar/robot/props/robotPropLooks";
import      { PREVIEW_DIVIDER, PREVIEW_HEADING            } from "../utils/previewStyles";
import      { PREVIEW_HINT, PREVIEW_PANEL, PREVIEW_ROW    } from "../utils/previewStyles";
import      { PREVIEW_SETTINGS_GRID, previewButton        } from "../utils/previewStyles";
import type { LookPreset                                  } from "../utils/propPresets";
import      { PREVIEW_LOOK_PRESETS                        } from "../utils/propPresets";
import        LookSettingField                              from "./LookSettingField";

// Each prop's name in the panel's heading
const PREVIEW_LOOK_NAMES: Record<LookProp, string> = {laptop: "Laptop", hologram: "Hologram screens"};

// A preset's letter, by its place in the list (A, B, C, ...)
const PREVIEW_FIRST_LETTER = "A".charCodeAt(0);


// ================================================================================
// Prop Look Panel
// ================================================================================
// One prop's look settings, with the buttons that copy and reset the looks
export default function PropLookPanel({prop, looks, changed, room, onChange, onReset}: {
    // The prop and the looks
    prop    : PropName;         // The prop on the page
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

    // The map and the card have nothing to set
    if ((prop === "map") || (prop === "card")) {
        return (
            <div className={PREVIEW_PANEL}>
                <div className={PREVIEW_HEADING}>Nothing to set for this prop</div>
                <p className={`${PREVIEW_HINT} mt-[2px]`}>The map and the planning card are drawn the same way for every avatar, so they have no look settings. Their turns and moves are in the panel beside this one.</p>
            </div>
        );
    }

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
        <div className={PREVIEW_PANEL}>
            {/* -------------------------------------------------------------------------------- */}
            {/* Places to Start From, Copy, and Reset */}
            {/* -------------------------------------------------------------------------------- */}
            <div className="flex flex-wrap items-start justify-between gap-x-[18px]">
                <div className={PREVIEW_HEADING}>{PREVIEW_LOOK_NAMES[prop]}: start from</div>
                <div className={PREVIEW_ROW}>
                    <button className={previewButton("plain", true)} onClick={copy}>Copy the looks</button>
                    <button className={previewButton("plain", true)} disabled={!changed} onClick={onReset}>Reset to the Robot's own</button>
                </div>
            </div>
            <div className={PREVIEW_ROW}>
                {PREVIEW_LOOK_PRESETS[prop].map((preset: LookPreset, i: number) => (
                    <button key={preset.name} className={previewButton("plain")} onClick={() => onChange(preset.apply(looks))}>
                        <b className="mr-[4px] text-admin-cyan">{String.fromCharCode(PREVIEW_FIRST_LETTER + i)}</b>{preset.name}
                    </button>
                ))}
            </div>

            {/* -------------------------------------------------------------------------------- */}
            {/* Settings */}
            {/* -------------------------------------------------------------------------------- */}
            {/* Choices, with the checkboxes as one more cell */}
            <div className={`${PREVIEW_SETTINGS_GRID} mt-[10px]`}>
                {fields("choice")}
                <div className="flex flex-col gap-[3px]">{fields("check")}</div>
            </div>

            {/* Sliders, under a line of their own */}
            <div className={PREVIEW_DIVIDER} />
            <div className={PREVIEW_SETTINGS_GRID}>{fields("slider")}</div>

            {/* The screens' size here, and where the looks are kept */}
            {(prop === "hologram") ? <p className={`${PREVIEW_HINT} mt-[8px]`}>In this box each screen is {Math.round(fit.w)} wide and {Math.round(fit.h)} tall, its middle {Math.round(fit.gap)} out from the avatar's.</p> : null}
            <p className={`${PREVIEW_HINT} mt-[8px]`}>
                {changed ? "Your settings are saved in this browser, and the Avatar Demo page shows the props the same way." : "These are the Robot's own looks. A change is saved in this browser, and shows on the Avatar Demo page too."}
            </p>
        </div>
    );
}
