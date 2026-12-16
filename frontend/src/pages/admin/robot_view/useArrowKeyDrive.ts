/* Drive the robot's wheels while arrow keys are held.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/useArrowKeyDrive`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
While any arrow key is down, this sends the way the keys point, again every
`DRIVE_REPEAT_MS`, and once more with nothing held when the last key comes up.
Buddy stops by itself half a second after the last one it hears, so a key
release that never arrives cannot leave it driving.

The browser does not report every key release: switching windows or tabs hides
it, and macOS drops an arrow's while Command is down. Each of those lets go of
every key here. So does Buddy refusing or cutting short a drive: it must not set
off again by itself when the reason passes, so the keys have to be pressed anew.

*/
import { useCallback, useEffect, useRef, useState } from "react";

// From this project
import type { WheelDrive                } from "./mediaFrames";
import type { CommandState, DriveWheels } from "./useMediaViewer";
import      { DRIVE_LABEL               } from "./useMediaViewer";

// Time between repeats while a key is held (Buddy waits `DRIVE_TIMEOUT_MS`, 500 ms, in the robot app's `WheelMotors`)
const DRIVE_REPEAT_MS = 200;

// No key held
const NO_DRIVE: WheelDrive = {forward: 0, left: 0};

// Which way each arrow key points
const ARROW_KEYS: Record<string, WheelDrive> = {
    ArrowUp    : {forward:  1, left:  0},
    ArrowDown  : {forward: -1, left:  0},
    ArrowLeft  : {forward:  0, left:  1},
    ArrowRight : {forward:  0, left: -1},
};

// Fields that use the arrow keys themselves
const ARROW_KEY_FIELDS = "input, textarea, select";


// ================================================================================
// Arrow Key Drive
// ================================================================================
// Watch the arrow keys while `enabled`; return the way they point, and a way to let go of them all
export function useArrowKeyDrive(
    enabled     : boolean,                // Buddy could drive now (the arrow keys scroll as usual otherwise)
    last        : CommandState["last"],   // Buddy's answer to the last wheel command (a refused drive lets go of the keys)
    driveWheels : DriveWheels,            // Send one drive command
): {drive: WheelDrive; release: () => void} {
    const [drive, setDrive] = useState<WheelDrive>(NO_DRIVE);
    const releaseRef        = useRef<() => void>((): void => undefined);   // Lets go of every key (does nothing while not enabled)

    // --------------------------------------------------------------------------------
    // Keys
    // --------------------------------------------------------------------------------
    useEffect(() => {
        if (!enabled) return;
        const held = new Set<string>();
        let sent   = NO_DRIVE;
        let timer  : number | undefined;

        // Send the way the held keys point when it changed, and repeat it while there is one
        const update = (): void => {
            const next = pointedWay(held);
            if ((next.forward === sent.forward) && (next.left === sent.left)) return;
            sent = next;
            setDrive(next);
            window.clearInterval(timer);
            driveWheels(next, true);
            if (isDriving(next)) timer = window.setInterval((): void => driveWheels(next, false), DRIVE_REPEAT_MS);
        };
        const release = (): void => { held.clear(); update(); };

        // A key going down (held-down repeats change nothing, but must not scroll the page)
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.metaKey || event.ctrlKey || event.altKey) { release(); return; }
            if (!(event.key in ARROW_KEYS) || ((event.target instanceof Element) && event.target.matches(ARROW_KEY_FIELDS))) return;
            event.preventDefault();
            if (event.repeat) return;
            held.add(event.key);
            update();
        };
        const onKeyUp = (event: KeyboardEvent): void => { held.delete(event.key); update(); };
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
        };
    }, [enabled, driveWheels]);

    // Buddy refused the drive, or cut it short
    useEffect(() => { if ((last !== null) && (last.label === DRIVE_LABEL) && !last.ok) releaseRef.current(); }, [last]);

    const release = useCallback((): void => releaseRef.current(), []);
    return {drive, release};
}


// --------------------------------------------------------------------------------
// Drive Helpers
// --------------------------------------------------------------------------------
// The way a set of held keys points (opposite keys cancel out)
function pointedWay(held: Set<string>): WheelDrive {
    return [...held].reduce((sum: WheelDrive, key: string): WheelDrive => ({forward: sum.forward + ARROW_KEYS[key].forward, left: sum.left + ARROW_KEYS[key].left}), NO_DRIVE);
}

// Whether a drive moves Buddy at all
export function isDriving(drive: WheelDrive): boolean {
    return (drive.forward !== 0) || (drive.left !== 0);
}
