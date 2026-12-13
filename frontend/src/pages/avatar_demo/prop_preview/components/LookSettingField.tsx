/* The control for one setting of the Robot's prop looks.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/components/LookSettingField`

Each setting says what kind of control it takes
(`pages/avatar_demo/utils/robotPropLookSettings`): a slider with its value
beside its label, a row of buttons, or a checkbox. Changing one hands back the
whole looks with that setting changed.

*/
import type { ChangeEvent, ReactElement } from "react";

// From this project
import        ChoiceButtons    from "@/pages/avatar_demo/components/ChoiceButtons";
import      { DEMO_LABEL     } from "@/pages/avatar_demo/utils/demoStyles";
import type { LookSetting    } from "@/pages/avatar_demo/utils/robotPropLookSettings";
import type { RobotPropLooks } from "@/pages/common/avatar/robot/props/robotPropLooks";


// --------------------------------------------------------------------------------
// Look Setting Field
// --------------------------------------------------------------------------------
// One setting's control, showing its value in the looks
export default function LookSettingField({setting, looks, onChange}: {
    setting  : LookSetting;                       // The setting
    looks    : RobotPropLooks;                    // The looks it reads its value from
    onChange : (looks: RobotPropLooks) => void;   // The looks with it changed
}): ReactElement {
    // A choice: a button per option
    if (setting.kind === "choice") {
        return <ChoiceButtons label={setting.label} value={setting.get(looks)} options={setting.options} onChange={(value: string) => onChange(setting.set(looks, value))} />;
    }

    // A checkbox
    if (setting.kind === "check") {
        return (
            <label className="flex! items-center gap-[6px] text-[13px]">
                <input className="accent-admin-cyan" type="checkbox" checked={setting.get(looks)} onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(setting.set(looks, event.target.checked))} />
                {setting.label}
            </label>
        );
    }

    // A slider, its value right after its label (rounded for show: a step of 0.05 can add up to 0.15000000000000002)
    const value = setting.get(looks);
    return (
        <div className="flex flex-col gap-[2px]">
            <span className={DEMO_LABEL}>{setting.label} <b className="tabular-nums text-admin-text">{Number(value.toFixed(2))}</b></span>
            <input
                aria-label = {setting.label}
                className  = "w-full accent-admin-cyan"
                max        = {setting.max}
                min        = {setting.min}
                onChange   = {(event: ChangeEvent<HTMLInputElement>) => onChange(setting.set(looks, Number(event.target.value)))}
                step       = {setting.step}
                type       = "range"
                value      = {value}
            />
        </div>
    );
}
