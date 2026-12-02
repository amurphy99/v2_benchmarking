/* A protocol's whole session at a glance: one small icon per step, in order.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/ProtocolStrip`

Each step is its kind's icon (`StepTile`: on a rounded square for a speech task,
on a circle for a questionnaire, and alone for a text page), so the strip reads
left to right as the session runs. Under a speech task sits its cue mark: a
filled dot with its cues on, a ring with them off. An upright dashed rule
stands before a step that waits for the researcher, splitting the strip where
the session stops, and a red ring goes around a step that can't run. Pointing
at an icon names its step.

`ProtocolLegend` explains the tiles and marks on the page that shows these.

*/
import type { ReactElement } from "react";

// From this project
import type { ProtocolStep, StudyLibrary                                                } from "@/api";
import type { StepSummary                                                               } from "../protocolSteps";
import      { cuesLabel, stepSummary                                                    } from "../protocolSteps";
import      { cueMarkClass, STEP_WAIT_INK_CLASS, STEP_WAIT_RULE_UPRIGHT_CLASS, stepLook } from "../stepLooks";
import      { StepTile                                                                  } from "./StepTile";

// What a wait's rule says when pointed at
const STRIP_WAIT_TITLE = "Waits here for the researcher";


// What pointing at a step's tile says: its place in the session, what it is, and its settings
function tileTitle(position: number, summary: StepSummary): string {
    const parts = [summary.title, ...summary.details];
    if (summary.cues !== null) parts.push(cuesLabel(summary.cues));
    if (summary.missing)       parts.push("Can't run");
    return `${position}. ${parts.join(" · ")}`;
}


// --------------------------------------------------------------------------------
// Protocol Strip
// --------------------------------------------------------------------------------
// The steps as icons in order, each task over its cue mark, a dashed rule before one that waits
export function ProtocolStrip({steps, library}: {steps: ProtocolStep[]; library: StudyLibrary}): ReactElement {
    return (
        <ol aria-label="The session's steps, in order" className="m-0! flex list-none flex-wrap items-start gap-x-1.5 gap-y-2 p-0!">
            {steps.map((step: ProtocolStep, index: number) => {
                const summary = stepSummary(step, library);
                return (
                    <li className="flex items-start gap-1.5" key={index}>
                        {/* The session waits here until the researcher releases it */}
                        {step.gate ? (
                            <span aria-label={STRIP_WAIT_TITLE} className={`flex px-1 ${STEP_WAIT_INK_CLASS}`} role="img" title={STRIP_WAIT_TITLE}>
                                <span aria-hidden="true" className={`h-10 ${STEP_WAIT_RULE_UPRIGHT_CLASS}`} />
                            </span>
                        ) : null}

                        {/* The step, over its cue mark when it is a speech task with cues to switch */}
                        <span className="flex flex-col items-center gap-1">
                            <StepTile flagged={summary.missing} look={stepLook(step, library)} size="md" title={tileTitle(index + 1, summary)} />
                            {(summary.cues === null) ? null : <span aria-hidden="true" className={cueMarkClass(summary.cues)} />}
                        </span>
                    </li>
                );
            })}
        </ol>
    );
}
