/* Page header: profile menu, page title, and the caregiver settings link.
--------------------------------------------------------------------------------
`@frontend/src/components/Header`

Staff on the Monitor page and its tools, and researchers on the Monitor pages
they can open, get the admin header instead (`AdminHeader`): the same profile
menu and "Monitor" title, with a tab for each of those pages.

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
import { usesAdminHeader } from "@/routes/Protected";
import AdminHeader, { adminTabs } from "./AdminHeader";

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

    // Staff and researchers on the Monitor pages: the admin header, with a tab for each page they can open
    const tabs = adminTabs(account.user.is_staff);
    if (usesAdminHeader(account) && tabs.some(({covers}) => covers.includes(pathname))) {
        return (
            <AdminHeader
                isCare       = {isCare}
                pathname     = {pathname}
                showSettings = {Boolean(isCare && profile.account)}
                tabs         = {tabs}
                title        = {TITLES["/admin"]}
                user         = {account.user}
            />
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
