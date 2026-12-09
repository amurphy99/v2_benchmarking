/* Where a study session stands, as a pill: waiting, running, or over.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/SessionStandingPill`

The Study Sessions table and a session's own page mark a session the same way.
A session waiting for the researcher gets the one filled, saturated pill, with
the pause mark the study pages use wherever a session waits. A running one is
the live green the chat lists use. One that is over is quiet: it needs nobody.

*/
import type { ReactElement                                             } from "react";
import type { IconType                                                 } from "react-icons";
import      { LuCircleCheck, LuCirclePause, LuCirclePlay, LuCircleStop } from "react-icons/lu";

// From this project
import type { SessionStanding         } from "../sessionStates";
import      { SESSION_STANDING_LABELS } from "../sessionStates";

// The pill's shape (`border-[1px]`: Bootstrap's own `border` class would force its gray outline)
const STANDING_PILL_CLASS = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border-[1px] px-2.5 py-1 text-xs font-semibold";

// Each standing's mark and colors
const STANDING_LOOKS: Record<SessionStanding, {icon: IconType; colors: string}> = {
    waiting     : {icon: LuCirclePause, colors: "border-amber-500 bg-amber-400 text-amber-950"            },
    running     : {icon: LuCirclePlay,  colors: "border-status-live/40 bg-status-live/10 text-status-live"},
    completed   : {icon: LuCircleCheck, colors: "border-slate-300 bg-white text-slate-600"                },
    ended_early : {icon: LuCircleStop,  colors: "border-slate-300 bg-slate-100 text-slate-600"            },
};


// ================================================================================
// Session Standing Pill
// ================================================================================
// A session's standing: its mark and what it is called
export function SessionStandingPill({standing}: {standing: SessionStanding}): ReactElement {
    const {icon: Icon, colors} = STANDING_LOOKS[standing];
    return (
        <span className={`${STANDING_PILL_CLASS} ${colors}`}>
            <Icon aria-hidden="true" size={14} /> {SESSION_STANDING_LABELS[standing]}
        </span>
    );
}
