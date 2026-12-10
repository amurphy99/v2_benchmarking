/* Monitor pages header: profile menu, title, and a tab for each page.
--------------------------------------------------------------------------------
`@frontend/src/components/AdminHeader`

Staff see a tab for Chat History and for each Monitor tool (Studies, Activity
Instructions, Accounts). Everyone else sees only the tabs they can open, and the
Accounts page under the name "Participants" (it shows them only their own
participants' settings): a researcher gets Chat History, Studies, and
Participants, and a caregiver Chat History and Participants. The Studies tab
covers each of the main study pages, which have tabs of their own under this
header (`StudyPageHeader`).

The tabs share the top row with the title for as long as they can. As the
window narrows, the row gives up room one step at a time (`useAdminHeaderFit`),
and the tabs move down to a second row only when nothing else is left to give.

*/
import type { ReactElement } from "react";
import type { IconType     } from "react-icons";
import      { NavLink      } from "react-router-dom";
import      { LuClipboardList, LuFlaskConical, LuMessagesSquare, LuSettings2, LuUsers } from "react-icons/lu";

// From this project
import type { Account, User     } from "@/api";
import      { STUDY_PAGES       } from "@/pages/admin/study/components/StudyPageHeader";
import        ProfileInfo         from "@/pages/common/user-info/ProfileInfo";
import      { useAdminHeaderFit } from "./useAdminHeaderFit";

// The main study pages' addresses (the Studies tab opens the first, and covers them all)
const STUDY_PATHS = STUDY_PAGES.map((page: {to: string; label: string}): string => page.to);

// One tab of the admin header: the page it opens, and every page that shows this tab marked
type AdminTab = {to: string; covers: string[]; label: string; icon: IconType};

// One Monitor page: its tab (`label` is staff's name) and its name for researchers and caregivers
// (null where that account can't open the page; each must match the page's guard in App.jsx)
type AdminNavPage = AdminTab & {researcherLabel: string | null; caregiverLabel: string | null};

// The admin header's pages in order, with their icons (staff see the admin header on each of them)
const ADMIN_NAV: AdminNavPage[] = [
    {to: "/admin",                 covers: ["/admin"],                 label: "Chat History",          researcherLabel: "Chat History", caregiverLabel: "Chat History", icon: LuMessagesSquare},
    {to: STUDY_PATHS[0],           covers: STUDY_PATHS,                label: "Studies",               researcherLabel: "Studies",      caregiverLabel: null,           icon: LuFlaskConical  },
    {to: "/admin/chat/activities", covers: ["/admin/chat/activities"], label: "Activity Instructions", researcherLabel: null,           caregiverLabel: null,           icon: LuClipboardList },
    {to: "/admin/participants",    covers: ["/admin/participants"],    label: "Accounts",              researcherLabel: "Participants", caregiverLabel: "Participants", icon: LuUsers         },
];


// --------------------------------------------------------------------------------
// Tabs
// --------------------------------------------------------------------------------
// Tabs for one user: every page for staff, and each other account's own pages under its names
export function adminTabs(account: Account): AdminTab[] {
    // This account's name for a page's tab
    // (any account but a patient's reads the caregiver column, as `IsCaregiver` lets it in)
    const nameFor = (page: AdminNavPage): string | null => {
        if (account.user.is_staff)         return page.label;
        if (account.role === "researcher") return page.researcherLabel;
        if (account.role !== "patient")    return page.caregiverLabel;
        return null;
    };

    // The pages it can open, each under that name
    return ADMIN_NAV.flatMap((page: AdminNavPage): AdminTab[] => {
        const label = nameFor(page);
        return (label === null) ? [] : [{to: page.to, covers: page.covers, label, icon: page.icon}];
    });
}

// One tab's look, on a span inside the link
// (Bootstrap's link color and underline beat Tailwind's on the link itself)
function adminTabClass(isActive: boolean): string {
    const base = "flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full px-3 text-base font-medium transition-colors";
    return isActive ? `${base} bg-admin-panel text-admin-accent2 shadow-sm ring-1 ring-admin-border` : `${base} text-admin-subtext hover:bg-admin-panel/70 hover:text-admin-text`;
}


// ================================================================================
// Admin Header
// ================================================================================
// Show the profile menu, the title, and a tab for each Monitor page the user can open
export default function AdminHeader({isCare, pathname, showSettings, tabs, title, user}: {
    // Signed-in user
    user   : User;     // Shown in the profile menu
    isCare : boolean;  // Adds the caregiver links to the profile menu

    // Row contents
    title        : string;      // Section name beside the profile menu
    tabs         : AdminTab[];  // Pages the user can open, in order
    pathname     : string;      // Page open now (its tab is marked)
    showSettings : boolean;     // Adds the caregiver settings link at the right
}): ReactElement {
    // Step of the top row that fits the header's width now
    const {fit, showTitle, showLabels, rowRef} = useAdminHeaderFit();

    // Tabs between two equal columns, so they stay centered until one side needs more room;
    // a cut-short title instead takes what the tabs leave, and the last step puts the tabs below
    const rowColumns = (fit === "shortTitle") ? "grid-cols-[minmax(0,1fr)_auto_auto]"        : "grid-cols-[1fr_auto_1fr]";
    const leftShrink = (fit === "shortTitle") ? "min-w-0"                                    : "";
    const navPlace   = (fit === "twoRows")    ? "col-span-3 row-start-2 justify-self-center" : "col-start-2 row-start-1";

    // Names beside the icons, kept for screen readers once the icons stand alone
    // (no transition: easing out of `sr-only`'s -1px margin would skew the fit's next measurement)
    const labelClass = showLabels ? "transition-none!" : "sr-only transition-none!";

    return (
        <header className="border-b border-admin-border bg-admin-panel px-4 md:px-6 py-2.5 text-admin-text">
            <div ref={rowRef} className={`relative grid items-center gap-y-2 ${rowColumns}`}>
                {/* Width probe (zero height, so the step the row shows never changes its size) */}
                <div data-fit-part="probe" className="absolute inset-x-0 top-0 h-0" />

                {/* Profile menu and the section's name */}
                <div data-fit-part="left" className={`col-start-1 row-start-1 flex items-center gap-3 pr-4 ${leftShrink}`}>
                    <div data-fit-part="profile" className="flex shrink-0"><ProfileInfo isCare={isCare} user={user} variant="admin" /></div>
                    <h1 data-fit-part="title" className={showTitle ? "m-0 min-w-0 truncate" : "sr-only"} style={{fontFamily: "inherit"}}>{title}</h1>
                </div>

                {/* The user's Monitor pages (a tab is marked on the pages it covers, not on the pages under them) */}
                <nav data-fit-part="nav" aria-label="Monitor pages" className={`${navPlace} flex items-center gap-1 rounded-full border border-admin-border bg-admin-muted p-1`}>
                    {tabs.map(({to, covers, label, icon: TabIcon}) => (
                        <NavLink key={to} to={to} end style={{textDecoration: "none"}} title={showLabels ? undefined : label}>
                            <span className={adminTabClass(covers.includes(pathname))}>
                                <TabIcon aria-hidden="true" className="shrink-0" size={18} />
                                <span data-fit-part="label" className={labelClass}>{label}</span>
                            </span>
                        </NavLink>
                    ))}
                </nav>

                {/* Caregiver settings (the box stays when empty, so the fit always finds it) */}
                <div data-fit-part="right" className="col-start-3 row-start-1 justify-self-end">
                    {showSettings ? (
                        <NavLink to="/settings" className="ml-4 flex items-center gap-2 rounded-md px-3 py-2 text-admin-subtext! hover:bg-admin-muted" style={{textDecoration: "none"}} title={showLabels ? undefined : "Settings"}>
                            <LuSettings2 aria-hidden="true" className="text-admin-subtext" size={23} />
                            <span data-fit-part="label" className={labelClass}>Settings</span>
                        </NavLink>
                    ) : null}
                </div>
            </div>
        </header>
    );
}
