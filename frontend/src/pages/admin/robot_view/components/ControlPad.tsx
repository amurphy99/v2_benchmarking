/* One pad of robot buttons, with the answer to its last press under it.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/ControlPad`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
The head's look buttons and the wheels' step buttons share this look: a title, a
three-by-three grid of equal squares, each an icon over a word, and one line
under the grid. A button whose command waits for Buddy's ack is drawn in blue.
The button pressed last carries a dot, green when Buddy accepted the press and
red when it refused it, and the line says which press it was and what came of
it. A button with a keyboard key shows it small in its top-left corner, faded
while the key does nothing (the wheels' keys still drive while the step buttons
are grayed out). While a key is held its button turns blue until Buddy takes it
up, green while Buddy moves, and amber from the key's release until Buddy
answers that; a click keeps the look it had. Both pads have a red Stop in the
middle, and the Head pad's Center button, under its map, borrows the button
looks here. The pad draws what it is given: `HeadControls` and `WheelControls`
decide which buttons can be pressed and what the line says.

*/
import type { ReactElement } from "react";
import type { IconType     } from "react-icons";
import      { LuLock       } from "react-icons/lu";

// From this project
import type { KeyStage     } from "../useHeldKeys";
import type { CommandState } from "../useMediaViewer";

// One button on a pad
export type PadCell = {
    id       : string;            // The label its command goes out under ("left", "forward", "stop")
    label    : string;            // Word under the icon
    icon     : IconType | null;   // Null draws the word alone on red (a pad's Stop)
    shortcut?: PadShortcut;       // Keyboard key for the same direction, shown in the top-left corner
    stage?   : KeyStage | null;   // Where that key stands while it is held or just let go (it colors the button)
    hint?    : string;            // Hover text
    disabled : boolean;
    onPress  : () => void;
};

// A button's keyboard key, and whether pressing it does anything now
export type PadShortcut = {key: string; live: boolean};

// The line under a pad: the last press and what came of it, or why the pad cannot be used
export type PadStatus = {
    tone : "ok" | "refused" | "warning" | "sending" | "locked" | "idle";
    what : string | null;   // The press, in bold ("right"); null when the line is a note alone
    text : string;
};

// Dot color for each tone that has a dot (a locked pad shows a lock, and an idle one nothing)
const TONE_DOT = {
    ok      : "bg-status-live",
    refused : "bg-status-error",
    warning : "bg-status-paused",
    sending : "bg-admin-accent",
};

// One button's look: every button, then ready to press, being sent, not pressable, and Stop (the middle three also
// color the Head pad's Center button; each edge color has a `!`, as Bootstrap's `.border` would gray every edge)
const        CELL_BASE     = "relative flex flex-col items-center justify-center gap-0.5 rounded-lg! border transition-colors";
export const CELL_READY    = "border-admin-borderStrong! bg-admin-muted2 text-admin-text shadow-sm hover:bg-admin-muted active:bg-admin-border";
export const CELL_SENDING  = "border-admin-accent! bg-admin-accentSoft text-admin-accent2 shadow-sm";
export const CELL_DISABLED = "border-admin-border! bg-admin-muted2 text-admin-borderStrong cursor-not-allowed";
const        CELL_STOP     = "border-red-700! bg-status-error text-white shadow-sm hover:bg-red-700 active:bg-red-800";

// A held key's button, and its key in the corner: blue until Buddy takes it up, green while it moves, amber from the key's
// release until Buddy answers that (a step button keeps these looks while grayed out, as the keys still work). They change
// at once: a stage can last 0.2 s, which the fade the site gives every element would blur into the next
const CELL_HELD: Record<KeyStage, {cell: string; key: string}> = {
    waiting  : {cell: "transition-none! border-admin-accent! bg-admin-accentSoft text-admin-accent2 shadow-sm", key: "text-admin-accent2"},
    moving   : {cell: "transition-none! border-green-700! bg-status-live text-white shadow-sm",                  key: "text-green-100"    },
    stopping : {cell: "transition-none! border-status-paused! bg-amber-100 text-amber-800 shadow-sm",            key: "text-amber-800"    },
};


// ================================================================================
// Control Pad
// ================================================================================
// A title, nine squares, and one line about the last press
export default function ControlPad({title, tag, cells, command, status}: {
    title   : string;                // Group name over the pad ("Head")
    tag     : string | null;         // What the part is doing, beside the title ("moving"); null for nothing
    cells   : (PadCell | null)[];    // Nine cells, row by row (a null cell leaves a gap)
    command : CommandState;          // The press waiting for its ack, and Buddy's answer to the last one
    status  : PadStatus;             // The line under the pad
}): ReactElement {
    // The line: a lock note, or a dot, the press in bold, and what came of it
    // (inline, so a long answer wraps like a sentence instead of beside the press)
    let line: ReactElement;
    if (status.tone === "locked") {
        line = <span className="font-medium text-status-paused"><LuLock className="mr-1.5 inline align-middle" />{status.text}</span>;
    }
    else {
        line = (
            <>
                {(status.tone !== "idle") ? <span className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ${TONE_DOT[status.tone]}`} /> : null}
                {(status.what !== null)   ? <span className="font-semibold capitalize text-admin-text">{status.what}</span>                           : null}
                {(status.what !== null)   ? ` · ${status.text}` : status.text}
            </>
        );
    }

    return (
        <div className="min-w-0 flex flex-col items-center gap-2">
            {/* Group name, and what the part is doing when that matters */}
            <div className="text-[11px] font-semibold uppercase tracking-wider text-admin-subtext">
                {title}
                {(tag !== null) ? <span className="ml-1.5 text-admin-accent2">· {tag}</span> : null}
            </div>

            {/* Three rows of three equal squares */}
            <div className="grid grid-cols-[repeat(3,58px)] auto-rows-[48px] gap-1">
                {cells.map((cell: PadCell | null, index: number): ReactElement => {
                    if (cell === null) return <div key={index} />;

                    // Stop keeps its red while it cannot be pressed; a held key colors its button; any other button grays out
                    const Icon = cell.icon;
                    const held = ((cell.stage ?? null) !== null) ? CELL_HELD[cell.stage as KeyStage] : null;
                    let look: string;
                    if      (Icon === null)               look = `${CELL_STOP} ${cell.disabled ? "opacity-50 cursor-not-allowed" : ""}`;
                    else if (held !== null)               look = held.cell;
                    else if (command.pending === cell.id) look = CELL_SENDING;
                    else if (cell.disabled)               look = CELL_DISABLED;
                    else                                  look = CELL_READY;

                    return (
                        <button key={cell.id} type="button" title={cell.hint} className={`${CELL_BASE} ${look}`} disabled={cell.disabled} onClick={cell.onPress}>
                            {(Icon !== null)
                                ? <><Icon className="text-lg" /><span className={`text-[10px] font-medium leading-none ${(cell.disabled || (held !== null)) ? "" : "text-admin-subtext"}`}>{cell.label}</span></>
                                : <span className="text-[11px] font-bold uppercase tracking-wider">{cell.label}</span>}

                            {/* Its keyboard key, faded while the key does nothing */}
                            {(cell.shortcut !== undefined) ? <span className={`absolute left-1.5 top-1 text-[9px] font-semibold leading-none ${(held !== null) ? held.key : (cell.shortcut.live ? "text-admin-subtext" : "text-admin-borderStrong")}`}>{cell.shortcut.key}</span> : null}

                            {/* The last press: green when Buddy accepted it, red when it refused it */}
                            {((command.last !== null) && (command.last.label === cell.id)) ? <span className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ring-1 ring-white ${command.last.ok ? "bg-status-live" : "bg-status-error"}`} /> : null}
                        </button>
                    );
                })}
            </div>

            {/* The last press and what came of it (a long answer wraps, so it cannot push the map under the pad) */}
            <div className="min-h-[18px] max-w-[240px] text-center text-xs text-admin-subtext">{line}</div>
        </div>
    );
}
