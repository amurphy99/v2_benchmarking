/* Header of the main study pages: tabs between them, and the page's actions.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/StudyPageHeader`

The admin header's Studies tab covers several pages. This row sits under it on
each of them, with a tab per page where the other admin pages have a title, one
line about the page, and the page's buttons on the right. It stays at the top
while the page scrolls, like `AdminPageHeader`. A page opened from one of these
(a protocol's designer, or one session) has that header instead, with a back
arrow.

*/
import type { ReactElement, ReactNode } from "react";
import      { NavLink                 } from "react-router-dom";

// The main study pages, in tab order (the admin header's Studies tab opens the first)
export const STUDY_PAGES: {to: string; label: string}[] = [
    {to: "/admin/study/protocols", label: "Protocols"      },
    {to: "/admin/study/library",   label: "Study Materials"},
    {to: "/admin/study/sessions",  label: "Study Sessions" },
];

// One tab's look, on a span inside the link
// (Bootstrap's link color and underline beat Tailwind's on the link itself)
function studyTabClass(isActive: boolean): string {
    const base = "block rounded-md px-3 py-1 text-base md:text-lg font-semibold";
    return isActive ? `${base} bg-admin-accentSoft text-admin-accent2` : `${base} text-admin-subtext hover:bg-admin-muted hover:text-admin-text`;
}


// --------------------------------------------------------------------------------
// Study Page Header
// --------------------------------------------------------------------------------
// The study pages' tabs and one line about this page, and its buttons on the right
export function StudyPageHeader({subtitle, actions}: {
    subtitle : string;                  // One line about the page being shown
    actions? : ReactNode | undefined;   // The page's buttons
}): ReactElement {
    return (
        <header className="sticky top-0 z-10 border-b border-admin-border bg-admin-panel/95 backdrop-blur">
            <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 md:px-6">
                <div className="flex min-w-0 flex-col gap-1">
                    {/* The tabs wrap on a narrow screen rather than run off it */}
                    <nav aria-label="Study pages" className="-ml-3 flex flex-wrap gap-1">
                        {STUDY_PAGES.map(({to, label}) => (
                            <NavLink end key={to} style={{textDecoration: "none"}} to={to}>
                                {({isActive}) => <span className={studyTabClass(isActive)}>{label}</span>}
                            </NavLink>
                        ))}
                    </nav>
                    <div className="text-xs text-admin-subtext">{subtitle}</div>
                </div>
                {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
            </div>
        </header>
    );
}
