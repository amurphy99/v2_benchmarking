/* Page frame: header, the routed page, and the bottom navigation bar.
--------------------------------------------------------------------------------
`@frontend/src/routes/AppLayout`

Staff work on the Monitor pages, so they don't get the caregiver navigation bar
there; it appears once they open the caregiver pages from the profile menu. A
researcher works only from the admin header, so they never get that bar.
The participant chat uses a corner menu instead of the full header and footer,
and the study session page frames itself: a study account gets no navigation.

*/
import { Outlet, useLocation } from "react-router-dom";
import { Spinner             } from "react-bootstrap";

// From this project
import { useAuth } from "@/context/AuthProvider";
import   Header    from "@/components/Header";
import   FooterNav from "@/components/FooterNav";
import   ChatNavigation from "@/components/ChatNavigation";

// App Layout
export function AppLayout() {
    const { account, loading } = useAuth();
    const { pathname         } = useLocation();
    const isChat  = pathname === "/chat";
    const isStudy = pathname === "/study";

    // Add routes with no footer
    const hideFooter =
        isChat || isStudy || pathname.startsWith("/admin/chat") ||
        pathname.startsWith("/admin/chat/inactive") || // Redundant but leaving as example
        pathname.startsWith("/transcript-playback") || // TranscriptPlayback page
        (account.user?.is_staff && pathname.startsWith("/admin")) ||  // Staff on the Monitor pages
        (account.role === "researcher");                              // Researchers, on every page

    // Return UI component
    if (loading) { return <Spinner />; }
    return (
    <>
        {/* Headers */}
        {(account.user && !isStudy) ? (isChat ? <ChatNavigation /> : <Header />) : null}
    
        {/* Routed page component */}
        <main> <Outlet /> </main>

        {/* Footer */}
        {account.user && !hideFooter ? <FooterNav /> : null}
    </>
    );
}
