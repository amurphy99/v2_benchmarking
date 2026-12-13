/* The settings for how the avatar looks at one of the Robot's props.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/components/PropGazeFields`

The last group of the page's column of controls, next to the turns and moves
that show it off: what the eyes do once they are on the prop, then how far the
head turns and leans toward it and how far past the head the eyes go, each
slider under the one before (`pages/avatar_demo/utils/robotPropLookSettings`).
The eyes are each prop's own; the three sliders are the same for the laptop and
the screens. They are stored with the rest of the looks.

*/
import type { ReactElement } from "react";

// From this project
import      { DEMO_HEADING            } from "@/pages/avatar_demo/utils/demoStyles";
import type { LookProp, LookSetting   } from "@/pages/avatar_demo/utils/robotPropLookSettings";
import      { DEMO_PROP_LOOK_SETTINGS } from "@/pages/avatar_demo/utils/robotPropLookSettings";
import type { RobotPropLooks          } from "@/pages/common/avatar/robot/props/robotPropLooks";
import        LookSettingField          from "./LookSettingField";


// --------------------------------------------------------------------------------
// Prop Gaze Fields
// --------------------------------------------------------------------------------
// One prop's gaze settings under their heading, one under another
export default function PropGazeFields({prop, looks, onChange}: {
    prop     : LookProp;                          // The prop on the page (one with a look of its own)
    looks    : RobotPropLooks;                    // The looks now
    onChange : (looks: RobotPropLooks) => void;   // The looks with a setting changed
}): ReactElement {
    return (
        <>
            <div className={DEMO_HEADING}>How it looks at the prop</div>
            <div className="flex flex-col gap-[8px]">
                {DEMO_PROP_LOOK_SETTINGS[prop].gaze.map((setting: LookSetting) => (
                    <LookSettingField key={setting.id} setting={setting} looks={looks} onChange={onChange} />
                ))}
            </div>
        </>
    );
}
