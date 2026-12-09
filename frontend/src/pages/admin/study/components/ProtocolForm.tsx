/* The protocol designer's form: a protocol's details, timeline, and actions.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/ProtocolForm`

The form holds a draft of one protocol: its name, the researcher's notes,
whether participants see their progress, and its steps in order
(`ProtocolTimeline`). Nothing reaches the backend until Save, which sends the
draft whole. A new protocol is created by its first save, and the page then
moves to that protocol's own address.

A saved protocol can also be locked, copied, and deleted from the header. Lock
and Duplicate act on what is saved, so they wait until the draft has been
saved. A locked protocol shows its steps but takes no change: unlock it, or
duplicate it and change the copy. Leaving with unsaved changes asks first.

*/
import type { ChangeEvent, ReactElement                    } from "react";
import      { useEffect, useState                          } from "react";
import      { LuCopy, LuLock, LuLockOpen, LuSave, LuTrash2 } from "react-icons/lu";
import      { useNavigate                                  } from "react-router-dom";

// From this project
import type { StudyLibrary, StudyProtocol, StudyProtocolBody                                                } from "@/api";
import      { useDeleteStudyProtocol, useDuplicateStudyProtocol, useSaveStudyProtocol, useStudyProtocolLock } from "@/hooks/queries/useStudyProtocols";
import      { AdminButton                                                                                   } from "../../components/ui/AdminButton";
import      { AdminPageHeader                                                                               } from "../../components/ui/AdminPageHeader";
import      { AdminSwitch                                                                                   } from "../../components/ui/AdminSwitch";
import      { Pill                                                                                          } from "../../components/ui/Pill";
import      { SectionHeader                                                                                 } from "../../components/ui/SectionHeader";
import type { StepRow                                                                                       } from "../protocolSteps";
import      { protocolBody, sameValue, stepRows                                                             } from "../protocolSteps";
import      { ProtocolTimeline                                                                              } from "./ProtocolTimeline";
import      { STEP_FIELD_CLASS, StepSetting                                                                 } from "./StepSetting";

// Where the list of protocols is, and where one protocol's designer is
const PROTOCOLS_PATH = "/admin/study/protocols";

// Longest name a protocol can have (`StudyProtocol.name` in `backend/chat_app/models/study.py`)
const PROTOCOL_NAME_MAX_CHARS = 100;

// A protocol before anything is typed
const PROTOCOL_NEW: StudyProtocolBody = {name: "", description: "", steps: [], show_progress: true};

// What leaving with unsaved changes asks
const PROTOCOL_LEAVE_QUESTION = "This protocol has unsaved changes. Leave without saving them?";


// ================================================================================
// Protocol Form
// ================================================================================
// The header with the protocol's actions, its details, and its timeline
export function ProtocolForm({protocol, library}: {
    protocol : StudyProtocol | null;   // The protocol as saved (null: a new one, not saved yet)
    library  : StudyLibrary;           // Every questionnaire and text page a step can use
}): ReactElement {
    const navigate = useNavigate();

    // The protocol as last saved (null until a new one's first save), and the draft of each part
    const start = (protocol === null) ? PROTOCOL_NEW : protocolBody(protocol);
    const [saved,        setSaved       ] = useState<StudyProtocol | null>(protocol);
    const [name,         setName        ] = useState<string   >(start.name);
    const [description,  setDescription ] = useState<string   >(start.description);
    const [showProgress, setShowProgress] = useState<boolean  >(start.show_progress);
    const [rows,         setRows        ] = useState<StepRow[]>(stepRows(start.steps));

    // Saving, locking, copying, and deleting
    const save      = useSaveStudyProtocol();
    const lock      = useStudyProtocolLock();
    const duplicate = useDuplicateStudyProtocol();
    const remove    = useDeleteStudyProtocol();
    const busy      = save.isPending || lock.isPending || duplicate.isPending || remove.isPending;

    // --------------------------------------------------------------------------------
    // Draft State
    // --------------------------------------------------------------------------------
    // The draft as it would be saved, and whether it differs from what is saved
    // (the backend trims the name and notes, so a saved draft only matches once it is trimmed too)
    const body: StudyProtocolBody = {name: name.trim(), description: description.trim(), steps: rows.map((row: StepRow) => row.step), show_progress: showProgress};
    const locked = (saved !== null) && saved.locked;
    const dirty  = !sameValue(body, (saved === null) ? PROTOCOL_NEW : protocolBody(saved));

    // Closing or reloading the tab with unsaved changes asks first, as the back arrow does
    useEffect(() => {
        if (!dirty) return;
        const warn = (event: BeforeUnloadEvent): void => { event.preventDefault(); };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty]);

    // --------------------------------------------------------------------------------
    // Actions
    // --------------------------------------------------------------------------------
    // Send the draft whole (a new protocol then moves to its own address, and opens there as saved)
    const onSave = (): void => {
        save.mutate({id: (saved === null) ? null : saved.id, body}, {onSuccess: (now: StudyProtocol) => {
            if (saved === null) navigate(`${PROTOCOLS_PATH}/${now.id}`, {replace: true});
            setSaved(now);
        }});
    };

    // Lock the saved protocol, or unlock it after asking
    const onLock = (current: StudyProtocol, lockIt: boolean): void => {
        if (!lockIt && !window.confirm("Unlock this protocol so it can be changed?")) return;
        lock.mutate({id: current.id, locked: lockIt}, {onSuccess: setSaved});
    };

    // Copy the saved protocol, and open the copy
    const onDuplicate = (current: StudyProtocol): void => {
        duplicate.mutate(current.id, {onSuccess: (copy: StudyProtocol) => navigate(`${PROTOCOLS_PATH}/${copy.id}`)});
    };

    // Delete the saved protocol after asking, and go back to the list
    const onDelete = (current: StudyProtocol): void => {
        if (!window.confirm(`Delete "${current.name}"? This can't be undone.`)) return;
        remove.mutate(current.id, {onSuccess: () => navigate(PROTOCOLS_PATH)});
    };

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <>
            <AdminPageHeader
                actions      = {
                    <>
                        {dirty ? <Pill value="Unsaved changes" variant="paused" /> : null}
                        {(saved === null) ? null : (
                            <>
                                <AdminButton disabled={busy || dirty} iconLeft={locked ? <LuLockOpen aria-hidden="true" size={14} /> : <LuLock aria-hidden="true" size={14} />} onClick={() => onLock(saved, !locked)} size="sm" title={dirty ? "Save the changes first" : undefined} variant="outline">
                                    {locked ? "Unlock" : "Lock"}
                                </AdminButton>
                                <AdminButton disabled={busy || dirty} iconLeft={<LuCopy aria-hidden="true" size={14} />} onClick={() => onDuplicate(saved)} size="sm" title={dirty ? "Save the changes first" : undefined} variant="outline">Duplicate</AdminButton>
                                <AdminButton disabled={busy || locked} iconLeft={<LuTrash2 aria-hidden="true" size={14} />} onClick={() => onDelete(saved)} size="sm" title={locked ? "Unlock it before deleting it" : undefined} variant="outline">Delete</AdminButton>
                            </>
                        )}
                        <AdminButton disabled={busy || locked || !dirty || (body.name === "")} iconLeft={<LuSave aria-hidden="true" size={14} />} onClick={onSave} size="sm" variant="primary">
                            {save.isPending ? "Saving..." : "Save"}
                        </AdminButton>
                    </>
                }
                backTo       = {PROTOCOLS_PATH}
                confirmLeave = {dirty ? PROTOCOL_LEAVE_QUESTION : undefined}
                subtitle     = "The steps of one study session, in the order a participant meets them."
                title        = {(saved === null) ? "New protocol" : saved.name}
            />

            {/* Extra room under the timeline, so its last steps can scroll up to mid-screen */}
            <div className="mx-auto flex max-w-[1100px] flex-col gap-6 px-4 pb-[35vh] pt-6 md:px-6">
                {/* -------------------------------------------------------------------------------- */}
                {/* Locked Notice */}
                {/* -------------------------------------------------------------------------------- */}
                {locked ? (
                    <div className="flex items-center gap-3 rounded-xl border border-admin-border bg-admin-accentSoft px-4 py-3 text-sm text-admin-accent2">
                        <LuLock aria-hidden="true" className="shrink-0" size={18} />
                        This protocol is locked, so it can't be changed. Duplicate it to make a changed version, or unlock it.
                    </div>
                ) : null}

                {/* -------------------------------------------------------------------------------- */}
                {/* Details */}
                {/* -------------------------------------------------------------------------------- */}
                <section className="flex flex-col gap-4 rounded-xl border border-admin-border bg-admin-panel px-4 py-4 shadow-sm">
                    <StepSetting hint="What the study pages list it by. No two protocols share a name." label="Name" layout="beside">
                        <input className={STEP_FIELD_CLASS} disabled={locked || busy} maxLength={PROTOCOL_NAME_MAX_CHARS} onChange={(event: ChangeEvent<HTMLInputElement>) => setName(event.target.value)} placeholder="Order A (cues first)" type="text" value={name} />
                    </StepSetting>
                    <StepSetting hint="Your own notes on what it is for. Participants never see them." label="Notes" layout="beside">
                        <textarea className={STEP_FIELD_CLASS} disabled={locked || busy} onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setDescription(event.target.value)} rows={2} value={description} />
                    </StepSetting>
                    <StepSetting hint={'The participant\'s screen shows how far along they are, such as "Part 3 of 10".'} label="Show participants their progress">
                        <AdminSwitch checked={showProgress} disabled={locked || busy} label="Show participants their progress" onChange={setShowProgress} />
                    </StepSetting>
                </section>

                {/* -------------------------------------------------------------------------------- */}
                {/* Timeline */}
                {/* -------------------------------------------------------------------------------- */}
                <section className="flex flex-col gap-3">
                    <SectionHeader subtitle="Click a step to open its settings. The arrows move it, and the buttons under the list add one." title={`Timeline (${rows.length} ${(rows.length === 1) ? "step" : "steps"})`} />
                    <ProtocolTimeline disabled={locked || busy} library={library} onChange={setRows} rows={rows} />
                </section>
            </div>
        </>
    );
}
