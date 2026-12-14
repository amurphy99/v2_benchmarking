/* Debug mode's choice of the avatar's prop level, before and during the chat.
--------------------------------------------------------------------------------
`@frontend/src/pages/chat/usePropLevel`

The prop starts at the level the backend starts it at in debug mode (whose chats
always run the `cues` condition): in use, or `none` for a task whose avatar has
no prop. Before the chat connects, a pick keeps the choice made on the page. The
backend's control state arrives with the ack of the command that starts the
chat (every ack carries it): from then on the choice shows the backend's level,
and a choice that differs goes out once as a `set_prop` command. After that,
picking a level sends the command, and the choice shows as pending until the
next control state. It works as `useFeatureSwitches` does for the on/off
features.

*/
import { useEffect, useRef, useState } from "react";

// From this project
import type { PropLevel, PropSetting } from "@/api";
import type { ControlState           } from "@/hooks/chat-listener/chat-controls/types";

// The prop's level on the page
export type PropChoice = {
    level   : PropSetting;   // The level (the backend's once the chat connects, the page's choice before; "" without the setting)
    pending : boolean;       // A change went out, and no control state has come back since
};

// Sends one command on the chat socket (`useLiveChat`)
type SendCommand = (name: string, data?: Record<string, unknown>) => void;


// ================================================================================
// Prop Level
// ================================================================================
// The level the avatar's prop is set to, and what picking another does
export function usePropLevel(
    start        : PropSetting,          // The level the chat's prop starts at ("" for a chat type without the setting)
    controlState : ControlState | null,  // The backend's latest control state (null until the chat connects)
    sendCommand  : SendCommand,          // Sends one command on the chat socket
): {prop: PropChoice; pickProp: (level: PropLevel) => void} {
    const [chosen,  setChosen ] = useState<PropLevel | null>(null);   // The choice made before the chat connected
    const [pending, setPending] = useState<boolean>(false);
    const sentChosenRef = useRef(false);                              // That choice went out with the first control state

    // Each control state ends the wait; the first also sends the choice made before it, when it differs
    useEffect(() => {
        if (controlState === null) return;
        if (sentChosenRef.current) { setPending(false); return; }

        sentChosenRef.current = true;
        const differs = (chosen !== null) && (chosen !== controlState.prop);
        if (differs) sendCommand("set_prop", {level: chosen});
        setPending(differs);
    }, [controlState]);

    // Pick a level: a choice kept for later before the chat connects, a command once it has
    const pickProp = (level: PropLevel): void => {
        if (controlState === null) { setChosen(level); return; }
        if (level === controlState.prop) return;
        sendCommand("set_prop", {level});
        setPending(true);
    };

    // Before the chat connects, the level as chosen (its start until one is picked); after, the backend's
    const level = (controlState === null) ? (chosen ?? start) : controlState.prop;
    return {prop: {level, pending}, pickProp};
}
