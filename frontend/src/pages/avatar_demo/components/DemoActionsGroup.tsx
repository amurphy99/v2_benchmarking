/* The avatar's action buttons on the demo page, from its capability profile.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/components/DemoActionsGroup`

The same buttons the AdminChat control panel shows for this avatar: both read
the sections of one capability profile (`pages/admin/capabilities/profiles`),
so an action offered here is offered there, under the same name and with the
same value. The admin panel draws them its own way (`AvatarActionsGroup`, which
also waits on the backend's acknowledgements); this draws them in the demo
pages' look, and nothing here goes over a socket.

*/
import type { ReactElement } from "react";

// From this project
import type { ActionOption, ActionSection, CapabilityProfile   } from "@/pages/admin/capabilities/profiles";
import      { DEMO_HEADING, DEMO_LABEL, DEMO_PANEL, demoButton } from "../utils/demoStyles";


// --------------------------------------------------------------------------------
// Demo Actions Group
// --------------------------------------------------------------------------------
// Every action of the profile, a section at a time, two buttons to a row
export default function DemoActionsGroup({capabilities, onAction}: {
    capabilities : CapabilityProfile;                      // Actions the avatar showing can perform
    onAction     : (kind: string, value: string) => void;  // Send one (an emotion or an animation)
}): ReactElement {
    return (
        <div className={DEMO_PANEL}>
            {/* Header (names the profile so it is obvious which interface these map to) */}
            <div className="flex items-baseline justify-between gap-2">
                <div className={DEMO_HEADING}>Avatar actions</div>
                <div className={DEMO_LABEL}>{capabilities.name}</div>
            </div>

            {/* Each section of the profile (an empty one is not shown) */}
            <div className="flex flex-col gap-[10px]">
                {capabilities.sections.filter((section: ActionSection) => section.options.length > 0).map((section: ActionSection) => (
                    <div key={section.title} className="flex flex-col gap-1">
                        <span className={DEMO_LABEL}>{section.title}</span>
                        <div className="grid grid-cols-2 gap-1">
                            {section.options.map((action: ActionOption) => (
                                <button key={`${action.kind}-${action.value}`} className={demoButton("plain", true)} onClick={() => onAction(action.kind, action.value)}>{action.label}</button>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
