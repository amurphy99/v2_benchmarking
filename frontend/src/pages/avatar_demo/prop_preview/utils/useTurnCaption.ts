/* Say what the previewed avatar is doing, a step of a turn at a time.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/utils/useTurnCaption`

A plan sets the avatar's conversation state inside the avatar, so the page
can't read it back. A turn on the prop preview page is built with its own times
(`propTurns`), and this hook shows what each one means as it comes: the state,
and what the avatar is doing in it. An example plan has no such times, so while
one runs the caption only names it (the state is the plan's own). While a reply
plays the caption says so, whatever was shown before, and it goes back to idle
when the reply ends (the reply's plan sets idle as its audio starts).

*/
import { useEffect, useRef, useState } from "react";

// From this project
import type { ConversationState } from "@/pages/common/avatar/avatarRegistry";

// What the caption can say about the state: one of the conversation states, or that an example plan is setting it
export type CaptionState = ConversationState | "plan";

// What the caption says: the state, and what the avatar is doing in it ("" for nothing more, but never while a plan
// sets the state: the caption is then these words alone)
export type TurnCaption = {state: CaptionState; doing: string};

// One caption of a turn, shown this long after the turn starts
export type CaptionStep = TurnCaption & {atMs: number};

// What the page drives
export type TurnCaptions = {
    caption : TurnCaption;                      // What to show now
    play    : (steps: CaptionStep[]) => void;   // Show a turn's captions at their times (in place of any still to come)
    say     : (caption: TurnCaption) => void;   // Show one now (in place of any still to come)
};

// Nothing going on, and a reply playing
const PREVIEW_CAPTION_IDLE     : TurnCaption = {state: "idle",     doing: ""};
const PREVIEW_CAPTION_SPEAKING : TurnCaption = {state: "speaking", doing: "the reply is playing"};


// --------------------------------------------------------------------------------
// Turn Caption
// --------------------------------------------------------------------------------
// Keep the caption for the avatar on the page (`speaking`: a reply is playing)
export function useTurnCaption(speaking: boolean): TurnCaptions {
    const [caption, setCaption] = useState<TurnCaption>(PREVIEW_CAPTION_IDLE);

    // Captions still to come, and whether a reply has been playing
    const timersRef = useRef<number[]>([]);
    const spokeRef  = useRef<boolean>(false);

    // Drop the captions still to come
    const clear = (): void => {
        timersRef.current.forEach((timer: number) => window.clearTimeout(timer));
        timersRef.current = [];
    };
    useEffect(() => clear, []);

    // Back to idle once a reply that was playing ends
    useEffect(() => {
        if (speaking) { spokeRef.current = true; return; }
        if (!spokeRef.current) return;
        spokeRef.current = false;
        setCaption(PREVIEW_CAPTION_IDLE);
    }, [speaking]);

    // A turn's captions, each at its time
    const play = (steps: CaptionStep[]): void => {
        clear();
        for (const {atMs, state, doing} of steps) timersRef.current.push(window.setTimeout(() => setCaption({state, doing}), atMs));
    };

    // One caption now
    const say = (next: TurnCaption): void => {
        clear();
        setCaption(next);
    };

    return {caption: speaking ? PREVIEW_CAPTION_SPEAKING : caption, play, say};
}
