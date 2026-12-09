/* The Chat History page's live chats: one slim line, or one row per chat.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/chat_lists/LiveChatList`

With nothing live this is a single line that says so, which leaves the top of
the page to the completed chats. Each live chat is one row: its chat type's
icon, the participant, what the chat is running, how many messages it has, and
how long it has run. A row opens that chat's live view (`AdminChat`).

The page asks for the live chats again every few seconds
(`useActiveChatSessions`), so rows appear and go without a refresh. The page's
filter narrows these rows as it does the completed chats, and this says how
many live chats the filter is hiding, so a chat in progress is never missed.

*/
import type { ReactElement } from "react";
import      { LuArrowRight } from "react-icons/lu";
import      { useNavigate  } from "react-router-dom";

// From this project
import type { ChatSessionSummary                 } from "@/api";
import      { formatElapsedTime                  } from "@/utils/styling/numFormatting";
import      { Pill                               } from "../ui/Pill";
import      { chatRunLabel, chatTypePresentation } from "./chatTypePresentation";

// The note at the right of the list, in either state
const LIVE_CHECK_NOTE = "Checks for new chats on its own";

// "1 live chat", "2 live chats"
function liveChatCount(count: number): string {
    return `${count} live ${(count === 1) ? "chat" : "chats"}`;
}


// ================================================================================
// Live Chat List
// ================================================================================
// One line while no chat is live, and otherwise a count with one row per live chat
export function LiveChatList({sessions, hiddenCount}: {
    sessions    : ChatSessionSummary[];   // Live chats that match the page's filter
    hiddenCount : number;                 // Live chats the filter leaves out
}): ReactElement {
    const navigate = useNavigate();

    // Nothing is live, or the filter hides every chat that is
    if (sessions.length === 0) {
        return (
            <section aria-label="Live chats" className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border border-admin-border bg-admin-panel/60 px-4 py-2.5 text-sm text-admin-subtext">
                <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${(hiddenCount === 0) ? "border-2 border-status-offline/60" : "bg-status-live"}`} />
                <span className="font-medium">{(hiddenCount === 0) ? "No live chats right now" : `${liveChatCount(hiddenCount)} hidden by the filter`}</span>
                <span className="ml-auto text-xs">{LIVE_CHECK_NOTE}</span>
            </section>
        );
    }

    // The count, then the rows
    return (
        <section aria-label="Live chats" className="overflow-hidden rounded-xl border border-status-live/30 shadow-sm">
            {/* How many chats are live */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 bg-status-live/5 px-4 py-2.5 text-sm">
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-status-live" />
                <span className="text-base font-semibold text-green-800">{liveChatCount(sessions.length)}</span>
                <span className="text-admin-subtext">Open one to listen in.{(hiddenCount === 0) ? "" : ` ${hiddenCount} more hidden by the filter.`}</span>
                <span className="ml-auto text-xs text-admin-subtext">{LIVE_CHECK_NOTE}</span>
            </div>

            {/* One row per live chat */}
            {sessions.map((session: ChatSessionSummary) => {
                // The chat type's look, the participant, and what the chat is running in one line
                const task     = chatTypePresentation(session.chat_type);
                const TaskIcon = task.icon;
                const user     = session.profile.account.user;
                const running  = [task.label, ...[session.variant, session.condition].filter((value: string) => value !== "").map(chatRunLabel)].join(" · ");

                return (
                    <button
                        key       = {session.id}
                        type      = "button"
                        onClick   = {() => navigate(`/admin/chat/${session.id}`)}
                        className = "flex w-full flex-wrap items-center gap-x-3 gap-y-2 border-t border-status-live/20 bg-admin-panel px-4 py-2.5 text-left hover:bg-admin-muted2 cursor-pointer"
                    >
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${task.tile}`}><TaskIcon aria-hidden="true" size={18} /></span>
                        <span className="min-w-0">
                            <span className="block truncate text-base font-semibold text-admin-text">{user.first_name} {user.last_name}</span>
                            <span className="block truncate text-xs text-admin-subtext">{running}</span>
                        </span>
                        {session.debug_mode ? <span className="rounded-md bg-admin-accentSoft px-2 py-1 text-xs font-medium text-admin-accent2" title="Started in debug mode: its features may have been switched partway through">Debug session</span> : null}

                        {/* Activity so far, and the way in */}
                        <span className="ml-auto flex shrink-0 items-center gap-2">
                            <Pill label="Messages" value={session.message_count              } />
                            <Pill label="Duration" value={formatElapsedTime(session.duration)} />
                            <span className="ml-2 inline-flex items-center gap-1 text-sm font-semibold text-admin-accent2">Open <LuArrowRight aria-hidden="true" size={15} /></span>
                        </span>
                    </button>
                );
            })}
        </section>
    );
}
