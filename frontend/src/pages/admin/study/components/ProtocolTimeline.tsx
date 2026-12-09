/* A protocol's steps, in order, on the designer: its rows and its add buttons.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/ProtocolTimeline`

The timeline lists the steps in the order a participant meets them. Each row
opens into its settings in place (`ProtocolStepRow`), moves one place with its
arrows, and can be removed. The buttons under the list add a questionnaire, a
speech task, a page of instructions, or a break at the end, already open so it
can be set up. Adding one closes the rows that were open, so the new step's
settings are the only ones showing. Each button carries its kind's icon in its
color, as the rows do.

The page that shows this owns the steps; which rows are open is kept here. Each
row has a key that stays with its step, so a row that moves keeps its settings
open.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";
import      { LuPlus       } from "react-icons/lu";

// From this project
import type { ProtocolStep, StudyLibrary } from "@/api";
import      { AdminButton                } from "../../components/ui/AdminButton";
import type { AddChoice, StepRow         } from "../protocolSteps";
import      { addChoices, nextRowKey     } from "../protocolSteps";
import      { ProtocolStepRow            } from "./ProtocolStepRow";
import      { StepTile                   } from "./StepTile";


// ================================================================================
// Protocol Timeline
// ================================================================================
// One row per step, then a button for each kind of step
export function ProtocolTimeline({rows, library, disabled, onChange}: {
    rows     : StepRow[];                    // The steps, in order, each with its row's key
    library  : StudyLibrary;                 // Every questionnaire and text page there is
    disabled : boolean;                      // The protocol can't be changed right now
    onChange : (rows: StepRow[]) => void;    // Replace the steps (one changed, moved, added, or removed)
}): ReactElement {
    // The rows whose settings are showing, by key
    const [open, setOpen] = useState<ReadonlySet<number>>(new Set());

    // --------------------------------------------------------------------------------
    // Changes
    // --------------------------------------------------------------------------------
    // Open a closed row, or close an open one
    const toggle = (key: number): void => {
        const next = new Set(open);
        if (!next.delete(key)) next.add(key);
        setOpen(next);
    };

    // Replace one row's step
    const change = (key: number, step: ProtocolStep): void => onChange(rows.map((row: StepRow) => (row.key === key) ? {key, step} : row));

    // Swap a row with the one above or below it
    const move = (index: number, by: -1 | 1): void => {
        const moved = [...rows];
        [moved[index], moved[index + by]] = [moved[index + by], moved[index]];
        onChange(moved);
    };

    // Take a row out
    const remove = (key: number): void => onChange(rows.filter((row: StepRow) => row.key !== key));

    // Add a step at the end with its settings open, closing every other row
    const add = (step: ProtocolStep): void => {
        const key = nextRowKey(rows);
        onChange([...rows, {key, step}]);
        setOpen(new Set([key]));
    };

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <div className="flex flex-col gap-4">
            {/* The steps, or what to do when there are none */}
            {(rows.length === 0) ? (
                <p className="m-0! rounded-xl border border-dashed border-admin-border bg-admin-panel px-4 py-6 text-center text-sm text-admin-subtext">
                    This protocol has no steps yet. Add its first one below.
                </p>
            ) : (
                <ol className="m-0! list-none overflow-hidden rounded-xl border border-admin-border p-0! shadow-sm">
                    {rows.map((row: StepRow, index: number) => (
                        <ProtocolStepRow
                            disabled = {disabled}
                            key      = {row.key}
                            last     = {index === rows.length - 1}
                            library  = {library}
                            onChange = {(step: ProtocolStep) => change(row.key, step)}
                            onMove   = {(by: -1 | 1) => move(index, by)}
                            onRemove = {() => remove(row.key)}
                            onToggle = {() => toggle(row.key)}
                            open     = {open.has(row.key)}
                            position = {index + 1}
                            step     = {row.step}
                        />
                    ))}
                </ol>
            )}

            {/* Add a step of each kind (a kind the library has no file for can't be added) */}
            <div className="flex flex-wrap gap-2">
                {addChoices(library).map(({key, look, step}: AddChoice) => (
                    <AdminButton
                        disabled = {disabled || (step === null)}
                        iconLeft = {<><LuPlus aria-hidden="true" size={14} /><StepTile look={look} size="sm" /></>}
                        key      = {key}
                        onClick  = {() => { if (step !== null) add(step); }}
                        title    = {(step === null) ? "The study materials have no file of this kind yet" : undefined}
                        type     = "button"
                        variant  = "outline"
                    >
                        {look.label}
                    </AdminButton>
                ))}
            </div>
        </div>
    );
}
