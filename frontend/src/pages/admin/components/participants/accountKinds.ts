/* The kinds of account on the Accounts page, and how each one is drawn.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/participants/accountKinds`

A participant's login is either an ordinary participant or a study account
(`AdminProfile.study_account`). Every other login on the page is a caregiver or
a researcher (`AdminCaregiver.role`). Each kind has one name, icon, and color,
shared by the pill on its cards and by its chip in the page's filter.

*/
import type { IconType                                                    } from "react-icons";
import      { LuFlaskConical, LuHeartHandshake, LuMicroscope, LuUserRound } from "react-icons/lu";

// From this project
import type { AdminCaregiver, AdminProfile } from "@/api";

// The kinds of account, in the order the filter lists them
export const ACCOUNT_KINDS = ["participant", "study", "caregiver", "researcher"] as const;

// One of those kinds
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

// One kind's names, icon, and pill colors
type AccountKindLook = {
    label     : string;     // On one account's pill
    plural    : string;     // On the filter's chip
    icon      : IconType;   // Beside either name
    className : string;     // Pill colors: a light fill, dark text, and a border
};

// How each kind is drawn (a study account has the Studies tab's flask)
export const ACCOUNT_KIND_LOOKS: Record<AccountKind, AccountKindLook> = {
    participant : {label: "Participant",   plural: "Participants",   icon: LuUserRound,      className: "bg-admin-muted text-admin-subtext border-admin-border"         },
    study       : {label: "Study account", plural: "Study accounts", icon: LuFlaskConical,   className: "bg-violet-50 text-violet-800 border-violet-200"                },
    caregiver   : {label: "Caregiver",     plural: "Caregivers",     icon: LuHeartHandshake, className: "bg-sky-50 text-sky-800 border-sky-200"                         },
    researcher  : {label: "Researcher",    plural: "Researchers",    icon: LuMicroscope,     className: "bg-admin-accentSoft text-admin-accent2 border-admin-accent/30" },
};


// --------------------------------------------------------------------------------
// The Kind of One Account
// --------------------------------------------------------------------------------
// The kind of a participant's login
export function profileKind(profile: AdminProfile): AccountKind {
    return profile.study_account ? "study" : "participant";
}

// The kind of a login with no profile (an older role than these two is drawn as a caregiver)
export function caregiverKind(caregiver: AdminCaregiver): AccountKind {
    return (caregiver.role === "researcher") ? "researcher" : "caregiver";
}
