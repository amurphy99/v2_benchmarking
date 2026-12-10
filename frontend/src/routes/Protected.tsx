/* Route guards that decide who may open each group of pages.
--------------------------------------------------------------------------------
`@frontend/src/routes/Protected`

There is no public signup, so a logged-out user only ever sees the login page.
A logged-in user lands on their study session (`/study`) when theirs is a study
account, on Monitor (`/admin`) when they can open it (staff, researchers, and
caregivers), and on the goal page otherwise. Staff can still open the caregiver
pages from the profile menu, and caregivers from their bottom bar.

A study account opens its study session and no other page: participants share
its login, so the pages that show an account's own chats stay closed to it (the
backend refuses the same requests). The study pages under `/admin/study` are
for staff and researchers (`IsResearcher`).

*/
import type { ReactElement                  } from "react";
import      { Navigate, Outlet, useLocation } from "react-router-dom";
import      { Spinner                       } from "react-bootstrap";

// From this project
import type { Account } from "@/api";
import      { useAuth } from "../context/AuthProvider";

// Where each kind of logged-in user starts
const MONITOR_LANDING_PATH = "/admin";
const STUDY_LANDING_PATH   = "/study";
const DEFAULT_LANDING_PATH = "/goal";


// --------------------------------------------------------------------------------
// Kinds of Account
// --------------------------------------------------------------------------------
// Whether the account is staff or a researcher (they run the studies)
export function isStaffOrResearcher(account: Account): boolean {
    return account.user.is_staff || (account.role === "researcher");
}

// Page a logged-in user starts on (anyone `IsCaregiver` lets into Monitor starts there)
function landingPath(account: Account): string {
    if (account.study_account)      return STUDY_LANDING_PATH;
    if (account.role !== "patient") return MONITOR_LANDING_PATH;
    return DEFAULT_LANDING_PATH;
}


// --------------------------------------------------------------------------------
// Login Guards
// --------------------------------------------------------------------------------
// Send `/` to the user's landing page, or to the login page when logged out
export function HomeRedirect(): ReactElement {
    const { account, loading, authComplete } = useAuth();

    if (loading || !authComplete) return <Spinner />;
    return account.user ? <Navigate to={landingPath(account)} replace /> : <Navigate to="/login" replace />;
}

// Users who are not logged in can only get to the login page, and a study account only to its study session
export function Protected(): ReactElement {
    const { account, loading, authComplete } = useAuth();
    const { pathname                       } = useLocation();

    if (loading || !authComplete) return <Spinner />;
    if (!account.user) return <Navigate to="/login" replace />;
    if (account.study_account && (pathname !== STUDY_LANDING_PATH)) return <Navigate to={STUDY_LANDING_PATH} replace />;

    return <Outlet />;
}

// Users who are logged in already can't get to the login page
export function Unprotected(): ReactElement {
    const { account, loading, authComplete } = useAuth();

    if (loading || !authComplete) return <Spinner />;
    return account.user ? <Navigate to={landingPath(account)} replace /> : <Outlet />;
}

// Only a study account opens the study session page (inside `Protected`, so the account is loaded)
export function IsStudyAccount(): ReactElement {
    const { account } = useAuth();
    return account.study_account ? <Outlet /> : <Navigate to={landingPath(account)} replace />;
}

// =======================================================================
// Patient / Caregiver
// =======================================================================
// Only caregivers can view
export function IsCaregiver() {
    const { account, loading } = useAuth();

    if (loading) return <Spinner />

    const role = account.role == "patient" ? "patient" : "caregiver";
    const isCare = role != "patient";
    return isCare ? <Outlet /> : <Navigate to="/profile" replace />;
}
// Only patients can view
export function IsPatient() {
    const { account, loading } = useAuth();

    if (loading) return <Spinner />
    const role = account.role == "patient" ? "patient" : "caregiver";
    const isPatient = role == "patient";
    return isPatient ? <Outlet /> : <Navigate to="/profile" replace />;
}

export function IsStaff() {
    const { account, loading } = useAuth();

    if (loading) return <Spinner />
    return account.user.is_staff ? <Outlet /> : <Navigate to="/profile" replace />;
}

// Only staff and researchers open the study pages (inside `Protected`, so the account is loaded)
export function IsResearcher(): ReactElement {
    const { account } = useAuth();
    return isStaffOrResearcher(account) ? <Outlet /> : <Navigate to="/profile" replace />;
}
