/* Settings switches, language, and avatar for a participant card in edit mode.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/participants/ParticipantSettingsFields`

The controls only change the card's draft; nothing reaches the backend until the
card's Save. Every control is disabled while that save runs. The study-account
switch is shown only to staff and researchers: the backend refuses that change
from anyone else.

*/
import type { ChangeEvent, ReactElement } from "react";
import      { useId                     } from "react";

// From this project
import type { AdminProfile, AvatarModelChoice, LanguageChoice } from "@/api";
import      { AVATAR_MODEL_CHOICES, LANGUAGE_CHOICES          } from "@/api";
import      { getAvatarEntry, hasAvatarEntry                  } from "@/pages/common/avatar/avatarRegistry";
import      { AdminSwitch                                     } from "../ui/AdminSwitch";

// The settings a participant card edits, as the backend names them
export type ParticipantDraft = Pick<AdminProfile, "save_audio_by_default" | "run_biomarkers" | "run_post_chat_analysis" | "debug_mode" | "study_account" | "language" | "modelChoice">;

// One yes/no setting: the draft field its switch changes, and the text beside the switch
type ParticipantSwitch = {key: "save_audio_by_default" | "run_biomarkers" | "run_post_chat_analysis" | "debug_mode" | "study_account"; label: string; hint: string};

// Yes/no settings, in the order the card shows them
const PARTICIPANT_SWITCHES: ParticipantSwitch[] = [
    {key: "save_audio_by_default",  label: "Save chat audio automatically", hint: "Each new chat starts with this. You can still change it during a live chat."},
    {key: "run_biomarkers",         label: "Run biomarker analysis",        hint: "Scores their speech for biomarkers during each chat. Applies to chats that start after you save."},
    {key: "run_post_chat_analysis", label: "Run post-chat analysis",        hint: "After each chat, the LLM writes a summary and notes its topics, sentiment, and risk level. Applies to chats that end after you save."},
    {key: "debug_mode",             label: "Debug mode",                    hint: "Their chat page shows the debug panel and live timing, and their chats are marked as debug sessions. Applies to chats that start after you save."},
];

// The account-type switch, which only staff and researchers get
const STUDY_ACCOUNT_SWITCH: ParticipantSwitch = {key: "study_account", label: "Study account", hint: "Their login opens only the study session page, and can't read the account's past chats or recordings (participants share it). Applies the next time their page loads."};

// Avatars that can be picked (reserved choices stay hidden until their avatar is built)
const PICKABLE_AVATARS = AVATAR_MODEL_CHOICES.filter(hasAvatarEntry);

// Shared dropdown styling
const SELECT_CLASS = "mt-1 w-full rounded-md border border-admin-border bg-admin-panel px-3 py-2 text-sm text-admin-text";

// English language names ("de-DE" reads "German (Germany)", and the code "de" reads "German")
export const LANGUAGE_NAMES = new Intl.DisplayNames(["en"], {type: "language"});


// --------------------------------------------------------------------------------
// Participant Settings Fields
// --------------------------------------------------------------------------------
// Settings switches plus language and avatar dropdowns, editing one draft
export function ParticipantSettingsFields({draft, disabled, canSetStudyAccount, onChange}: {
    draft              : ParticipantDraft;                     // Current draft values
    disabled           : boolean;                              // A save is running
    canSetStudyAccount : boolean;                              // Show the study-account switch (staff and researchers)
    onChange           : (draft: ParticipantDraft) => void;    // Replace the draft with one setting changed
}): ReactElement {
    // Ids tying the labels to their controls
    const languageId = useId();
    const avatarId   = useId();

    // The switches this user gets
    const switches = canSetStudyAccount ? [...PARTICIPANT_SWITCHES, STUDY_ACCOUNT_SWITCH] : PARTICIPANT_SWITCHES;

    return (
        <div className="flex flex-col gap-4">
            {/* Yes/no settings */}
            {switches.map((setting: ParticipantSwitch) => (
                <div key={setting.key} className="flex items-start justify-between gap-4">
                    <div>
                        <div className="text-sm font-medium text-admin-text">{setting.label}</div>
                        <div className="text-xs text-admin-subtext mt-0.5">{setting.hint}</div>
                    </div>
                    <AdminSwitch
                        checked  = {draft[setting.key]}
                        onChange = {(checked: boolean) => onChange({...draft, [setting.key]: checked})}
                        label    = {setting.label}
                        disabled = {disabled}
                    />
                </div>
            ))}

            {/* Language their chats will use */}
            <div>
                <label htmlFor={languageId} className="text-sm font-medium text-admin-text">Language</label>
                <select
                    id        = {languageId}
                    value     = {draft.language}
                    disabled  = {disabled}
                    onChange  = {(event: ChangeEvent<HTMLSelectElement>) => onChange({...draft, language: event.target.value as LanguageChoice})}
                    className = {SELECT_CLASS}
                >
                    {LANGUAGE_CHOICES.map((choice: LanguageChoice) => <option key={choice} value={choice}>{languageLabel(choice)}</option>)}
                </select>
                <div className="text-xs text-admin-subtext mt-1">Their chats run in it where the chat type has it, and in US English otherwise.</div>
            </div>

            {/* Avatar on their web chat page */}
            <div>
                <label htmlFor={avatarId} className="text-sm font-medium text-admin-text">Avatar</label>
                <select
                    id        = {avatarId}
                    value     = {draft.modelChoice}
                    disabled  = {disabled}
                    onChange  = {(event: ChangeEvent<HTMLSelectElement>) => onChange({...draft, modelChoice: event.target.value as AvatarModelChoice})}
                    className = {SELECT_CLASS}
                >
                    {PICKABLE_AVATARS.map((choice: AvatarModelChoice) => <option key={choice} value={choice}>{getAvatarEntry(choice).label}</option>)}
                </select>
                <div className="text-xs text-admin-subtext mt-1">Shown the next time their chat page opens.</div>
            </div>
        </div>
    );
}


// Name to show for a participant's chat language
export function languageLabel(language: LanguageChoice): string {
    return LANGUAGE_NAMES.of(language) ?? language;
}
