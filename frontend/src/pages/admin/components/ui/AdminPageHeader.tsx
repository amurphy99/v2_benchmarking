/* Sticky full-width header for the admin account pages.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/ui/AdminPageHeader`

Same look as the chat pages' `SessionHeader`: an optional back arrow, the title,
and optional actions on one row that stays at the top while the page scrolls. The
back arrow always opens `backTo`, so it works the same when the page was opened
directly. Pages that staff reach from the admin header leave it out. A page with
unsaved changes can have the arrow ask before it leaves (`confirmLeave`). A page
that filters what it lists puts its filters in a second row (`filters`), so they
stay in reach while the page scrolls.

*/
import type { ReactElement, ReactNode } from "react";
import      { LuArrowLeft             } from "react-icons/lu";
import      { useNavigate             } from "react-router-dom";


// --------------------------------------------------------------------------------
// Admin Page Header
// --------------------------------------------------------------------------------
// Back arrow, title and subtitle, and right-side actions in one sticky row, any filters under it
export function AdminPageHeader({title, subtitle, backTo, confirmLeave, actions, filters}: {
    title         : string;                  // Page title
    subtitle?     : string | undefined;      // One line under the title
    backTo?       : string | undefined;      // Page the back arrow opens (none without it)
    confirmLeave? : string | undefined;      // Asked before the back arrow leaves (nothing is asked without it)
    actions?      : ReactNode | undefined;   // Buttons on the right
    filters?      : ReactNode | undefined;   // The page's filters, in a row of their own under the title
}): ReactElement {
    const navigate = useNavigate();

    // Open `backTo`, unless the page asked to check first and the answer was no
    const goBack = (to: string): void => { if ((confirmLeave === undefined) || window.confirm(confirmLeave)) navigate(to); };

    return (
        <header className="sticky top-0 z-10 bg-admin-panel/95 backdrop-blur border-b border-admin-border">
            <div className="flex items-center justify-between gap-4 px-4 md:px-6 py-3 flex-wrap">
                {/* Back arrow (when there is one) and title */}
                <div className="min-w-0 flex gap-3 items-center">
                    {(backTo !== undefined) ? (
                        <button
                            onClick    = {() => goBack(backTo)}
                            className  = "flex items-center justify-center h-8 w-8 rounded-md text-admin-text hover:bg-admin-muted cursor-pointer"
                            aria-label = "Back"
                        >
                            <LuArrowLeft size={20} />
                        </button>
                    ) : null}
                    <div className="flex flex-col min-w-0">
                        <div className="text-base md:text-lg font-semibold text-admin-text truncate">{title}</div>
                        {subtitle ? <div className="text-xs text-admin-subtext">{subtitle}</div> : null}
                    </div>
                </div>

                {/* Page actions */}
                {actions ? <div className="flex items-center gap-2 shrink-0">{actions}</div> : null}
            </div>

            {/* Page filters */}
            {filters ? <div className="px-4 md:px-6 pb-3">{filters}</div> : null}
        </header>
    );
}
