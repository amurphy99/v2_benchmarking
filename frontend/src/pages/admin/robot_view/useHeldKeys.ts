/* Repeat a robot command while keys are held, and send it once more when they come up.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/useHeldKeys`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
The Wheels pad drives with W, A, S, and D this way, and the Head pad turns the
head with the arrow keys. Each key points one way along two axes; keys held
together add up, so two at once go diagonally (a curve for the wheels), and
opposite keys cancel out. While any is down this sends the way they point, again
every `HELD_REPEAT_MS`, and once more pointing nowhere when the last comes up.
Buddy stops by itself half a second after the last one it hears, so a key
release that never arrives cannot leave it moving. A few keys act once per press
instead (C straightens the head). Keys are read by their place on the keyboard,
so Shift and Caps Lock change nothing, and keys typed into a field are left
alone.

It also gives each held key a stage for its button: waiting while Buddy has not
yet accepted a command sent since the key went down, moving once it has, and
stopping from the key's release until Buddy answers the command sent then.

The browser does not report every key release: switching windows or tabs hides
it, and macOS drops a key's release while Command is down. Each of those lets
go of every key. So does Buddy refusing the command or cutting the move short:
it must not start again by itself when the reason passes, so the keys have to be
pressed anew.

*/
import { useCallback, useEffect, useRef, useState } from "react";

// From this project
import type { CommandState } from "./useMediaViewer";

// Time between repeats while a key is held (Buddy waits 500 ms: `DRIVE_TIMEOUT_MS` in the robot app's `WheelMotors` and `HeadMotors`)
const HELD_REPEAT_MS = 200;

// Fields that take typed keys themselves
const TYPING_FIELDS = "input, textarea, select";

// The way held keys point: one number per axis, each 1, 0, or -1
export type HeldWay = Record<string, number>;

// Where a key's button stands: down and not yet taken up by Buddy, down and taken up, or let go and not yet answered
export type KeyStage = "waiting" | "moving" | "stopping";

// A key's last press or release, and the number of the command it sent (null when none went out)
type KeyChange = {down: boolean; sent: number | null};


// ================================================================================
// Held Keys
// ================================================================================
// Watch the keys while `enabled`; return the way the held ones point, each key's stage, and a way to let go of them all
export function useHeldKeys<W extends HeldWay>(
    enabled : boolean,                                      // The keys work now (they do what they usually do otherwise)
    held    : Record<string, W>,                            // Which way each key points while held, by its place on the keyboard
    still   : W,                                            // The way no key points
    pressed : Record<string, () => void>,                   // Keys that act once per press instead, by their place on the keyboard
    command : CommandState,                                 // The keys' group: Buddy's last answer, and how far it has answered the held keys
    label   : string,                                       // The label the held command's answers are kept under (a refusal lets go of the keys)
    send    : (way: W, changed: boolean) => number | null,  // Send one command (`changed` when the held keys changed, not for a repeat)
): {way: W; stages: Record<string, KeyStage>; release: () => void} {
    const [way,     setWay    ] = useState<W>(still);
    const [changes, setChanges] = useState<Record<string, KeyChange>>({});   // Each key's last press or release
    const releaseRef            = useRef<() => void>((): void => undefined);   // Lets go of every key (does nothing while not enabled)

    // The newest callbacks, read by the listeners (a redraw must not replace the listeners: that lets go of the keys)
    const sendRef    = useRef(send);
    const pressedRef = useRef(pressed);
    useEffect(() => { sendRef.current = send; pressedRef.current = pressed; });

    // --------------------------------------------------------------------------------
    // Keys
    // --------------------------------------------------------------------------------
    useEffect(() => {
        if (!enabled) return;
        const down = new Set<string>();
        let sent   = still;
        let timer  : number | undefined;

        // Send the way the held keys point when it changed, and repeat it while it points somewhere; note the keys that changed
        const update = (codes: string[], isDown: boolean): void => {
            const next = pointedWay(down, held, still);
            if (sameWay(next, sent)) return;
            sent = next;
            setWay(next);
            window.clearInterval(timer);
            const number = sendRef.current(next, true);
            if (isMoving(next)) timer = window.setInterval((): void => { sendRef.current(next, false); }, HELD_REPEAT_MS);
            setChanges((prev: Record<string, KeyChange>): Record<string, KeyChange> => ({...prev, ...Object.fromEntries(codes.map((code: string): [string, KeyChange] => [code, {down: isDown, sent: number}]))}));
        };
        const release = (): void => { const codes = [...down]; down.clear(); update(codes, false); };

        // A key going down (held-down repeats change nothing; Command, Control, or Alt means a browser shortcut)
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.metaKey || event.ctrlKey || event.altKey) { release(); return; }
            const isHeld = event.code in held;
            if ((!isHeld && !(event.code in pressedRef.current)) || typedIntoField(event)) return;
            event.preventDefault();
            if (event.repeat) return;
            if (isHeld) { down.add(event.code); update([event.code], true); }
            else        { pressedRef.current[event.code]();                }
        };
        const onKeyUp = (event: KeyboardEvent): void => { if (down.delete(event.code)) update([event.code], false); };
        const onHide  = (): void => { if (document.hidden) release(); };

        releaseRef.current = release;
        window  .addEventListener("keydown",          onKeyDown);
        window  .addEventListener("keyup",            onKeyUp  );
        window  .addEventListener("blur",             release  );
        document.addEventListener("visibilitychange", onHide   );
        return (): void => {
            window  .removeEventListener("keydown",          onKeyDown);
            window  .removeEventListener("keyup",            onKeyUp  );
            window  .removeEventListener("blur",             release  );
            document.removeEventListener("visibilitychange", onHide   );
            release();
            releaseRef.current = (): void => undefined;
            setChanges({});
        };
    }, [enabled, held, still]);

    // Buddy refused the held command, or cut the move short
    const {last, heldOk, heldDone} = command;
    useEffect(() => { if ((last !== null) && (last.label === label) && !last.ok) releaseRef.current(); }, [last, label]);

    // Each key's stage, from Buddy's answers to the commands its press and release sent (a key Buddy has answered since its release has none)
    const stages: Record<string, KeyStage> = {};
    for (const [code, change] of Object.entries(changes)) {
        if      (change.down)                                         stages[code] = ((change.sent !== null) && (heldOk >= change.sent)) ? "moving" : "waiting";
        else if ((change.sent !== null) && (heldDone < change.sent)) stages[code] = "stopping";
    }

    const release = useCallback((): void => releaseRef.current(), []);
    return {way, stages, release};
}


// --------------------------------------------------------------------------------
// Key Helpers
// --------------------------------------------------------------------------------
// The way a set of held keys points (opposite keys cancel out)
function pointedWay<W extends HeldWay>(down: Set<string>, held: Record<string, W>, still: W): W {
    const way: HeldWay = {...still};
    for (const code of down) for (const axis of Object.keys(way)) way[axis] += held[code][axis];
    return way as W;
}

// Whether two ways point the same way
function sameWay(a: HeldWay, b: HeldWay): boolean {
    return Object.keys(a).every((axis: string): boolean => a[axis] === b[axis]);
}

// Whether a way points anywhere
export function isMoving(way: HeldWay): boolean {
    return Object.values(way).some((value: number): boolean => value !== 0);
}

// Whether a key went to a field that takes typing (the keyboard controls leave it alone)
function typedIntoField(event: KeyboardEvent): boolean {
    return (event.target instanceof Element) && event.target.matches(TYPING_FIELDS);
}
