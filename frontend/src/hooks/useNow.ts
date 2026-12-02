/* The current time, refreshed on an interval (for clocks and "ago" labels).
--------------------------------------------------------------------------------
`@frontend/src/hooks/useNow`

*/
import { useEffect, useState } from "react";


// Re-render every `tickMs` with the current time (ms since the epoch)
export function useNow(tickMs: number): number {
    const [now, setNow] = useState<number>(Date.now());
    useEffect(() => {
        const id = window.setInterval((): void => setNow(Date.now()), tickMs);
        return (): void => window.clearInterval(id);
    }, [tickMs]);
    return now;
}
