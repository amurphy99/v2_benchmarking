/* Look buttons for the robot's head, beside a map of where it points.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/HeadControls`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Each button sends one `move_head`. Buddy turns the head one 15° step up, down,
left, or right, or straightens it (center), at 10°/s, one move at a time, and
refuses a step past the head's range. The buttons wait for Buddy's ack, and the
line under the pad then shows what it said, such as "Head is busy" when an
earlier move was still running. The map to the left of the pad (`HeadMap`) shows
where the head points. The angle signs are not yet checked on the robot.

*/
import type { ReactElement } from "react";
import type { IconType     } from "react-icons";
import      { LuChevronDown, LuChevronLeft, LuChevronRight, LuChevronUp, LuLocateFixed } from "react-icons/lu";

// From this project
import type { HeadDirection, RobotHead } from "../mediaFrames";
import      { formatValue              } from "../mediaFrames";
import type { CommandState             } from "../useMediaViewer";
import type { PadCell, PadStatus       } from "./ControlPad";
import        ControlPad                 from "./ControlPad";
import        HeadMap                    from "./HeadMap";

// One look button: its direction, the word under its icon, and the icon
type HeadButton = {direction: HeadDirection; label: string; icon: IconType};

// Look pad, row by row (null cells stay empty)
const HEAD_PAD: (HeadButton | null)[] = [
    null,                                                    {direction: "up",     label: "Up",     icon: LuChevronUp  }, null,
    {direction: "left", label: "Left", icon: LuChevronLeft}, {direction: "center", label: "Center", icon: LuLocateFixed}, {direction: "right", label: "Right", icon: LuChevronRight},
    null,                                                    {direction: "down",   label: "Down",   icon: LuChevronDown}, null,
];


// ================================================================================
// Head Controls
// ================================================================================
// The head map, then five look buttons and Buddy's answer to the last one
export default function HeadControls({disabled, head, command, onMove}: {
    disabled : boolean;                 // No command can go out (the viewer socket or Video is off)
    head     : RobotHead | undefined;   // Flags and angles from Buddy's newest state (undefined before the first)
    command  : CommandState;            // The move waiting for its ack, and Buddy's answer to the last one
    onMove   : (direction: HeadDirection) => void;
}): ReactElement {
    // One press at a time: the next waits for Buddy's ack of the last
    const {pending, last} = command;
    const waiting         = disabled || (pending !== null);
    const cells           = HEAD_PAD.map((button: HeadButton | null): PadCell | null => (button === null) ? null : {
        id       : button.direction,
        label    : button.label,
        icon     : button.icon,
        disabled : waiting,
        onPress  : (): void => onMove(button.direction),
    });

    // The line under the pad (an accepted move has only started; a refusal says why)
    let status: PadStatus;
    if      (pending !== null) status = {tone: "sending", what: pending,    text: "sending…"               };
    else if (last === null)    status = {tone: "idle",    what: null,       text: "No move yet"            };
    else if (last.ok)          status = {tone: "ok",      what: last.label, text: "started"                };
    else                       status = {tone: "refused", what: last.label, text: formatValue(last.message)};

    // What the head is doing, when a press would be refused for it
    let tag: string | null;
    if      (head === undefined) tag = null;
    else if (!head.available)    tag = "unavailable";
    else if (head.busy)          tag = "moving";
    else                         tag = null;

    // The map sits left of the pad (below it where the column is too narrow for both)
    return (
        <div className="min-w-0 flex flex-wrap-reverse items-center justify-center gap-x-6 gap-y-3">
            <HeadMap head={head} tone="light" />
            <ControlPad title="Head" tag={tag} cells={cells} command={command} status={status} />
        </div>
    );
}
