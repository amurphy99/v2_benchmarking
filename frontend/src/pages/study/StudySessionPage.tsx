/* A study account's only page: where its study session runs.
--------------------------------------------------------------------------------
`@frontend/src/pages/study/StudySessionPage`

A study account lands here after signing in and can open no other page
(`routes/Protected`). The page asks the participant to wait for the researcher.
It frames itself in the chat page's colors, with no header, footer, or
navigation menu: the only way off it is to log out.

TODO: Show the session's current step (a screen of text, a questionnaire, or a
      speech task) once the researcher has started one.

*/
import type { ReactElement } from "react";
import      { LuLogOut     } from "react-icons/lu";

// From this project
import { useAuth } from "@/context/AuthProvider";


// ================================================================================
// Study Session Page
// ================================================================================
// What a study account sees after signing in
export function StudySessionPage(): ReactElement {
    const { logout } = useAuth();

    return (
        <div className="flex min-h-dvh flex-col bg-chat-surface px-4! py-4! md:px-8">
            {/* The only navigation a study account gets (`!`: Bootstrap's classes outrank Tailwind's) */}
            <div className="flex justify-end">
                <button className="flex min-h-11 items-center gap-2! rounded-full! border! border-chat-border! bg-chat-panel px-4! text-base font-medium text-chat-subtext hover:text-chat-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chat-accent" onClick={logout} type="button">
                    <LuLogOut aria-hidden="true" size={18} /> Log out
                </button>
            </div>

            {/* Waiting for the researcher */}
            <main className="flex flex-1 items-center justify-center">
                <div aria-live="polite" className="flex max-w-xl flex-col items-center gap-4! rounded-3xl border border-chat-border! bg-chat-panel px-8! py-10! text-center shadow-sm">
                    <span aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-2 border-chat-accent border-t-transparent" />
                    <h1 className="m-0! text-2xl! font-semibold! leading-tight! text-chat-text md:text-3xl!">Please wait</h1>
                    <p className="m-0! text-lg leading-relaxed text-chat-subtext">Your session will begin shortly. The researcher will start it for you.</p>
                </div>
            </main>
        </div>
    );
}
