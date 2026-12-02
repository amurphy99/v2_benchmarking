/* Page header: profile menu, page title, and the caregiver settings link.
--------------------------------------------------------------------------------
`@frontend/src/components/Header`

Staff on the Monitor page and its tools (Studies, Activity Instructions, Map Task
Maps, Accounts) get the admin version: the same profile menu and "Monitor" title,
with tabs for Chat History and each of those tools. A researcher gets the admin
version too, with only the tabs they can open: Chat History, Studies, and the
Accounts page under the name "Participants" (it shows them only their own
participants' settings). The Studies tab covers each of the main study pages,
which have tabs of their own under this header (`StudyPageHeader`).

*/
import { NavLink, useLocation } from "react-router-dom";
import { useEffect, useState             } from "react";

import { useAuth    } from "@/context/AuthProvider";
import GoalModal              from "@/components/modals/GoalModal";
import CaregiverSettingsModal from "@/components/modals/CaregiverSettingsModal";
import ProfileInfo            from "@/pages/common/user-info/ProfileInfo";
import { Icon } from "@iconify/react/dist/iconify.js";
import { Profile } from "@/api";
import { useProfile } from "@/hooks/queries/useProfile";
import { Spinner } from "react-bootstrap";
import type { IconType } from "react-icons";
import { LuClipboardList, LuFlaskConical, LuMap, LuMessagesSquare, LuSettings2, LuUsers } from "react-icons/lu";
import { STUDY_PAGES     } from "@/pages/admin/study/components/StudyPageHeader";
import { usesAdminHeader } from "@/routes/Protected";

// The main study pages' addresses (the Studies tab opens the first, and covers them all)
const STUDY_PATHS = STUDY_PAGES.map((page: {to: string; label: string}) => page.to);

// One tab of the admin header: the page it opens, and every page that shows this tab marked
type AdminTab = {to: string; covers: string[]; label: string; icon: IconType};

// The admin header's pages, in order, each with its icon (staff see the admin header on each of them)
// (`researcherLabel`: what a researcher's tab for the page is called, or null for a page only staff open)
const ADMIN_NAV: (AdminTab & {researcherLabel: string | null})[] = [
    {to: "/admin",                 covers: ["/admin"],                 label: "Chat History",          researcherLabel: "Chat History", icon: LuMessagesSquare},
    {to: STUDY_PATHS[0],           covers: STUDY_PATHS,                label: "Studies",               researcherLabel: "Studies",      icon: LuFlaskConical  },
    {to: "/admin/chat/activities", covers: ["/admin/chat/activities"], label: "Activity Instructions", researcherLabel: null,           icon: LuClipboardList },
    {to: "/admin/map-task/maps",   covers: ["/admin/map-task/maps"],   label: "Map Task Maps",         researcherLabel: null,           icon: LuMap           },
    {to: "/admin/participants",    covers: ["/admin/participants"],    label: "Accounts",              researcherLabel: "Participants", icon: LuUsers         },
];

// The admin header's tabs for one user: every page for staff, and a researcher's own pages under their names
function adminTabs(isStaff: boolean): AdminTab[] {
    if (isStaff) return ADMIN_NAV;
    return ADMIN_NAV.flatMap(({to, covers, researcherLabel, icon}): AdminTab[] => (researcherLabel === null) ? [] : [{to, covers, label: researcherLabel, icon}]);
}

// One admin header tab's look (on a span inside the link: Bootstrap's link color and underline beat Tailwind's on the link itself)
function adminTabClass(isActive: boolean): string {
    const base = "flex items-center justify-center gap-2 whitespace-nowrap rounded-xl sm:rounded-full px-3 sm:px-4 py-2 text-sm sm:text-base font-medium transition-colors";
    return isActive ? `${base} bg-admin-panel text-admin-accent2 shadow-sm ring-1 ring-admin-border` : `${base} text-admin-subtext hover:bg-admin-panel/70 hover:text-admin-text`;
}

// Page title
const TITLES: Record<string, string> = {
    "/"             : "Dashboard",
    "/dashboard"    : "Dashboard",
    "/progress"     : "Progress Summary",
    "/chatDetails"  : "Single Chat Analysis",
    "/chat"         : "Chat",
    "/history"      : "Chat History",
    "/schedule"     : "Schedule",
    "/goal"         : "Goal",
    "/album"        : "Chat Album",
    "/week"         : "Weekly Summary",
    "/day"          : "Daily Summary",
    "/settings"     : "Settings",
    "/analysis"     : "Analysis",
    "/analysis/flagged"     : "Flagged Biomarkers",
    "/transcript"   : "Transcript",
    "/practice"     : "Practice",
    "/alert"        : "Alerts",
    "/admin"        : "Monitor",
    "/profile"      : "Profile",
    default         : "Cognibot",
};

const SHOW_HEADER: string[] = ["/chat", "/album", "/analysis", "/analysis/flagged", "/goal", 
    "/practice", "/schedule", "/alert", "/settings", "/profile", "/admin"]
const SIMPLE_HEADER: string[] = ["/history", "/dashboard", "/chatDetails", "/v2", "/progress"]

// ====================================================================
// Header
// ====================================================================
export default function Header() {
    const { account } = useAuth();
    const { data: profile, isLoading } = useProfile();
    const isCare = account.role == "caregiver";
    const { pathname } = useLocation();
    const [showModal, setShowModal] = useState(false);

    useEffect(() => {
        window.scrollTo(0, 0)
    }, [pathname])

    if (isLoading) {
        return <Spinner />;
    }

    const title  = TITLES[pathname] ?? TITLES.default;

    // Staff and researchers on the Monitor pages: the admin header, with a link to each page they can open
    const tabs = adminTabs(account.user.is_staff);
    if (usesAdminHeader(account) && tabs.some(({covers}) => covers.includes(pathname))) {
        return (
            <header className="border-b border-admin-border bg-admin-panel text-admin-text">
                <div className="grid grid-cols-[1fr_auto] xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2 px-4 md:px-6 py-2.5">
                    {/* Profile menu and the section's name */}
                    <div className="flex items-center gap-3">
                        <ProfileInfo isCare={isCare} user={account.user} variant="admin" />
                        <h1 className="m-0 text-2xl md:text-3xl font-semibold whitespace-nowrap" style={{fontFamily: "inherit"}}>{TITLES["/admin"]}</h1>
                    </div>

                    {/* The user's Monitor pages (a tab is marked on the pages it covers, not on the pages under them) */}
                    <nav aria-label="Monitor pages" className="col-span-2 row-start-2 xl:col-span-1 xl:col-start-2 xl:row-start-1 w-full sm:w-auto sm:justify-self-center grid grid-cols-2 sm:flex sm:flex-wrap sm:justify-center gap-1 rounded-2xl sm:rounded-full border border-admin-border bg-admin-muted p-1">
                        {tabs.map(({to, covers, label, icon: TabIcon}) => (
                            <NavLink key={to} to={to} end style={{textDecoration: "none"}}>
                                <span className={adminTabClass(covers.includes(pathname))}><TabIcon aria-hidden="true" size={18} className="hidden sm:block" /> {label}</span>
                            </NavLink>
                        ))}
                    </nav>

                    {/* Settings */}
                    {(isCare && profile.account) ? (
                        <NavLink to="/settings" className="col-start-2 row-start-1 xl:col-start-3 justify-self-end flex items-center gap-2 rounded-md px-3 py-2 text-admin-subtext! hover:bg-admin-muted" style={{textDecoration: "none"}}>
                            <LuSettings2 aria-hidden="true" size={23} className="text-admin-subtext" />
                            <span>Settings</span>
                        </NavLink>
                    ) : null}
                </div>
            </header>
        );
    }

    // Return UI component
    if (SIMPLE_HEADER.includes(pathname)) {
        return (
            <header className={"flex items-center gap-3 md:gap-6 px-[1rem] md:px-[2rem] py-[1rem]"}>
                <NavLink to="/v2" style={{ color: "black", textDecoration: "none" }}>
                    <h1>CogniBot</h1>
                </NavLink>
                <div className={`ml-auto flex items-center gap-3`}>
                    <NavLink to="/history" style={{ color: "black" }}>
                        <h4>History</h4>
                    </NavLink>
                    <NavLink to="/dashboard" style={{ color: "black" }}>
                        <h4>Dashboard</h4>
                    </NavLink>
                </div>
            </header>
        )
    }
    if (SHOW_HEADER.includes(pathname)) {
        return (
        <header className={"flex items-center gap-3 md:gap-6 px-[1rem] md:px-[2rem] py-[1rem]"}>
            <ProfileInfo isCare={isCare} user={account.user} />
            <h1 className="text-3xl md:text-4xl whitespace-nowrap"><b> {title} </b></h1>
            {account ? 
            <div className={`ml-auto flex items-center gap-3`}>

                {/* Right Side Icons */}
                {
                    isCare && profile.account ? 
                    <NavLink to="/settings">
                        <Icon icon="fluent-color:settings-28" width={"3rem"} height={"3rem"} />
                    </NavLink> : null
                }
                
                
            </div>
            : null}

            {/* Modal */}
            {isCare ? 
                <CaregiverSettingsModal show={showModal} onHide={() => setShowModal(false)} /> : 
                <GoalModal              show={showModal} onHide={() => setShowModal(false)} />
            }

        </header>
        );
    } else {
        return (null);
    }
}
