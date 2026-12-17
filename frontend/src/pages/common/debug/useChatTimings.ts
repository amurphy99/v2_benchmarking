/* Reply timing for debug mode and the admin pages: stages and typical values.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/debug/useChatTimings`

The hook keeps every reply's timing from the backend's `reply_timing` frames (a
later frame for the same reply replaces the earlier one, adding the wait the
participant heard) and every ping's round trip, and works out each number the
pills show. A reply's number shows the latest value, and the chat's typical one
(its median, which one odd reply can't move). A reply without that stage (a
scripted line makes no model call) leaves it out of that number. The round trip
is timed every few seconds, so one ping says little: it shows a recent average
that leans on the newest pings, and the whole session's average, as the robot
page shows its own (`RunningStat`, which that page uses too). The hook also keeps
whether the voice detector hears a voice right now (`voice_activity`, debug mode
only). The chat page's debug mode and the admin live chat page both use it.

The helpers read one reply's record (`ReplyTiming`, live or saved with its
message), so the admin history page uses them too: the wait the participant
heard, its stages for a breakdown, the reply's own model calls, what was
switched off for it (its features, and its avatar's prop when that wasn't in
use), and the times in words.

NOTE: A reply saved before version 2 of its record can have its words dated too
      late, by as long as its chat took to connect (the backend's
      `websocket/services/reply_timing.py`). `clockWasOff` tells which ones
      can't be right, so a page can leave their times out.

*/
import { useCallback, useMemo, useState } from "react";

// From this project
import type { ReplyTiming                                                    } from "@/api";
import type { ReplyTimingFrame                                               } from "@/hooks/live-chat/debugFrames";
import type { StageName, TimingName                                          } from "./debugLabels";
import      { PROP_LABEL, PROP_LEVEL_LABELS, REPLY_WAIT_LABELS, featureLabel } from "./debugLabels";

// The reply check's label among a reply's model calls (`ReplyCheckAPI.check` in `harnesses/features/reply_gate/reply_check_api.py`)
const REPLY_CHECK_LABEL = "check";

// The soonest Google returns a final after the last word (a record that says sooner has its clock off)
const FINAL_SOONEST_MS = 500;

// A wait shorter than this is only the reply starting, so a breakdown or a table leaves it out
export const REPLY_WAIT_SHOWN_MS = 100;

// Share of a recent average the newest sample takes (the robot page's backend uses the same: `RECENT_READING_SHARE`
// in `experimental/buddy/config.py`)
const RECENT_SAMPLE_SHARE = 0.125;

// One model call in a reply's timing
export type ModelCall = ReplyTiming["calls"][number];

// One reply number on the pills: the latest value, and their median (both null before the first)
export type TimingStat = {last: number | null; typical: number | null};

// The numbers each reply gives (every timing number but the round trip)
export type ReplyNumberName = Exclude<TimingName, "network">;

// What two averages need: one that leans on the newest samples, and one of every sample (no list is kept)
export type RunningStat = {recent: number | null; sum: number; count: number};

// Everything the pills and the breakdown show: each reply number, the round trip, and the latest reply's whole record
export type ChatTimings = Record<ReplyNumberName, TimingStat> & {network: RunningStat; lastReply: ReplyTimingFrame | null};

// One stage of a reply's wait: which, how long it took, and any detail on it
export type ReplyStage = {name: StageName; ms: number | null; parts?: string[]};


// --------------------------------------------------------------------------------
// The Wait They Heard
// --------------------------------------------------------------------------------
// What a reply's wait counts from, when that isn't the participant's last word (null when it is)
export function waitCountsFrom(timing: ReplyTiming): string | null {
    if (timing.wait_for === "paused")               return "from when the chat resumed";
    if (timing.wait_for === "manual")               return "from when the reply was asked for";
    if ((timing.avatar_until_ms ?? null) !== null)  return "from when the avatar stopped talking";
    return null;
}

// The silence before the avatar spoke, once it could have: the delay, less any of it nobody was waiting
// (the avatar was still talking, or the chat was paused and the reply started as it resumed)
export function replyWaitMs(timing: ReplyTiming): number | null {
    if (timing.delay_ms === null) return null;
    const asked = (timing.wait_for === "paused") || (timing.wait_for === "manual");
    return timing.delay_ms - ((asked ? timing.stt_ms : timing.avatar_until_ms) ?? 0);
}

// Their last word -> Google's final text (before version 2 of the record, any wait to start was in it too)
export function replyFinalMs(timing: ReplyTiming): number | null {
    return timing.final_ms ?? timing.stt_ms;
}

// Whether a record's word times can't be right (see the NOTE above)
export function clockWasOff(timing: ReplyTiming): boolean {
    return (timing.version === undefined) && (timing.stt_ms !== null) && (timing.stt_ms < FINAL_SOONEST_MS);
}


// --------------------------------------------------------------------------------
// A Reply's Model Calls
// --------------------------------------------------------------------------------
// The reply's own model calls: every one but the reply check's
export function ownCalls(timing: ReplyTiming): ModelCall[] {
    return timing.calls.filter((call: ModelCall) => call.label !== REPLY_CHECK_LABEL);
}

// The reply's own model calls, added up (null when it made none)
export function replyLlmMs(timing: ReplyTiming): number | null {
    return totalMs(ownCalls(timing));
}

// The reply check's call (null when it didn't run)
export function replyCheckMs(timing: ReplyTiming): number | null {
    return totalMs(timing.calls.filter((call: ModelCall) => call.label === REPLY_CHECK_LABEL));
}

// Calls' lengths added up (null for no calls)
function totalMs(calls: ModelCall[]): number | null {
    return (calls.length === 0) ? null : calls.reduce((sum: number, call: ModelCall) => sum + call.ms, 0);
}


// --------------------------------------------------------------------------------
// Breakdowns and Words
// --------------------------------------------------------------------------------
// A reply's stages in order: their words recognized, any wait to start, the reply written (its own calls,
// the check alongside them, any hold), its first sentence's speech, and starting to play
export function replyStages(timing: ReplyTiming): ReplyStage[] {
    const {stt_ms, generate_ms, tts_ms, hold_ms, delay_ms} = timing;

    // Before version 2, recognition and any wait were one number
    const finalMs = replyFinalMs(timing);
    const waitMs  = timing.wait_ms ?? null;

    // Starting to play counts from when the reply could: it was made, and the avatar's last one was over
    const starting = ((stt_ms !== null) && (tts_ms !== null) && (delay_ms !== null))
        ? (delay_ms - Math.max(stt_ms + generate_ms + tts_ms, timing.avatar_until_ms ?? 0))
        : null;

    // What the reply's work was made of
    const check = replyCheckMs(timing);
    const parts = ownCalls(timing).map((call: ModelCall) => `${call.label} ${formatMs(call.ms)}`);
    if (parts.length === 0) parts.push("no model call");
    if (check   !== null)   parts.push(`check ${formatMs(check)} alongside`);
    if (hold_ms !== null)   parts.push(`hold ${formatMs(hold_ms)}`);

    const stages: ReplyStage[] = [{name: "recognizing", ms: finalMs}];
    if ((waitMs !== null) && (waitMs >= REPLY_WAIT_SHOWN_MS)) stages.push({name: "waiting", ms: waitMs, parts: [REPLY_WAIT_LABELS[timing.wait_for ?? ""]]});
    stages.push(
        {name: "writing",  ms: generate_ms, parts},
        {name: "speech",   ms: tts_ms            },
        {name: "starting", ms: starting          },
    );
    return stages;
}

// What was off for a reply: each shared feature that was off, and its prop when that wasn't in use
// (`withProp`: the task's avatar has a prop; a reply from before the prop had levels says nothing)
export function featuresOff(timing: ReplyTiming, withProp: boolean): string[] {
    const off  = Object.entries(timing.features).filter(([, on]: [string, boolean]) => !on).map(([name]: [string, boolean]) => featureLabel(name));
    const prop = timing.prop;
    if (withProp && ((prop === "none") || (prop === "shown"))) off.push(`${PROP_LABEL.label} ${PROP_LEVEL_LABELS[prop].label.toLowerCase()}`);
    return off;
}

// A time in words: whole milliseconds under a second either way, else seconds to one decimal ("—" when there is none)
export function formatMs(ms: number | null): string {
    if (ms === null) return "—";
    return (Math.abs(ms) < 1_000) ? `${Math.round(ms)} ms` : `${(ms / 1_000).toFixed(1)} s`;
}

// The latest value, and the median of the values present (both null when there are none)
export function timingStat(values: (number | null)[]): TimingStat {
    const present = values.filter((value: number | null): value is number => value !== null);
    if (present.length === 0) return {last: null, typical: null};

    // The middle value, or halfway between the middle two
    const sorted = [...present].sort((a: number, b: number) => a - b);
    const middle = sorted.length / 2;
    const median = Number.isInteger(middle) ? ((sorted[middle - 1] + sorted[middle]) / 2) : sorted[Math.floor(middle)];
    return {last: present[present.length - 1], typical: median};
}


// --------------------------------------------------------------------------------
// Running Averages
// --------------------------------------------------------------------------------
// A stat before its first sample
export const EMPTY_STAT: RunningStat = {recent: null, sum: 0, count: 0};

// Add one sample (the recent average starts as the first sample, then moves a share of the way to each new one)
export function addSample(stat: RunningStat, value: number): RunningStat {
    const recent = (stat.recent === null) ? value : stat.recent + ((value - stat.recent) * RECENT_SAMPLE_SHARE);
    return {recent, sum: stat.sum + value, count: stat.count + 1};
}

// Average of every sample so far (null before the first)
export function averageOf(stat: RunningStat): number | null {
    return (stat.count > 0) ? (stat.sum / stat.count) : null;
}


// ================================================================================
// Chat Timings
// ================================================================================
// Collect the chat's reply timings and round trips, and work out the pills' numbers
export function useChatTimings(): {
    timings         : ChatTimings;                         // Each number, and the latest reply's record
    replies         : ReplyTimingFrame[];                  // Every reply's record, oldest first
    voiceHeard      : boolean;                             // The voice detector hears a voice right now
    noteReplyTiming : (timing: ReplyTimingFrame) => void;  // A `reply_timing` frame arrived
    noteLatency     : (ms: number) => void;                // A ping's round trip came back
    noteVoice       : (voice: boolean) => void;            // A `voice_activity` frame arrived: a voice started, or stopped
} {
    const [replies,    setReplies   ] = useState<ReplyTimingFrame[]>([]);
    const [network,    setNetwork   ] = useState<RunningStat>(EMPTY_STAT);
    const [voiceHeard, setVoiceHeard] = useState(false);

    // A reply's later frame replaces its earlier one in place
    const noteReplyTiming = useCallback((timing: ReplyTimingFrame): void => {
        setReplies((known: ReplyTimingFrame[]) => known.some((reply: ReplyTimingFrame) => reply.response_id === timing.response_id)
            ? known.map((reply: ReplyTimingFrame) => (reply.response_id === timing.response_id) ? timing : reply)
            : [...known, timing]);
    }, []);

    // Each ping's round trip, and each voice the detector hears start and stop
    const noteLatency = useCallback((ms: number): void => { setNetwork((stat: RunningStat) => addSample(stat, ms)); }, []);
    const noteVoice   = useCallback((voice: boolean): void => { setVoiceHeard(voice); }, []);

    // Each reply number's latest value and typical one, and the round trip's two averages
    const timings = useMemo((): ChatTimings => ({
        network,
        delay     : timingStat(replies.map(replyWaitMs)),
        stt       : timingStat(replies.map(replyFinalMs)),
        llm       : timingStat(replies.map(replyLlmMs)),
        check     : timingStat(replies.map(replyCheckMs)),
        tts       : timingStat(replies.map((reply: ReplyTimingFrame) => reply.tts_ms)),
        lastReply : (replies.length > 0) ? replies[replies.length - 1] : null,
    }), [replies, network]);

    return {timings, replies, voiceHeard, noteReplyTiming, noteLatency, noteVoice};
}
