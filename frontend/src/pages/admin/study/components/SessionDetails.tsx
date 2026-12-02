/* A session's details on its page: its facts, its notes, and correcting them.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/SessionDetails`

The card shows what was fixed when the session started (its account, protocol,
and language, and who started it and when) and the researcher's notes. Edit
opens three fields in place: the participant's ID, the pilot mark, and the
notes. They are what a researcher types, so a mistake in them can be corrected,
during the session and after it. Nothing is saved until Save.

Bootstrap's rules for paragraphs, definition lists, and buttons outrank
Tailwind's classes, so their margins, weights, corners, and sizes carry the `!`
modifier.

*/
import type { ChangeEvent, ReactElement } from "react";
import      { useState                  } from "react";
import      { LuPencil                  } from "react-icons/lu";

// From this project
import type { StudySession                  } from "@/api";
import      { useEditStudySession           } from "@/hooks/queries/useStudySessions";
import      { languageLabel                 } from "../../components/participants/ParticipantSettingsFields";
import      { AdminButton                   } from "../../components/ui/AdminButton";
import      { AdminSwitch                   } from "../../components/ui/AdminSwitch";
import      { dayTime                       } from "../sessionStates";
import      { SESSION_CODE_MAX_CHARS        } from "./SessionStartForm";
import      { STEP_FIELD_CLASS, StepSetting } from "./StepSetting";


// ================================================================================
// Session Details
// ================================================================================
// The session's facts and notes, or the fields that correct what the researcher typed
export function SessionDetails({session, now, onOpenProtocol}: {
    session        : StudySession;   // The session, as saved
    now            : number;         // The current time, for when it started
    onOpenProtocol : () => void;     // Open the designer of the protocol it was started from
}): ReactElement {
    // The draft of each field while they are being corrected (null: the card shows what is saved)
    const [draft, setDraft] = useState<{code: string; pilot: boolean; notes: string} | null>(null);
    const save = useEditStudySession();

    // Save the draft, and go back to showing what is saved
    const onSave = (fields: {code: string; pilot: boolean; notes: string}): void => {
        save.mutate({id: session.id, body: {participant_code: fields.code.trim(), is_pilot: fields.pilot, notes: fields.notes.trim()}}, {onSuccess: () => setDraft(null)});
    };

    return (
        <section aria-label="Session details" className="rounded-xl border border-admin-border bg-admin-panel px-4 py-3 shadow-sm">
            {/* -------------------------------------------------------------------------------- */}
            {/* What Was Fixed at the Start */}
            {/* -------------------------------------------------------------------------------- */}
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
                <dl className="m-0! grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
                    <dt className="font-normal! text-admin-subtext">Study account</dt>
                    <dd className="m-0! text-admin-text">{session.username} · runs in {languageLabel(session.language)}</dd>
                    <dt className="font-normal! text-admin-subtext">Protocol</dt>
                    <dd className="m-0! text-admin-text">
                        <button className="rounded-md! p-0 text-left text-sm! font-medium text-admin-accent2 underline" onClick={onOpenProtocol} type="button">{session.protocol_name}</button>
                        <span className="text-admin-subtext"> · the session runs its own copy of the steps, as they were when it started</span>
                    </dd>
                    <dt className="font-normal! text-admin-subtext">Started</dt>
                    <dd className="m-0! text-admin-text">{dayTime(session.started_at, now)}{(session.started_by === null) ? "" : ` by ${session.started_by}`}</dd>
                </dl>
                {(draft === null) ? (
                    <AdminButton iconLeft={<LuPencil aria-hidden="true" size={14} />} onClick={() => setDraft({code: session.participant_code, pilot: session.is_pilot, notes: session.notes})} size="sm" variant="outline">Edit details</AdminButton>
                ) : null}
            </div>

            {/* -------------------------------------------------------------------------------- */}
            {/* Notes, or the Fields That Correct the Details */}
            {/* -------------------------------------------------------------------------------- */}
            {(draft === null) ? (
                <p className="m-0! mt-3! whitespace-pre-wrap border-t border-admin-border pt-3 text-sm text-admin-text">
                    <span className="font-semibold">Notes: </span>{(session.notes === "") ? <span className="text-admin-subtext">none yet</span> : session.notes}
                </p>
            ) : (
                <div className="mt-3 flex flex-col gap-4 border-t border-admin-border pt-4">
                    <StepSetting hint="As it should appear in the data. Correct it here if it was mistyped." label="Participant ID" layout="beside">
                        <input aria-label="Participant ID" className={STEP_FIELD_CLASS} disabled={save.isPending} maxLength={SESSION_CODE_MAX_CHARS} onChange={(event: ChangeEvent<HTMLInputElement>) => setDraft({...draft, code: event.target.value})} type="text" value={draft.code} />
                    </StepSetting>
                    <StepSetting hint="A trial run, not study data." label="Pilot session">
                        <AdminSwitch checked={draft.pilot} disabled={save.isPending} label="Pilot session" onChange={(pilot: boolean) => setDraft({...draft, pilot})} />
                    </StepSetting>
                    <StepSetting hint="Your own notes on the session. Participants never see them." label="Notes" layout="beside">
                        <textarea aria-label="Notes" className={STEP_FIELD_CLASS} disabled={save.isPending} onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setDraft({...draft, notes: event.target.value})} rows={3} value={draft.notes} />
                    </StepSetting>
                    <div className="flex items-center justify-end gap-2">
                        <AdminButton disabled={save.isPending} onClick={() => setDraft(null)} size="sm" variant="outline">Cancel</AdminButton>
                        <AdminButton disabled={save.isPending || (draft.code.trim() === "")} onClick={() => onSave(draft)} size="sm" variant="primary">{save.isPending ? "Saving..." : "Save"}</AdminButton>
                    </div>
                </div>
            )}
        </section>
    );
}
