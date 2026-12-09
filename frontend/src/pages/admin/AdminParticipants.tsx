/* Participant settings, plus account links and new accounts for staff.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/AdminParticipants`

Lists the participants this user monitors as cards, most recent chat first:
every participant for staff, only the linked ones for a caregiver or a
researcher. A participant is a patient profile; caregivers and researchers own
no profile, so they never appear there. Each card edits in place: its Edit
button switches it to edit mode, and nothing is saved until that card's Save.

Staff also see a Caregivers and Researchers section, where each card's edit
mode adds or removes the participants that account monitors, plus a button to
the account creation page. Opened at `/admin/participants`: from the admin
header by staff (as "Accounts") and researchers (as "Participants"), and from
the Monitor page by a caregiver.

Chips in the header bar narrow the cards to one kind of account, one chat
language, or both (`components/participants/accountFilter`). They offer only
what the user's own accounts hold, so staff get every kind, a researcher only
participants and study accounts, and a user with nothing to narrow gets none.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";
import      { useNavigate  } from "react-router-dom";

// From this project
import type { AdminCaregiver, AdminProfile } from "@/api";
import      { useAuth                      } from "@/context/AuthProvider";
import      { useAdminCaregivers           } from "@/hooks/queries/useAdminAccounts";
import      { useAdminProfiles             } from "@/hooks/queries/useAdminProfiles";
import      { usesAdminHeader              } from "@/routes/Protected";

// Components
import      { AccountFilterBar } from "./components/participants/AccountFilterBar";
import      { CaregiverCard    } from "./components/participants/CaregiverCard";
import      { ParticipantCard  } from "./components/participants/ParticipantCard";
import type { AccountFilter    } from "./components/participants/accountFilter";
import      { AdminButton      } from "./components/ui/AdminButton";
import      { AdminPage        } from "./components/ui/AdminPage";
import      { AdminPageHeader  } from "./components/ui/AdminPageHeader";
import      { SectionHeader    } from "./components/ui/SectionHeader";
import      { ACCOUNT_FILTER_ANY, accountFilterChoices, matchesCaregiver, matchesProfile } from "./components/participants/accountFilter";


// ================================================================================
// Admin Participants
// ================================================================================
// Participant cards, plus caregiver and researcher cards for staff, filtered and edited in place
export function AdminParticipants(): ReactElement {
    const navigate    = useNavigate();
    const account     = useAuth().account;
    const isStaff     = account.user.is_staff;
    const adminHeader = usesAdminHeader(account);

    // Participants, and (staff only; the backend refuses everyone else) caregivers and researchers with their links
    const {data: participants, isLoading                    } = useAdminProfiles();
    const {data: caregivers,   isLoading: caregiversLoading } = useAdminCaregivers(isStaff);

    // --------------------------------------------------------------------------------
    // Account Filter
    // --------------------------------------------------------------------------------
    // The kind of account and language picked, and what there is to pick from
    const [filter, setFilter] = useState<AccountFilter>(ACCOUNT_FILTER_ANY);
    const choices    = accountFilterChoices(participants, caregivers);
    const filterable = (choices.kinds.length > 1) || (choices.languages.length > 1);
    const filtering  = (filter.kind !== null) || (filter.language !== null);

    // The cards that match (every card while nothing is picked)
    const shownParticipants = participants.filter((participant: AdminProfile)   => matchesProfile  (participant, filter));
    const shownCaregivers   = caregivers  .filter((caregiver:   AdminCaregiver) => matchesCaregiver(caregiver,   filter));

    // A filter hides a section it leaves empty, and says so when that is both of them
    const showCaregivers   = isStaff && (!filtering || (shownCaregivers.length   > 0));
    const showParticipants =            (!filtering || (shownParticipants.length > 0));

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <AdminPage contained={false}>
            {/* -------------------------------------------------------------------------------- */}
            {/* Page Header */}
            {/* -------------------------------------------------------------------------------- */}
            <AdminPageHeader
                title    = {isStaff ? "Accounts" : "Participant Settings"}
                subtitle = {isStaff
                    ? "Create accounts, choose which participants each caregiver and researcher monitors, and change each participant's settings."
                    : "Choose each of your participants' avatar, language, audio saving, and biomarker analysis."}
                backTo   = {adminHeader ? undefined : "/admin"}   // Staff and researchers move between Monitor pages with the admin header
                actions  = {isStaff ? <AdminButton variant="primary" size="sm" onClick={() => navigate("/admin/accounts/new")}>Create account</AdminButton> : undefined}
                filters  = {filterable ? <AccountFilterBar choices={choices} filter={filter} onChange={setFilter} /> : undefined}
            />

            <div className="mx-auto max-w-[1400px] px-4 md:px-6 pt-6 flex flex-col gap-6">
                {/* -------------------------------------------------------------------------------- */}
                {/* Caregivers and Researchers (staff only) */}
                {/* -------------------------------------------------------------------------------- */}
                {showCaregivers ? (
                    <section className="flex flex-col gap-3">
                        <SectionHeader title="Caregivers and Researchers" subtitle="Each one's Monitor pages show only the participants linked here." />
                        {caregiversLoading ? (
                            <p className="text-sm text-admin-subtext">Loading caregivers and researchers...</p>
                        ) : (caregivers.length === 0) ? (
                            <p className="text-sm text-admin-subtext">No caregivers or researchers yet. Create one with the Create account button.</p>
                        ) : (
                            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                                {shownCaregivers.map((caregiver: AdminCaregiver) => <CaregiverCard key={caregiver.id} caregiver={caregiver} participants={participants} />)}
                            </div>
                        )}
                    </section>
                ) : null}

                {/* -------------------------------------------------------------------------------- */}
                {/* Participants */}
                {/* -------------------------------------------------------------------------------- */}
                {showParticipants ? (
                    <section className="flex flex-col gap-3">
                        {isStaff ? <SectionHeader title="Participants" subtitle="Avatar, language, recording, and biomarker settings for each participant. Changes apply from their next chat." /> : null}
                        {isLoading ? (
                            <p className="text-sm text-admin-subtext">Loading participants...</p>
                        ) : (participants.length === 0) ? (
                            <p className="text-sm text-admin-subtext">{isStaff ? "No participants yet. Create one with the Create account button." : "No participants are linked to your account yet."}</p>
                        ) : (
                            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                                {shownParticipants.map((participant: AdminProfile) => <ParticipantCard key={participant.id} participant={participant} />)}
                            </div>
                        )}
                    </section>
                ) : null}

                {/* Nothing matches the filter */}
                {(!showCaregivers && !showParticipants) ? <p className="text-sm text-admin-subtext">No accounts match this filter. Pick All to see every account again.</p> : null}
            </div>
        </AdminPage>
    );
}
