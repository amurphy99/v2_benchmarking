/* A speech task's cues, as a pill: filled with them on, outlined with them off.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/CuesPill`

Whether a task runs with its cues is the difference a study is about, so every
row that shows a speech task carries this: the designer's timeline, a session's
timeline, and the card that says what a session is on now. The cue mark is the
same dot the protocol cards' strips use (`stepLooks.cueMarkClass`). On a narrow
screen the words give way and the mark stays, with the words as its tooltip.

*/
import type { ReactElement } from "react";

// From this project
import { cuesLabel    } from "../protocolSteps";
import { cueMarkClass } from "../stepLooks";

// The pill's shape, then its fill with the cues on and off
// (`border-[1px]`: Bootstrap's own `border` class would force its gray onto the outline)
const CUES_PILL_CLASS = "inline-flex shrink-0 items-center gap-1.5 rounded-full border-[1px] px-2.5 py-1 text-xs";
const CUES_ON_CLASS   = "border-slate-800 bg-slate-800 font-semibold text-white";
const CUES_OFF_CLASS  = "border-slate-300 bg-white font-medium text-slate-500";

// The cue mark inside the filled pill: the same dot, in white so it shows
const CUES_ON_MARK_CLASS = "h-2.5 w-2.5 shrink-0 rounded-full bg-white";


// ================================================================================
// Cues Pill
// ================================================================================
// A speech task's cues: "With cues" filled, or "No cues" outlined
export function CuesPill({on}: {on: boolean}): ReactElement {
    return (
        <span className={`${CUES_PILL_CLASS} ${on ? CUES_ON_CLASS : CUES_OFF_CLASS}`} title={cuesLabel(on)}>
            <span aria-hidden="true" className={on ? CUES_ON_MARK_CLASS : cueMarkClass(false)} />
            <span className="hidden sm:inline">{cuesLabel(on)}</span>
        </span>
    );
}
