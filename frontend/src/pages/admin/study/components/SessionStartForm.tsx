/* The Start session form: a study account, a protocol, and the participant.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/SessionStartForm`

Opens in place at the top of the Study Sessions page, with the table still
showing under it. A researcher picks one of their study accounts (one already
in a session can't be picked), picks a protocol, and types the participant's
ID. A pilot mark and notes are optional, and all three can be corrected
afterwards.

Three things are pointed out before anything starts, and none of them stops
it. A participant ID that already has a session is named with those sessions,
so a typing mistake is noticed. A protocol that isn't locked can still be
changed, which matters once real participants run it. A questionnaire or text
page with no translation into the account's language yet is named, because the
participant will see it in English.

The backend decides whether the session can start: the account must be free,
and every chat step of the protocol must run in the account's language. What it
refuses is shown here, in its own words, and the form stays as typed.

*/
import type { ChangeEvent, ReactElement } from "react";
import      { useState                  } from "react";
import      { LuX                       } from "react-icons/lu";

// From this project
import      { useStartStudySession                              } from "@/hooks/queries/useStudySessions";
import      { languageCode                                      } from "../../components/participants/LanguageBadge";
import      { languageLabel                                     } from "../../components/participants/ParticipantSettingsFields";
import      { AdminButton                                       } from "../../components/ui/AdminButton";
import      { AdminSwitch                                       } from "../../components/ui/AdminSwitch";
import      { contentLanguageName                               } from "../libraryLabels";
import      { stepSummary                                       } from "../protocolSteps";
import      { dayTime, SESSION_STANDING_LABELS, sessionStanding } from "../sessionStates";
import      { STEP_FIELD_CLASS, StepSetting                     } from "./StepSetting";
import type { AdminProfile, ContentLanguage, LibraryQuestionnaire, LibraryTextPage, ProtocolStep, StudyLibrary, StudyProtocol, StudySession, StudySessionSummary } from "@/api";

// Longest participant ID a session takes (`StudySession.participant_code` in the backend's models)
export const SESSION_CODE_MAX_CHARS = 64;

// A note under the fields: something to notice (it stops nothing), and why a start was refused
const START_NOTICE_CLASS  = "rounded-lg border-[1px] border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950";
const START_REFUSAL_CLASS = "rounded-lg border-[1px] border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900";


// ================================================================================
// Session Start Form
// ================================================================================
// The fields, what to notice about them, and the buttons that start the session or close the form
export function SessionStartForm({accounts, protocols, library, sessions, now, onStarted, onCancel}: {
    accounts  : AdminProfile[];                    // The caller's study accounts
    protocols : StudyProtocol[];                   // Every protocol there is
    library   : StudyLibrary;                      // Every questionnaire and text page, in each language it has
    sessions  : StudySessionSummary[];             // Every session the page lists (they say which accounts are busy, and which IDs are used)
    now       : number;                            // The current time, for when an earlier session was
    onStarted : (session: StudySession) => void;   // The session started
    onCancel  : () => void;                        // Close the form without starting
}): ReactElement {
    // What has been picked and typed so far ("" before an account or a protocol is picked)
    const [profileId,  setProfileId ] = useState<string >("");
    const [protocolId, setProtocolId] = useState<string >("");
    const [code,       setCode      ] = useState<string >("");
    const [pilot,      setPilot     ] = useState<boolean>(false);
    const [notes,      setNotes     ] = useState<string >("");
    const start = useStartStudySession();

    // --------------------------------------------------------------------------------
    // What the Choices Say
    // --------------------------------------------------------------------------------
    // The session each busy account is in, the picked protocol, and earlier sessions under the typed ID
    const running  = sessions.filter((session: StudySessionSummary) => session.status === "active");
    const busyWith = (account: AdminProfile): StudySessionSummary | undefined => running.find((session: StudySessionSummary) => session.profile === account.id);
    const protocol = protocols.find((entry: StudyProtocol) => String(entry.id) === protocolId);
    const typed    = code.trim();
    const earlier  = (typed === "") ? [] : sessions.filter((session: StudySessionSummary) => session.participant_code.toLowerCase() === typed.toLowerCase());

    // The picked protocol's steps with no copy in the account's content language ("de" for "de-DE")
    const account      = accounts.find((entry: AdminProfile) => String(entry.id) === profileId);
    const content      = (account === undefined) ? "" : languageCode(account.language);
    const untranslated = ((account === undefined) || (protocol === undefined)) ? [] : untranslatedSteps(protocol.steps, content, library);

    // Start it with what is filled in (the buttons wait while the backend decides)
    const ready   = (profileId !== "") && (protocolId !== "") && (typed !== "") && !start.isPending;
    const onStart = (): void => start.mutate({profile: Number(profileId), protocol: Number(protocolId), participant_code: typed, is_pilot: pilot, notes: notes.trim()}, {onSuccess: onStarted});

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <section aria-label="Start a session" className="rounded-xl border border-admin-border bg-admin-panel shadow-sm">
            <header className="flex items-center justify-between gap-3 border-b border-admin-border px-4 py-3">
                <h2 className="m-0! text-lg! font-semibold! text-admin-text">Start a session</h2>
                <button aria-label="Close the form" className="flex h-8 w-8 items-center justify-center rounded-full! text-admin-subtext hover:bg-admin-muted hover:text-admin-text" onClick={onCancel} title="Close" type="button">
                    <LuX aria-hidden="true" size={18} />
                </button>
            </header>

            <div className="flex flex-col gap-4 px-4 py-4">
                {/* -------------------------------------------------------------------------------- */}
                {/* Account, Protocol, and Participant */}
                {/* -------------------------------------------------------------------------------- */}
                <StepSetting hint="The login the participant's browser is signed in to. It runs one session at a time, in its own language." label="Study account" layout="beside">
                    <select aria-label="Study account" className={STEP_FIELD_CLASS} disabled={start.isPending} onChange={(event: ChangeEvent<HTMLSelectElement>) => setProfileId(event.target.value)} value={profileId}>
                        <option value="">Pick an account</option>
                        {accounts.map((account: AdminProfile) => {
                            const busy = busyWith(account);
                            return (
                                <option disabled={busy !== undefined} key={account.id} value={account.id}>
                                    {account.user.username} · {languageLabel(account.language)}{(busy === undefined) ? "" : ` · in a session (${busy.participant_code})`}
                                </option>
                            );
                        })}
                    </select>
                </StepSetting>

                <StepSetting hint="The steps the session runs. It keeps its own copy of them, so a later change to the protocol never reaches it." label="Protocol" layout="beside">
                    <select aria-label="Protocol" className={STEP_FIELD_CLASS} disabled={start.isPending} onChange={(event: ChangeEvent<HTMLSelectElement>) => setProtocolId(event.target.value)} value={protocolId}>
                        <option value="">Pick a protocol</option>
                        {protocols.map((entry: StudyProtocol) => (
                            <option key={entry.id} value={entry.id}>{entry.name} · {entry.steps.length} {(entry.steps.length === 1) ? "step" : "steps"}{entry.locked ? " · locked" : ""}</option>
                        ))}
                    </select>
                </StepSetting>

                <StepSetting hint="As it should appear in the data, such as P07. It can be corrected later." label="Participant ID" layout="beside">
                    <input aria-label="Participant ID" className={STEP_FIELD_CLASS} disabled={start.isPending} maxLength={SESSION_CODE_MAX_CHARS} onChange={(event: ChangeEvent<HTMLInputElement>) => setCode(event.target.value)} placeholder="P07" type="text" value={code} />
                </StepSetting>

                {/* -------------------------------------------------------------------------------- */}
                {/* Pilot and Notes */}
                {/* -------------------------------------------------------------------------------- */}
                <StepSetting hint="A trial run, not study data. The Study Sessions table marks it." label="Pilot session">
                    <AdminSwitch checked={pilot} disabled={start.isPending} label="Pilot session" onChange={setPilot} />
                </StepSetting>

                <StepSetting hint="Your own notes on the session. Participants never see them." label="Notes" layout="beside">
                    <textarea aria-label="Notes" className={STEP_FIELD_CLASS} disabled={start.isPending} onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setNotes(event.target.value)} rows={2} value={notes} />
                </StepSetting>

                {/* -------------------------------------------------------------------------------- */}
                {/* What to Notice, and Why a Start Was Refused */}
                {/* -------------------------------------------------------------------------------- */}
                {(accounts.length > 0) ? null : (
                    <div className={START_NOTICE_CLASS} role="status">
                        <span className="font-semibold">None of your participants' accounts is a study account yet.</span> Switch one on with "Study account" on the Participants page, and it will be listed here.
                    </div>
                )}
                {(earlier.length === 0) ? null : (
                    <div className={START_NOTICE_CLASS} role="status">
                        <span className="font-semibold">{typed} already has {(earlier.length === 1) ? "a session" : `${earlier.length} sessions`}.</span> Check the ID before starting:
                        <ul className="m-0! mt-1! list-disc pl-5!">
                            {earlier.map((session: StudySessionSummary) => (
                                <li key={session.id}>{session.protocol_name} on {session.username}, {dayTime(session.started_at, now)} ({SESSION_STANDING_LABELS[sessionStanding(session)].toLowerCase()}){session.is_pilot ? ", a pilot" : ""}</li>
                            ))}
                        </ul>
                    </div>
                )}
                {((protocol === undefined) || protocol.locked) ? null : (
                    <div className={START_NOTICE_CLASS} role="status">
                        <span className="font-semibold">{protocol.name} isn't locked,</span> so it can still be changed between sessions. Lock it on its designer page once it is final.
                    </div>
                )}
                {(untranslated.length === 0) ? null : (
                    <div className={START_NOTICE_CLASS} role="status">
                        <span className="font-semibold">{(untranslated.length === 1) ? "1 step has" : `${untranslated.length} steps have`} no {contentLanguageName(content)} translation yet,</span> so the participant will see {(untranslated.length === 1) ? "it" : "them"} in English:
                        <ul className="m-0! mt-1! list-disc pl-5!">
                            {untranslated.map((line: string) => <li key={line}>{line}</li>)}
                        </ul>
                    </div>
                )}
                {start.isError ? (
                    <div className={START_REFUSAL_CLASS} role="alert"><span className="font-semibold">This session can't start.</span> {start.error.message}</div>
                ) : null}

                {/* -------------------------------------------------------------------------------- */}
                {/* Buttons */}
                {/* -------------------------------------------------------------------------------- */}
                <div className="flex items-center justify-end gap-2">
                    <AdminButton disabled={start.isPending} onClick={onCancel} variant="outline">Cancel</AdminButton>
                    <AdminButton disabled={!ready} onClick={onStart} variant="primary">{start.isPending ? "Starting..." : "Start session"}</AdminButton>
                </div>
            </div>
        </section>
    );
}


// Name each step whose file has no copy in a content language yet ("Step 2: <title>")
// (as `lacks_translation` in the backend's `services/study/sessions.py` decides it)
function untranslatedSteps(steps: ProtocolStep[], content: string, library: StudyLibrary): string[] {
    // A language no session runs in gets no notice (the backend refuses to start it)
    if (!library.languages.some((language: ContentLanguage) => language === content)) return [];

    // A file removed since the protocol was saved has no translation to miss (the backend refuses that step)
    return steps.flatMap((step: ProtocolStep, index: number): string[] => {
        const file = (step.kind === "questionnaire") ? library.questionnaires.find((entry: LibraryQuestionnaire) => entry.id === step.questionnaire)
                   : (step.kind === "text_page")     ? library.text_pages.find    ((entry: LibraryTextPage     ) => entry.id === step.text_page    )
                   :                                   undefined;
        if ((file === undefined) || (content in file.translations)) return [];
        return [`Step ${index + 1}: ${stepSummary(step, library).title}`];
    });
}
