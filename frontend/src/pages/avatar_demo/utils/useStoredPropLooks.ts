/* Keep the Robot's prop looks set on the preview page, in this browser.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/utils/useStoredPropLooks`

The prop preview page changes how the Robot's laptop and hologram screens look
(`robotPropLookSettings`). The looks are kept in the browser's storage, so they
are still there after a reload, and the avatar demo page shows the props the
same way. Both pages hand them to the Robot through `RobotPropLooksContext`. A
chat never does, so a chat's Robot keeps its own looks whatever is stored.

Stored settings are read once, as the page opens. Text that isn't JSON counts
as nothing stored, and each value is checked against its setting
(`readPropLooks`).

*/
import { useMemo, useState } from "react";

// From this project
import type { RobotPropLooks               } from "@/pages/common/avatar/robot/props/robotPropLooks";
import      { ROBOT_PROP_LOOKS             } from "@/pages/common/avatar/robot/props/robotPropLooks";
import      { packPropLooks, readPropLooks } from "./robotPropLookSettings";

// Where the looks are kept in the browser's storage
const DEMO_PROP_LOOKS_KEY = "avatarDemo.propLooks";

// The Robot's own looks as they would be stored, for telling whether anything was changed
const DEMO_OWN_LOOKS_TEXT = JSON.stringify(packPropLooks(ROBOT_PROP_LOOKS));

// What a page drives
export type StoredPropLooks = {
    looks    : RobotPropLooks;                    // The looks now
    setLooks : (looks: RobotPropLooks) => void;   // Change them, and store them
    reset    : () => void;                        // Back to the Robot's own (nothing stays stored)
    changed  : boolean;                           // Some setting differs from the Robot's own
};


// --------------------------------------------------------------------------------
// Stored Prop Looks
// --------------------------------------------------------------------------------
// The looks stored in this browser, and how to change them
export function useStoredPropLooks(): StoredPropLooks {
    const [looks, setStateLooks] = useState<RobotPropLooks>(readStoredLooks);

    // Change them, and store them
    const setLooks = (next: RobotPropLooks): void => {
        setStateLooks(next);
        localStorage.setItem(DEMO_PROP_LOOKS_KEY, JSON.stringify(packPropLooks(next)));
    };

    // Back to the Robot's own
    const reset = (): void => {
        setStateLooks(ROBOT_PROP_LOOKS);
        localStorage.removeItem(DEMO_PROP_LOOKS_KEY);
    };

    const changed = useMemo((): boolean => JSON.stringify(packPropLooks(looks)) !== DEMO_OWN_LOOKS_TEXT, [looks]);
    return {looks, setLooks, reset, changed};
}

// What is stored now (the Robot's own when nothing is, or when it isn't JSON)
function readStoredLooks(): RobotPropLooks {
    const text = localStorage.getItem(DEMO_PROP_LOOKS_KEY);
    if (text === null) return ROBOT_PROP_LOOKS;

    let stored: unknown;
    try   { stored = JSON.parse(text); }
    catch { return ROBOT_PROP_LOOKS;   }
    return readPropLooks(stored);
}
