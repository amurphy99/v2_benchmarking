/* One participant's card on the Accounts (participant settings) page.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/participants/ParticipantCard`

Display mode is laid out to be read at a glance. The top row has the name, then
the kind of account and the chat language as a pill and a colored badge, with
the avatar under them. One line lists the on/off settings: a setting that is on
is dark with a green dot, and one that is off is faint. The bottom row has how
many chats they have had and when the last one was.

Edit opens the same card in edit mode: the settings controls, plus a
new-password field for staff. Changes stay on the card until Save, which sends
them in one request. The card returns to display mode only once the backend
confirms the save. Staff and researchers can also change whether the login is a
study account.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";

// From this project
import type { AdminProfile, User         } from "@/api";
import      { useAuth                    } from "@/context/AuthProvider";
import      { useUpdateAdminProfile      } from "@/hooks/queries/useAdminProfiles";
import      { getAvatarEntry             } from "@/pages/common/avatar/avatarRegistry";
import      { isStaffOrResearcher        } from "@/routes/Protected";
import      { dateFormat, dateFormatLong } from "@/utils/styling/numFormatting";
import      { formatTimeAgo              } from "../chat_lists/timeGrouping";
import      { Pill                       } from "../ui/Pill";

// Card pieces
import      { AccountKindPill             } from "./AccountKindPill";
import      { EditableCard                } from "./EditableCard";
import      { LanguageBadge, languageCode } from "./LanguageBadge";
import      { NewPasswordField            } from "./NewPasswordField";
import type { ParticipantDraft            } from "./ParticipantSettingsFields";
import      { ParticipantSettingsFields   } from "./ParticipantSettingsFields";
import      { profileKind                 } from "./accountKinds";

// One on/off setting on the card: its name on the card, its full name, and whether it is on
type ShownSwitch = {short: string; label: string; on: boolean};


// ================================================================================
// Participant Card
// ================================================================================
// Card with the participant's name, kind, language, settings, and chat activity, editable in place
export function ParticipantCard({participant}: {
    participant : AdminProfile;   // Participant shown, as last saved
}): ReactElement {
    const account = useAuth().account;
    const isStaff = account.user.is_staff;
    const update  = useUpdateAdminProfile();

    // Staff and researchers decide which logins are study accounts
    const canSetStudyAccount = isStaffOrResearcher(account);

    // Latest chat (null before their first)
    const lastChat = (participant.last_chat_at === null) ? null : new Date(participant.last_chat_at);

    // On/off settings, in the card's order (being a study account shows as the card's kind instead)
    const switches: ShownSwitch[] = [
        {short: "Recording",  label: "Save chat audio automatically", on: participant.save_audio_by_default },
        {short: "Biomarkers", label: "Biomarker analysis",            on: participant.run_biomarkers        },
        {short: "Analysis",   label: "Post-chat analysis",            on: participant.run_post_chat_analysis},
        {short: "Debug",      label: "Debug mode",                    on: participant.debug_mode            },
    ];

    // --------------------------------------------------------------------------------
    // Draft
    // --------------------------------------------------------------------------------
    // Edit mode, the draft settings, and a typed new password ("" keeps the current one)
    const [editing,  setEditing ] = useState<boolean         >(false);
    const [draft,    setDraft   ] = useState<ParticipantDraft>(savedSettings(participant));
    const [password, setPassword] = useState<string          >("");

    // Something differs from what is saved
    const saved   = savedSettings(participant);
    const changed =
        (draft.save_audio_by_default  !== saved.save_audio_by_default)  ||
        (draft.run_biomarkers         !== saved.run_biomarkers)         ||
        (draft.run_post_chat_analysis !== saved.run_post_chat_analysis) ||
        (draft.debug_mode             !== saved.debug_mode)             ||
        (draft.study_account          !== saved.study_account)          ||
        (draft.language               !== saved.language)               ||
        (draft.modelChoice            !== saved.modelChoice)            ||
        (password                     !== "");

    // Start a fresh draft from the saved values
    const startEditing = (): void => {
        setDraft(savedSettings(participant));
        setPassword("");
        setEditing(true);
    };

    // Send the settings (and the password only when one was typed), then leave edit mode once saved
    const save = (): void => {
        const body = (password === "") ? draft : {...draft, password};
        update.mutate({id: participant.id, body}, {onSuccess: () => setEditing(false)});
    };

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <EditableCard
            name     = {participantName(participant.user)}
            username = {participant.user.username}
            editing  = {editing}
            canSave  = {changed}
            saving   = {update.isPending}
            onEdit   = {startEditing}
            onCancel = {() => setEditing(false)}
            onSave   = {save}

            // Kind of account and chat language, with the avatar under them
            badge = {
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <div className="flex items-center gap-1.5">
                        <AccountKindPill kind={profileKind(participant)} />
                        <LanguageBadge   code={languageCode(participant.language)} />
                    </div>
                    <span className="pr-1 text-xs font-medium text-admin-text/80">{getAvatarEntry(participant.modelChoice).label}</span>
                </div>
            }

            // Chat count, then the latest chat (only the count before their first chat)
            footer = {
                <div className="flex flex-wrap items-center gap-1.5">
                    <Pill value={<><span className="text-admin-text">{participant.chat_count}</span> <span className="font-normal">{(participant.chat_count === 1) ? "chat" : "chats"}</span></>} />
                    {(lastChat !== null) ? (
                        <span title={dateFormatLong.format(lastChat)}>
                            <Pill label="Last chat" value={<><span className="text-admin-text">{formatTimeAgo(lastChat)}</span><span className="ml-2 font-normal opacity-70">{dateFormat.format(lastChat)}</span></>} />
                        </span>
                    ) : null}
                </div>
            }
        >
            {editing ? (
                <div className="flex flex-col gap-4">
                    <ParticipantSettingsFields draft={draft} disabled={update.isPending} canSetStudyAccount={canSetStudyAccount} onChange={setDraft} />
                    {isStaff ? <NewPasswordField value={password} disabled={update.isPending} fromEnv={participant.password_from_env} onChange={setPassword} /> : null}
                </div>
            ) : (
                // On/off settings: dark with a green dot when on, faint with a hollow dot when off
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs">
                    {switches.map(({short, label, on}: ShownSwitch) => (
                        <span key={short} title={`${label}: ${on ? "on" : "off"}`} className={`inline-flex items-center gap-1.5 ${on ? "font-medium text-admin-text" : "text-admin-subtext/50"}`}>
                            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${on ? "bg-status-live" : "border border-admin-borderStrong"}`} />
                            {short}<span className="sr-only">{on ? " on" : " off"}</span>
                        </span>
                    ))}
                </div>
            )}
        </EditableCard>
    );
}


// The participant's saved settings, in the shape the draft uses
function savedSettings(participant: AdminProfile): ParticipantDraft {
    return {
        save_audio_by_default  : participant.save_audio_by_default,
        run_biomarkers         : participant.run_biomarkers,
        run_post_chat_analysis : participant.run_post_chat_analysis,
        debug_mode             : participant.debug_mode,
        study_account          : participant.study_account,
        language               : participant.language,
        modelChoice            : participant.modelChoice,
    };
}

// Name to show for an account (operational logins may have no first or last name)
export function participantName(user: User): string {
    return `${user.first_name} ${user.last_name}`.trim() || user.username;
}
