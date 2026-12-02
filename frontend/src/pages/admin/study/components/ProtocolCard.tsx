/* One protocol's card on the Protocols page.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/ProtocolCard`

Shows what tells one protocol from another without opening it. Under its name
and notes, the whole session is drawn as a strip of small icons, one per step
in order (`ProtocolStrip`), so which tasks run, in what order, and with their
cues on or off can be read at a glance. A line under the strip counts the
steps, and a locked protocol is marked.

Open goes to its designer, and Duplicate makes an unlocked copy (the way to
change a locked one).

Bootstrap's rules for headings and paragraphs outrank Tailwind's classes, so
their sizes and margins carry the `!` modifier.

*/
import type { ReactElement   } from "react";
import      { LuCopy, LuLock } from "react-icons/lu";

// From this project
import type { ProtocolStep, StudyLibrary, StudyProtocol } from "@/api";
import      { formatTimeAgo                             } from "../../components/chat_lists/timeGrouping";
import      { AdminButton                               } from "../../components/ui/AdminButton";
import      { Pill                                      } from "../../components/ui/Pill";
import type { StepCategory, StepSummary                 } from "../protocolSteps";
import      { stepSummary                               } from "../protocolSteps";
import      { ProtocolStrip                             } from "./ProtocolStrip";

// What the card counts, in order: each kind of step, and what one and several of them are called
const CARD_COUNTS: {category: StepCategory; one: string; many: string}[] = [
    {category: "chat",          one: "speech task",       many: "speech tasks"      },
    {category: "questionnaire", one: "questionnaire",     many: "questionnaires"    },
    {category: "instructions",  one: "instructions page", many: "instructions pages"},
    {category: "break",         one: "break",             many: "breaks"            },
];


// A count with its word, for one thing or for several ("1 break", "4 questionnaires")
function counted(count: number, one: string, many: string): string {
    return `${count} ${(count === 1) ? one : many}`;
}


// --------------------------------------------------------------------------------
// Protocol Card
// --------------------------------------------------------------------------------
// Its name and notes, its session as a strip of icons, its step counts, and its two buttons
export function ProtocolCard({protocol, library, busy, onOpen, onDuplicate}: {
    protocol    : StudyProtocol;   // The protocol shown, as saved
    library     : StudyLibrary;    // Every questionnaire and text page there is (the strip names each step from it)
    busy        : boolean;         // A copy is being made
    onOpen      : () => void;      // Open its designer
    onDuplicate : () => void;      // Make an unlocked copy of it
}): ReactElement {
    // How many steps there are of each kind, in a line, and how many can't run
    const steps     = protocol.steps;
    const summaries = steps.map((step: ProtocolStep): StepSummary => stepSummary(step, library));
    const broken    = summaries.filter((summary: StepSummary) => summary.missing).length;
    const counts    = [counted(steps.length, "step", "steps")];
    for (const {category, one, many} of CARD_COUNTS) {
        const count = summaries.filter((summary: StepSummary) => summary.category === category).length;
        if (count > 0) counts.push(counted(count, one, many));
    }

    return (
        <article className="flex h-full flex-col gap-3 rounded-xl border border-admin-border bg-admin-panel px-4 py-3 shadow-sm">
            {/* Name, lock, and notes */}
            <div className="flex items-start justify-between gap-3">
                <h2 className="m-0! min-w-0 truncate text-lg! font-semibold! text-admin-text">{protocol.name}</h2>
                {protocol.locked ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white" title="Locked: it can't be changed or deleted until it is unlocked">
                        <LuLock aria-hidden="true" size={12} /> Locked
                    </span>
                ) : null}
            </div>
            {(protocol.description === "") ? null : <p className="m-0! line-clamp-2 text-sm text-admin-subtext">{protocol.description}</p>}

            {/* The session at a glance, then its steps counted */}
            {(steps.length === 0) ? null : <ProtocolStrip library={library} steps={steps} />}
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-admin-subtext">{(steps.length === 0) ? "No steps yet" : counts.join(" · ")}</span>
                {(broken === 0) ? null : <Pill value={`${counted(broken, "step", "steps")} can't run`} variant="severity-severe" />}
            </div>

            {/* When it was saved and who made it, then its buttons */}
            <div className="mt-auto flex flex-col gap-2 pt-1">
                <span className="truncate text-xs text-admin-subtext">
                    Saved {formatTimeAgo(new Date(protocol.updated_at))}{(protocol.created_by === null) ? "" : ` · made by @${protocol.created_by}`}
                </span>
                <span className="flex justify-end gap-2">
                    <AdminButton disabled={busy} iconLeft={<LuCopy aria-hidden="true" size={14} />} onClick={onDuplicate} size="sm" variant="outline">Duplicate</AdminButton>
                    <AdminButton onClick={onOpen} size="sm" variant="primary">Open</AdminButton>
                </span>
            </div>
        </article>
    );
}
