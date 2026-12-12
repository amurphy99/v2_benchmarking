/* Follow an element's size as it changes.
--------------------------------------------------------------------------------
`@frontend/src/hooks/style/useElementSize`

For drawing that has to match its container in pixels (the Robot's hologram
screens are placed in the avatar's box). The size is null until the element has
been measured once.

*/
import type { RefObject           } from "react";
import      { useEffect, useState } from "react";

// An element's content box, in pixels
export type ElementSize = {width: number; height: number};


// --------------------------------------------------------------------------------
// Element Size
// --------------------------------------------------------------------------------
// The element's size now, kept up to date as it changes
export function useElementSize<T extends HTMLElement>(ref: RefObject<T | null>): ElementSize | null {
    const [size, setSize] = useState<ElementSize | null>(null);

    // Measure it once it mounts, and again each time it resizes (the same size again keeps the same object)
    useEffect(() => {
        const element = ref.current;
        if (element === null) return;
        const observer = new ResizeObserver((entries: ResizeObserverEntry[]) => {
            const {width, height} = entries[0].contentRect;
            setSize((before: ElementSize | null): ElementSize => ((before !== null) && (before.width === width) && (before.height === height)) ? before : {width, height});
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);

    return size;
}
