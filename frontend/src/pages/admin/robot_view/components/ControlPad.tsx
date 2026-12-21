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

It comes in two tones. Light is for the Robot Controls panel. Dark is for the
camera's black side columns in the max display mode: smaller, to fit a column,
lined up on its left, and with room for two lines under the grid, so an answer
of one or two lines never moves the buttons.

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
type HeldLooks = Record<KeyStage, {cell: string; key: string}>;

// Everything else that differs between the tones (Stop and the dots look the same in both)
type PadLooks = {
    pad      : string;      // The pad's alignment and spacing
    grid     : string;      // The squares' size
    icon     : string;
    word     : string;      // The word under an icon
    wordIdle : string;      // That word's color on a button with no look of its own (a grayed or held one takes its button's)
    stopWord : string;
    key      : string;      // Where a button's key sits
    keyLive  : string;      // A key that works now
    keyDead  : string;      // A key that does nothing now
    dotRing  : string;      // The ring around the last press's dot
    ready    : string;
    sending  : string;
    disabled : string;
    held     : HeldLooks;
    line     : string;      // The line under the grid
    what     : string;      // The press the line names
    locked   : string;      // A locked pad's note
};

// The two tones: light on a white panel, and dark in the camera's black column, sized to its 152 px
const PAD_TONES: Record<"light" | "dark", PadLooks> = {
    light : {
        pad      : "items-center gap-2",
        grid     : "grid-cols-[repeat(3,58px)] auto-rows-[48px]",
        icon     : "text-lg",
        word     : "text-[10px]",
        wordIdle : "text-admin-subtext",
        stopWord : "text-[11px]",
        key      : "left-1.5 top-1",
        keyLive  : "text-admin-subtext",
        keyDead  : "text-admin-borderStrong",
        dotRing  : "ring-white",
        ready    : CELL_READY,
        sending  : CELL_SENDING,
        disabled : CELL_DISABLED,
        held     : {
            waiting  : {cell: "transition-none! border-admin-accent! bg-admin-accentSoft text-admin-accent2 shadow-sm", key: "text-admin-accent2"},
            moving   : {cell: "transition-none! border-green-700! bg-status-live text-white shadow-sm",                  key: "text-green-100"    },
            stopping : {cell: "transition-none! border-status-paused! bg-amber-100 text-amber-800 shadow-sm",            key: "text-amber-800"    },
        },
        line     : "min-h-[18px] max-w-[240px] text-center text-xs text-admin-subtext",
        what     : "text-admin-text",
        locked   : "text-status-paused",
    },
    dark  : {
        pad      : "items-start gap-1.5",
        grid     : "grid-cols-[repeat(3,48px)] auto-rows-[40px]",
        icon     : "text-base",
        word     : "text-[9px]",
        wordIdle : "text-white/60",
        stopWord : "text-[10px]",
        key      : "left-1 top-0.5",
        keyLive  : "text-white/50",
        keyDead  : "text-white/20",
        dotRing  : "ring-black/60",
        ready    : "border-white/20! bg-white/5 text-white hover:bg-white/10 active:bg-white/15",
        sending  : "border-blue-400! bg-blue-500/25 text-blue-100",
        disabled : "border-white/10! bg-transparent text-white/25 cursor-not-allowed",
        held     : {
            waiting  : {cell: "transition-none! border-blue-400! bg-blue-500/30 text-blue-100",    key: "text-blue-200" },
            moving   : {cell: "transition-none! border-green-500! bg-green-600 text-white",        key: "text-green-100"},
            stopping : {cell: "transition-none! border-amber-400! bg-amber-500/25 text-amber-100", key: "text-amber-200"},
        },
        line     : "min-h-8 w-full text-left text-[11px] leading-4 text-white/60",
        what     : "text-white",
        locked   : "text-amber-300",
    },
};


// ================================================================================
// Control Pad
// ================================================================================
// A title, nine squares, and one line about the last press
export default function ControlPad({tone, title, tag, cells, command, status}: {
    tone    : "light" | "dark";      // Light in Robot Controls, dark in the camera's column (the max display mode)
    title   : string;                // Group name over the pad ("Head")
    tag     : string | null;         // What the part is doing, beside the title ("moving"); null for nothing
    cells   : (PadCell | null)[];    // Nine cells, row by row (a null cell leaves a gap)
    command : CommandState;          // The press waiting for its ack, and Buddy's answer to the last one
    status  : PadStatus;             // The line under the pad
}): ReactElement {
    const looks = PAD_TONES[tone];

    // The line: a lock note, or a dot, the press in bold, and what came of it
    // (inline, so a long answer wraps like a sentence instead of beside the press)
    let line: ReactElement;
    if (status.tone === "locked") {
        line = <span className={`font-medium ${looks.locked}`}><LuLock className="mr-1.5 inline align-middle" />{status.text}</span>;
    }
    else {
        line = (
            <>
                {(status.tone !== "idle") ? <span className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ${TONE_DOT[status.tone]}`} /> : null}
                {(status.what !== null)   ? <span className={`font-semibold capitalize ${looks.what}`}>{status.what}</span>                   : null}
                {(status.what !== null)   ? ` · ${status.text}` : status.text}
            </>
        );
    }

    return (
        <div className={`min-w-0 flex flex-col ${looks.pad}`}>
            {/* Group name, and what the part is doing when that matters (dark: at either end, like the readings) */}
            {(tone === "light") ? (
                <div className="text-[11px] font-semibold uppercase tracking-wider text-admin-subtext">
                    {title}
                    {(tag !== null) ? <span className="ml-1.5 text-admin-accent2">· {tag}</span> : null}
                </div>
            ) : (
                <div className="w-full flex items-baseline justify-between gap-2 text-[10px]">
                    <span className="font-semibold uppercase tracking-wider text-white/50">{title}</span>
                    {(tag !== null) ? <span className="text-blue-300">{tag}</span> : null}
                </div>
            )}

            {/* Three rows of three equal squares */}
            <div className={`grid ${looks.grid} gap-1`}>
                {cells.map((cell: PadCell | null, index: number): ReactElement => {
                    if (cell === null) return <div key={index} />;

                    // Stop keeps its red while it cannot be pressed; a held key colors its button; any other button grays out
                    const Icon = cell.icon;
                    const held = ((cell.stage ?? null) !== null) ? looks.held[cell.stage as KeyStage] : null;
                    let look: string;
                    if      (Icon === null)               look = `${CELL_STOP} ${cell.disabled ? "opacity-50 cursor-not-allowed" : ""}`;
                    else if (held !== null)               look = held.cell;
                    else if (command.pending === cell.id) look = looks.sending;
                    else if (cell.disabled)               look = looks.disabled;
                    else                                  look = looks.ready;

                    return (
                        <button key={cell.id} type="button" title={cell.hint} className={`${CELL_BASE} ${look}`} disabled={cell.disabled} onClick={cell.onPress}>
                            {(Icon !== null)
                                ? <><Icon className={looks.icon} /><span className={`${looks.word} font-medium leading-none ${(cell.disabled || (held !== null)) ? "" : looks.wordIdle}`}>{cell.label}</span></>
                                : <span className={`${looks.stopWord} font-bold uppercase tracking-wider`}>{cell.label}</span>}

                            {/* Its keyboard key, faded while the key does nothing */}
                            {(cell.shortcut !== undefined) ? <span className={`absolute ${looks.key} text-[9px] font-semibold leading-none ${(held !== null) ? held.key : (cell.shortcut.live ? looks.keyLive : looks.keyDead)}`}>{cell.shortcut.key}</span> : null}

                            {/* The last press: green when Buddy accepted it, red when it refused it */}
                            {((command.last !== null) && (command.last.label === cell.id)) ? <span className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ring-1 ${looks.dotRing} ${command.last.ok ? "bg-status-live" : "bg-status-error"}`} /> : null}
                        </button>
                    );
                })}
            </div>

            {/* The last press and what came of it (a long answer wraps, so it cannot push the map under the pad) */}
            <div className={looks.line}>{line}</div>
        </div>
    );
}
