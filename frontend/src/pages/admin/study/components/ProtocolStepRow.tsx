/* One step on the protocol designer: a summary line that opens into settings.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/ProtocolStepRow`

Closed, the row is one line: the step's place in the session, its kind's icon
in its color and shape (`StepTile`), what it is, and the settings worth seeing
at a glance, with arrows that move it up or down and a button that removes it.
A stripe of the same color runs down the row's left edge, so the list shows the
session's shape before a word of it is read. A speech task also says whether
its cues are on: a filled pill with them on, an outlined one with them off.

A step that waits for the researcher has a gap above its row, where the wait
happens in the session: the page shows through between two dashed rules.

Clicking the line opens the step's settings in place, under it, pushing the
rows below down. Several rows can be open at once. Every kind of step ends with
the same switch: whether the participant waits before it until the researcher
releases them.

Bootstrap's rule for buttons squares their corners, so the round ones here
carry the `!` modifier.

*/
import type { ReactElement, ReactNode                         } from "react";
import      { LuArrowDown, LuArrowUp, LuChevronDown, LuTrash2 } from "react-icons/lu";

// From this project
import type { ProtocolStep, StudyLibrary                        } from "@/api";
import      { AdminSwitch                                       } from "../../components/ui/AdminSwitch";
import      { Pill                                              } from "../../components/ui/Pill";
import      { cuesLabel, stepSummary                            } from "../protocolSteps";
import      { cueMarkClass, STEP_WAIT_ICON, STEP_WAIT_INK_CLASS } from "../stepLooks";
import      { STEP_WAIT_RULE_ACROSS_CLASS, stepLook             } from "../stepLooks";
import      { ChatStepFields                                    } from "./ChatStepFields";
import      { LibraryStepFields                                 } from "./LibraryStepFields";
import      { StepSetting                                       } from "./StepSetting";
import      { StepTile                                          } from "./StepTile";

// The pause mark's icon, as a component
const WaitIcon = STEP_WAIT_ICON;

// The small round buttons at a row's end
const STEP_ROW_BUTTON_CLASS = "flex h-8 w-8 shrink-0 items-center justify-center rounded-full! text-admin-subtext hover:bg-admin-muted hover:text-admin-text disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent";

// A speech task's cues on its row: the pill's shape, then its fill with the cues on and off
// (`border-[1px]`: Bootstrap's own `border` class would force its gray onto the outline)
const STEP_CUES_PILL_CLASS = "inline-flex shrink-0 items-center gap-1.5 rounded-full border-[1px] px-2.5 py-1 text-xs";
const STEP_CUES_ON_CLASS   = "border-slate-800 bg-slate-800 font-semibold text-white";
const STEP_CUES_OFF_CLASS  = "border-slate-300 bg-white font-medium text-slate-500";

// The cue mark inside the filled pill: the same dot, in white so it shows
const STEP_CUES_ON_MARK_CLASS = "h-2.5 w-2.5 shrink-0 rounded-full bg-white";

// A wait's gap above its step (the page's own background), and the dashed rule beside its words
const STEP_WAIT_BAND_CLASS = "flex items-center gap-3 border-b border-admin-border bg-admin-surface px-4 py-1.5 text-xs font-semibold";
const STEP_WAIT_RULE_CLASS = `h-0 flex-1 ${STEP_WAIT_RULE_ACROSS_CLASS}`;


// ================================================================================
// Protocol Step Row
// ================================================================================
// A wait's band when the step has one, then its summary line, and its settings while it is open
export function ProtocolStepRow({position, last, step, open, library, disabled, onToggle, onChange, onMove, onRemove}: {
    // The step
    position : number;         // Its place in the session, from 1
    last     : boolean;        // It is the last step (it can't move down)
    step     : ProtocolStep;   // The step, as it will be saved
    library  : StudyLibrary;   // Every questionnaire and text page there is

    // How the row shows
    open     : boolean;        // Its settings are showing
    disabled : boolean;        // The protocol can't be changed right now (it is locked, or a save is running)

    // What its controls do
    onToggle : () => void;                       // Open or close its settings
    onChange : (step: ProtocolStep) => void;     // Replace the step with one setting changed
    onMove   : (by: -1 | 1) => void;             // Move it one place up or down
    onRemove : () => void;                       // Take it out of the protocol
}): ReactElement {
    const look    = stepLook(step, library);
    const summary = stepSummary(step, library);

    return (
        <li className="border-b border-admin-border last:border-b-0">
            {/* -------------------------------------------------------------------------------- */}
            {/* Wait */}
            {/* -------------------------------------------------------------------------------- */}
            {step.gate ? (
                <div className={`${STEP_WAIT_BAND_CLASS} ${STEP_WAIT_INK_CLASS}`}>
                    <span aria-hidden="true" className={STEP_WAIT_RULE_CLASS} />
                    <span className="flex shrink-0 items-center gap-1.5"><WaitIcon aria-hidden="true" size={15} /> Waits here for the researcher</span>
                    <span aria-hidden="true" className={STEP_WAIT_RULE_CLASS} />
                </div>
            ) : null}

            <div className={`relative ${open ? "bg-admin-muted2" : "bg-admin-panel"}`}>
                {/* The step's color down the row's left edge (and down its settings, while they show) */}
                <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1.5 ${look.accent}`} />

                {/* -------------------------------------------------------------------------------- */}
                {/* Summary Line */}
                {/* -------------------------------------------------------------------------------- */}
                <div className="flex items-center gap-2 py-2 pl-5 pr-4">
                    {/* Opens the settings */}
                    <button aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-3 py-1 text-left" onClick={onToggle} type="button">
                        <span className="w-6 shrink-0 text-center text-sm font-semibold tabular-nums text-admin-subtext">{position}</span>
                        <StepTile look={look} />
                        <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-admin-text">{summary.title}</span>
                            <span className="block truncate text-xs text-admin-subtext">{summary.details.join(" · ")}</span>
                        </span>
                    </button>

                    {/* What a glance should catch: a step that can't run, and a speech task's cues */}
                    {summary.missing ? <Pill value="Can't run: pick another" variant="severity-severe" /> : null}
                    {(summary.cues === null) ? null : (
                        <span className={`${STEP_CUES_PILL_CLASS} ${summary.cues ? STEP_CUES_ON_CLASS : STEP_CUES_OFF_CLASS}`} title={cuesLabel(summary.cues)}>
                            <span aria-hidden="true" className={summary.cues ? STEP_CUES_ON_MARK_CLASS : cueMarkClass(false)} />
                            <span className="hidden sm:inline">{cuesLabel(summary.cues)}</span>
                        </span>
                    )}

                    {/* Move, remove, and the open marker */}
                    <RowButton disabled={disabled || (position === 1)} label={`Move step ${position} up`}   onClick={() => onMove(-1)}><LuArrowUp   aria-hidden="true" size={16} /></RowButton>
                    <RowButton disabled={disabled || last}             label={`Move step ${position} down`} onClick={() => onMove( 1)}><LuArrowDown aria-hidden="true" size={16} /></RowButton>
                    <RowButton disabled={disabled}                     label={`Remove step ${position}`}    onClick={onRemove}        ><LuTrash2    aria-hidden="true" size={16} /></RowButton>
                    <LuChevronDown aria-hidden="true" className={`shrink-0 text-admin-subtext ${open ? "rotate-180" : ""}`} size={18} />
                </div>

                {/* -------------------------------------------------------------------------------- */}
                {/* Settings */}
                {/* -------------------------------------------------------------------------------- */}
                {open ? (
                    <div className="flex flex-col gap-5 border-t border-admin-border py-4 pl-5 pr-4">
                        {(step.kind === "chat")
                            ? <ChatStepFields    disabled={disabled} onChange={onChange} step={step} />
                            : <LibraryStepFields disabled={disabled} library={library} onChange={onChange} step={step} />}

                        {/* Every kind of step can wait for the researcher */}
                        <div className="border-t border-admin-border pt-4">
                            <StepSetting hint="The participant's screen asks them to wait when they reach this step, until you release it from the session's page." label="Wait for the researcher before this step">
                                <AdminSwitch checked={step.gate} disabled={disabled} label="Wait for the researcher before this step" onChange={(on: boolean) => onChange({...step, gate: on})} />
                            </StepSetting>
                        </div>
                    </div>
                ) : null}
            </div>
        </li>
    );
}


// One small round button at a row's end
function RowButton({label, disabled, onClick, children}: {label: string; disabled: boolean; onClick: () => void; children: ReactNode}): ReactElement {
    return (
        <button aria-label={label} className={STEP_ROW_BUTTON_CLASS} disabled={disabled} onClick={onClick} title={label} type="button">
            {children}
        </button>
    );
}
