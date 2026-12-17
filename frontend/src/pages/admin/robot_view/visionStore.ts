/* What the vision program last sent, kept outside React's render tree.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/visionStore`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Results come in up to 30 times a second, and only a few small components show
them. So they are kept here, and each component reads just the part it needs with
`useVision`, instead of redrawing the whole page.

A result belongs to the image it was made from, and newer images are on screen by
the time it arrives. `movedSince` adds up the program's steps from that image to
the newest one, so a result can slide along with the picture until the next one
comes.

*/
import { useSyncExternalStore } from "react";

// From this project
import type { LayerName, Matrix, ProgramFrame, RoomMapData, VisionFrame, VisionMotion, VisionResult, VisionStatus } from "./mediaFrames";

// Time without a status after which the program counts as not running (it sends one every second)
const PROGRAM_SILENT_MS = 3_000;

// Steps kept for sliding results along (several seconds of images)
const STEPS_KEPT = 60;

// Image arrival times kept for timing how far behind a result is
const ARRIVALS_KEPT = 60;

// Leaves a result where it is
const NOT_MOVED: Matrix = [1, 0, 0, 1, 0, 0];

// Layers that send results (Corners come with each step instead)
export type ModelLayer = VisionResult["layer"];
export const MODEL_LAYERS: ModelLayer[] = ["surfaces", "objects", "depth"];

// One layer's newest result, and how long after its image it arrived (null when that image was not seen here)
export type ShownResult = VisionFrame & {behindMs: number | null};

// Each layer's newest result
type ShownResults = {[L in ModelLayer]?: Extract<ShownResult, {layer: L}>};

// Everything the components read
export type VisionState = {
    status  : VisionStatus | null;   // Null while the program is not running
    results : ShownResults;          // Only of layers that are on
    motion  : VisionMotion[];        // Newest last
    map     : RoomMapData  | null;   // Null before there is one
    slide   : boolean;               // Slide results along with the picture (this page's own choice)
};


// ================================================================================
// Vision Store
// ================================================================================
// Takes the program's frames, and tells the components that read them
export class VisionStore {
    private state     : VisionState         = {status: null, results: {}, motion: [], map: null, slide: true};
    private listeners : Set<() => void>     = new Set();
    private arrivals  : Map<number, number> = new Map();   // Image `seq` -> browser time it arrived (ms)
    private silent    : number | undefined;                // Timer that notices the program has stopped

    // What `useSyncExternalStore` needs
    readonly subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return (): void => { this.listeners.delete(listener); };
    };
    readonly read = (): VisionState => this.state;

    // Take one frame from the program
    readonly take = (frame: ProgramFrame): void => {
        switch (frame.type) {
            case "vision"        : this.takeResult(frame.data);                                                 break;
            case "vision_motion" : this.change({motion: [...this.state.motion, frame.data].slice(-STEPS_KEPT)}); break;
            case "vision_status" : this.takeStatus(frame.data);                                                 break;
            case "room_map"      : this.change({map: frame.data});                                              break;
        }
    };

    // Note when an image arrived
    imageArrived(seq: number, at: number): void {
        this.arrivals.set(seq, at);
        if (this.arrivals.size > ARRIVALS_KEPT) this.arrivals.delete(this.arrivals.keys().next().value!);
    }

    // Choose whether results slide along with the picture
    setSlide(slide: boolean): void { this.change({slide}); }

    // Keep one layer's newest result
    private takeResult(frame: VisionFrame): void {
        const arrived = this.arrivals.get(frame.image_seq);
        this.change({results: {...this.state.results, [frame.layer]: {...frame, behindMs: (arrived !== undefined) ? Date.now() - arrived : null}}});
    }

    // Keep the newest status, drop the results of layers now off, and forget everything once none has come for a while
    private takeStatus(status: VisionStatus): void {
        window.clearTimeout(this.silent);
        this.silent = window.setTimeout((): void => this.change({status: null, results: {}, motion: [], map: null}), PROGRAM_SILENT_MS);

        const results = {...this.state.results};
        for (const layer of MODEL_LAYERS) { if (!status.layers[layer].on) delete results[layer]; }
        this.change({status, results});
    }

    // Replace part of the state, and tell every reader
    private change(part: Partial<VisionState>): void {
        this.state = {...this.state, ...part};
        for (const listener of this.listeners) listener();
    }
}

// Read one part of the store (the component redraws only when that part is replaced)
export function useVision<T>(store: VisionStore, pick: (state: VisionState) => T): T {
    return useSyncExternalStore(store.subscribe, (): T => pick(store.read()));
}


// --------------------------------------------------------------------------------
// Sliding Along
// --------------------------------------------------------------------------------
// How the picture moved from one image to the newest step (a step that could not be told counts as no movement)
export function movedSince(motion: VisionMotion[], mediaSessionId: string, imageSeq: number): Matrix {
    let total = NOT_MOVED;
    let at    = imageSeq;
    for (const {media_session_id, from_seq, image_seq, step} of motion) {
        if ((media_session_id !== mediaSessionId) || (from_seq !== at)) continue;
        if (step !== null) total = combine(step, total);
        at = image_seq;
    }
    return total;
}

// Two movements as one: `first`, then `second`
function combine(second: Matrix, first: Matrix): Matrix {
    const [a2, b2, c2, d2, e2, f2] = second;
    const [a1, b1, c1, d1, e1, f1] = first;
    return [
        (a2 * a1) + (c2 * b1),      (b2 * a1) + (d2 * b1),
        (a2 * c1) + (c2 * d1),      (b2 * c1) + (d2 * d1),
        (a2 * e1) + (c2 * f1) + e2, (b2 * e1) + (d2 * f1) + f2,
    ];
}

// Whether a layer is switched on in a running program
export function layerOn(status: VisionStatus | null, layer: LayerName): boolean {
    return (status !== null) && status.layers[layer].on;
}
