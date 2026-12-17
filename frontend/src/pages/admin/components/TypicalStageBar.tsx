/* The typical reply as one bar: each stage's typical length, in order.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/TypicalStageBar`

The history page's Response timing card draws it above its table. Each group of
stages (STT, writing the reply, and TTS) gets a share of the bar as long as its
typical length (its median over the chat's replies), in its own color, with a
legend under it in the same colors as the table's headings. A group no reply
timed is left out. The typical total wait sits beside the bar, and the typical
User Reply (how soon the participant answered) under it. Medians don't add up,
so the total is its own median rather than the groups' sum.

*/
import type { ReactElement } from "react";

// From this project
import type { StageGroupName                    } from "@/pages/common/debug/debugLabels";
import      { STAGE_GROUP_LABELS, TIMING_LABELS } from "@/pages/common/debug/debugLabels";
import      { formatMs                          } from "@/pages/common/debug/useChatTimings";

// A group this short a share of the bar has no room for its name inside it
const TYPICAL_BAR_LABEL_SHARE = 0.14;

// One group's typical length (null when no reply timed it)
export type TypicalStage = {name: StageGroupName; ms: number | null};


// ================================================================================
// Typical Stage Bar
// ================================================================================
// The typical reply, group by group, with the typical total wait and answer
export function TypicalStageBar({stages, total, answered}: {
    stages   : TypicalStage[];  // Each group's typical length, in order
    total    : number | null;   // The typical total wait (its own median)
    answered : number | null;   // How soon the participant typically answered after a reply (negative: before it ended)
}): ReactElement {
    // The groups some reply timed, and the bar's whole length
    const shown = stages.filter((stage: TypicalStage): stage is {name: StageGroupName; ms: number} => stage.ms !== null);
    const whole = shown.reduce((sum: number, stage: {ms: number}) => sum + stage.ms, 0);

    return (
        <div className="flex flex-col gap-2">
            {/* The bar, and the typical total beside it */}
            <div className="flex items-center gap-4">
                <div className="flex h-8 min-w-0 flex-1 overflow-hidden rounded-lg ring-1 ring-black/5">
                    {shown.map((stage: {name: StageGroupName; ms: number}) => (
                        <div
                            key       = {stage.name}
                            className = {`${STAGE_GROUP_LABELS[stage.name].color} flex items-center justify-center overflow-hidden border-r border-white/70 px-2 text-xs font-semibold text-slate-900/80 last:border-r-0`}
                            style     = {{width: `${(100 * stage.ms) / whole}%`}}
                            title     = {`${STAGE_GROUP_LABELS[stage.name].label}: typically ${formatMs(stage.ms)}`}
                        >
                            {((stage.ms / whole) >= TYPICAL_BAR_LABEL_SHARE) ? <span className="truncate">{STAGE_GROUP_LABELS[stage.name].short} {formatMs(stage.ms)}</span> : null}
                        </div>
                    ))}
                </div>
                <div className="shrink-0 text-right" title={TIMING_LABELS.delay.help}>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-admin-subtext">{TIMING_LABELS.delay.label}</div>
                    <div className="text-xl font-semibold leading-6 text-admin-text">{formatMs(total)}</div>
                </div>
            </div>

            {/* What each color is, and how soon they answered */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-admin-subtext">
                {shown.map((stage: {name: StageGroupName; ms: number}) => (
                    <span key={stage.name} className="flex items-center gap-1.5" title={STAGE_GROUP_LABELS[stage.name].help}>
                        <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${STAGE_GROUP_LABELS[stage.name].color}`} />
                        {STAGE_GROUP_LABELS[stage.name].label} <span className="font-semibold text-admin-text">{formatMs(stage.ms)}</span>
                    </span>
                ))}
                <span className="ml-auto">User Reply <span className="font-semibold text-admin-text">{formatMs(answered)}</span></span>
            </div>
        </div>
    );
}
