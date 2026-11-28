/* When reply audio is heard: the speakers' clock, and recent replies' moments.
--------------------------------------------------------------------------------
`@frontend/src/hooks/live-chat/replyMoments`

A backend plan can time a step to a moment of a reply
(`backend/chat_app/websocket/consumers/HARNESS_PROTOCOL.md` §4): its first audio heard, a numbered
sentence's first audio, or its last audio's end. The audio player
(`useAudioPlayer`) notes each chunk it schedules here, in its timeline's own
seconds, and the moments are turned into page time (`performance.now()`) as
they are read, so they follow the speakers' clock. A brand-new timeline's clock
can take a moment to start, and until it runs its reply's moments read as
unknown. A paused reply's timeline stands still, so its moments move later by
as long as the pause lasts.

When playback is cut off, each reply's moments are frozen in page time first:
one already heard ends then (its later sentences never play), and one not heard
yet never started. Each reply cut off comes back with how much of its audio had
been heard, which the player reports so the backend can work out the words
heard (`tts_playback` with `cut_off`, `CLIENT_PROTOCOL.md` §2.5).

*/
import type { RefObject } from "react";

// Replies whose moments are kept (the plan scheduler only looks at the latest few)
const TTS_REPLY_HISTORY = 8;


// --------------------------------------------------------------------------------
// Reply Types
// --------------------------------------------------------------------------------
// One reply's moments, in page time (`performance.now()` ms)
export type ScheduledReply = {
    responseId : number;
    startMs    : number | null;          // Its first audio heard (null until its timeline's clock runs)
    endMs      : number | null;          // Its last audio's end (null until its `last` chunk is scheduled or it is cut off)
    sentences  : Map<number, number>;    // Each numbered sentence's first audio
};

// One reply as the player keeps it: moments in its timeline's seconds (page time once cut off)
export interface ReplyRecord {
    responseId : number;
    ctx        : AudioContext;            // Timeline its chunks are scheduled on
    startSec   : number;                  // Its first audio, on that timeline
    endSec     : number | null;           // Its last audio's end (null until its `last` chunk is scheduled)
    sentences  : Map<number, number>;     // Each numbered sentence's first audio, on that timeline
    spans      : [number, number][];      // When each of its chunks plays and stops, on that timeline
    frozen     : ScheduledReply | null;   // Its moments in page time, once it is cut off
}

// A reply whose audio was dropped before its end, and how much of that audio had been heard
export type CutOffReply = {responseId: number; heardMs: number};


// --------------------------------------------------------------------------------
// The Speakers' Clock
// --------------------------------------------------------------------------------
// Context time reaching the speakers now (the render clock until the output reports a timestamp,
// and never past it: a paused timeline's last timestamp goes stale while the page's clock runs on)
export function heardTime(ctx: AudioContext): number {
    const stamp = ctx.getOutputTimestamp();
    if ((stamp.contextTime === undefined) || (stamp.performanceTime === undefined) || (stamp.performanceTime <= 0)) return ctx.currentTime;
    return Math.min(ctx.currentTime, stamp.contextTime + ((performance.now() - stamp.performanceTime) / 1_000));
}

// Whether a timeline's clock has started (a brand-new one's stays at 0 for a moment)
function clockStarted(ctx: AudioContext): boolean {
    return (ctx.state !== "closed") && (ctx.currentTime > 0);
}


// ================================================================================
// Reply Moments
// ================================================================================
// Note one chunk on its reply: the reply's start, its sentence's start, and the reply's end
// (from its first, numbered, and `last` chunks, in its timeline's seconds)
export function noteReplyChunk(
    replies    : ReplyRecord[],         // The player's recent replies (a new one is added, the oldest dropped)
    responseId : number,                // The reply the chunk belongs to
    sentence   : number | undefined,    // The chunk's sentence number, when the backend sends one
    last       : boolean,               // The chunk is the reply's last
    startSec   : number,                // When it plays, on its timeline
    endSec     : number,                // ...and stops
    ctx        : AudioContext,          // The timeline
): void {
    let reply = replies.find((known: ReplyRecord) => known.responseId === responseId);
    if (reply === undefined) {
        reply = {responseId, ctx, startSec, endSec: null, sentences: new Map(), spans: [], frozen: null};
        replies.push(reply);
        if (replies.length > TTS_REPLY_HISTORY) replies.shift();
    }

    // A sentence starts with its first chunk
    if ((typeof sentence === "number") && Number.isInteger(sentence) && !reply.sentences.has(sentence)) reply.sentences.set(sentence, startSec);
    if (last) reply.endSec = endSec;
    reply.spans.push([startSec, endSec]);
}

// A reply's moments in page time (frozen once cut off; unknown until its timeline's clock starts)
export function replyMoments(reply: ReplyRecord): ScheduledReply {
    if (reply.frozen !== null) return reply.frozen;
    if (!clockStarted(reply.ctx)) return {responseId: reply.responseId, startMs: null, endMs: null, sentences: new Map()};
    const heardMs = (sec: number): number => performance.now() + ((sec - heardTime(reply.ctx)) * 1_000);
    return {
        responseId : reply.responseId,
        startMs    : heardMs(reply.startSec),
        endMs      : (reply.endSec === null) ? null : heardMs(reply.endSec),
        sentences  : new Map([...reply.sentences].map(([sentence, sec]: [number, number]): [number, number] => [sentence, heardMs(sec)])),
    };
}

// Whether a reply has audio left to pause: started, not all rendered yet, and not cut off
// (rendered audio plays out even on a suspended timeline, so a later pause would hold nothing)
export function replyPlaying(reply: ReplyRecord): boolean {
    if ((reply.frozen !== null) || !clockStarted(reply.ctx)) return false;
    return (reply.startSec <= reply.ctx.currentTime) && ((reply.endSec === null) || (reply.endSec > reply.ctx.currentTime));
}


// --------------------------------------------------------------------------------
// Cutting Replies Off
// --------------------------------------------------------------------------------
// How much of a reply's audio has reached the speakers, in ms (gaps and pauses don't count)
function replyHeardMs(reply: ReplyRecord): number {
    if (!clockStarted(reply.ctx)) return 0;
    const heardSec = heardTime(reply.ctx);
    let playedSec  = 0;
    for (const [startSec, endSec] of reply.spans) {
        if      (heardSec >= endSec  ) playedSec += endSec   - startSec;
        else if (heardSec >  startSec) playedSec += heardSec - startSec;
    }
    return Math.round(playedSec * 1_000);
}

// Cut off every reply not over yet, freezing its moments in page time before its timeline closes
// (one already heard ends now, without its later sentences; one not heard yet never started),
// and return each one cut off with how much of its audio had been heard
export function cutOffReplies(repliesRef: RefObject<ReplyRecord[]>, nowMs: number): CutOffReply[] {
    const kept : ReplyRecord[] = [];
    const cut  : CutOffReply[] = [];
    for (const reply of repliesRef.current) {
        // One cut off earlier stays as it was frozen then
        if (reply.frozen !== null) { kept.push(reply); continue; }

        // One not heard yet never started
        const moments = replyMoments(reply);
        if ((moments.startMs === null) || (moments.startMs > nowMs)) { cut.push({responseId: reply.responseId, heardMs: 0}); continue; }

        // One still playing ends now, without the sentences it never reached
        if ((moments.endMs === null) || (moments.endMs > nowMs)) {
            cut.push({responseId: reply.responseId, heardMs: replyHeardMs(reply)});
            moments.endMs = nowMs;
            for (const [sentence, startMs] of moments.sentences) {
                if (startMs > nowMs) moments.sentences.delete(sentence);
            }
        }
        kept.push({...reply, frozen: moments});
    }
    repliesRef.current = kept;
    return cut;
}
