/* Whether the window is wide enough for the robot page's two-column layout.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/useWideLayout`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
The page's CSS changes layout at Tailwind's `xl` width. Two things cannot be
done in CSS: below that width the chat history becomes a tab, and the page
keeps to its default display mode, so it has to know which side of the width it
is on. This follows the same media query the CSS uses, and redraws the page
only when the answer changes.

*/
import { useSyncExternalStore } from "react";

// The width Tailwind's `xl:` classes start at (the two-column layout in `RobotConsole`)
const WIDE_LAYOUT_QUERY = "(min-width: 1280px)";


// ================================================================================
// Wide Layout
// ================================================================================
// True while the window is at least as wide as the two-column layout needs
export function useWideLayout(): boolean {
    return useSyncExternalStore(subscribeToWidth, (): boolean => window.matchMedia(WIDE_LAYOUT_QUERY).matches);
}

// Call back whenever the window crosses the width, and return how to stop
function subscribeToWidth(onChange: () => void): () => void {
    const query = window.matchMedia(WIDE_LAYOUT_QUERY);
    query.addEventListener("change", onChange);
    return (): void => query.removeEventListener("change", onChange);
}
