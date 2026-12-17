/* The history page's Response timing card: how long each reply took, and what's typical.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/ResponseTimingCard`

One row per assistant reply that was timed. The stages come from the timing
saved with each reply (`ChatMessage.timing`): Google recognizing their words,
any wait to start, the reply being written (its model calls, the reply check
beside them, and any hold), and the first sentence's speech. The total wait is
the silence the participant heard (`replyWaitMs`). "They answered after" runs
the other way round the turn: from the end of the reply's audio to the
participant's first word after it, and is negative when they started before it
ended. Each column's typical value (its median) sits at the top. The card shows
only for a chat with something timed; one from before timing was saved has only
the two waits, from its messages' timestamps.

Replies saved before December 2026 can have their words dated too late. A row
whose times can't be right for that reason shows none of the numbers that depend
on them (`clockWasOff`), and says so.

*/
import type { ReactElement } from "react";
import      { useMemo      } from "react";

// From this project
import type { ChatMessage, ChatSession, ReplyTiming } from "@/api";
import      { MESSAGE_SOURCE_BACKCHANNEL            } from "@/api";
import      { hasProp                               } from "@/pages/chat/chatModes";
import      { STAGE_LABELS, TIMING_LABELS           } from "@/pages/common/debug/debugLabels";
import      { clockWasOff, featuresOff, formatMs, replyCheckMs, replyLlmMs, replyWaitMs, timingStat } from "@/pages/common/debug/useChatTimings";
import      { Pill } from "./ui/Pill";

// One reply's row: its place, its text, and each number (null where it wasn't timed or can't be right)
type TimingRow = {
    id          : number;          // The reply's message ID
    number      : number;          // Its place among the chat's replies (counting the untimed ones)
    text        : string;          // What the avatar said
    wait        : number | null;   // The silence the participant heard before it
    recognizing : number | null;   // Their last word -> Google's final text (any wait to start included, before version 2 of the record)
    waiting     : number | null;   // The final text -> the reply started
    writing     : number | null;   // The reply worked out, any hold included
    model       : number | null;   // Its own model calls
    check       : number | null;   // The reply check's call
    hold        : number | null;   // The reply gate's hold
    speech      : number | null;   // The first sentence's speech
    answered    : number | null;   // Its audio ended -> the participant's first word after it (negative: before it ended)
    clockOff    : boolean;         // Its word times can't be right, so the numbers that depend on them are left out
    off         : string[];        // Shared features switched off for it, and its prop when that wasn't in use
};

// One timed column: the row field it shows, its heading, and what it measures
type TimingColumn = {key: "wait" | "recognizing" | "waiting" | "writing" | "model" | "check" | "hold" | "speech" | "answered"; label: string; help: string};

// The table's timed columns, in order
const TIMING_COLUMNS: TimingColumn[] = [
    {key: "wait",        label: TIMING_LABELS.delay.label,      help: TIMING_LABELS.delay.help},
    {key: "recognizing", label: STAGE_LABELS.recognizing.label, help: STAGE_LABELS.recognizing.help},
    {key: "waiting",     label: STAGE_LABELS.waiting.label,     help: STAGE_LABELS.waiting.help},
    {key: "writing",     label: STAGE_LABELS.writing.label,     help: STAGE_LABELS.writing.help},
    {key: "model",       label: TIMING_LABELS.llm.label,        help: TIMING_LABELS.llm.help},
    {key: "check",       label: TIMING_LABELS.check.label,      help: TIMING_LABELS.check.help},
    {key: "hold",        label: "Held back",                    help: "How long the reply was held back while the participant seemed mid-thought."},
    {key: "speech",      label: STAGE_LABELS.speech.label,      help: STAGE_LABELS.speech.help},
    {key: "answered",    label: "They answered after",          help: "From the end of this reply's audio to the participant's first word after it. Negative when they started before it ended."},
];


// --------------------------------------------------------------------------------
// Rows
// --------------------------------------------------------------------------------
// Milliseconds from one saved moment to another (null without both)
function msBetween(from: string | null | undefined, to: string | null | undefined): number | null {
    return ((typeof from === "string") && (typeof to === "string")) ? (Date.parse(to) - Date.parse(from)) : null;
}

// The chat's timed replies in order (one with no saved timing and no timestamps to use is left out)
// (`withProp`: the chat's task gives its avatar a prop, so a reply that ran without it in use says so)
function timingRows(messages: ChatMessage[], withProp: boolean): TimingRow[] {
    // Signs of listening said over a reply are neither the turn it answers nor an answer to it
    const turns   = messages.filter((message: ChatMessage) => message.source !== MESSAGE_SOURCE_BACKCHANNEL);
    const replies = turns.filter((turn: ChatMessage) => turn.role === "assistant");

    return turns.flatMap((message: ChatMessage, index: number): TimingRow[] => {
        if (message.role !== "assistant") return [];
        const timing = message.timing ?? null;
        const number = replies.indexOf(message) + 1;

        // The participant's turn just before it (a turn the avatar started has none), and the last reply
        const before   = (index > 0) ? turns[index - 1] : null;
        const lastWord = (before?.role === "user") ? before.end_ts : null;
        const lastSaid = (number > 1) ? replies[number - 2].end_ts : null;

        // The wait: from its record, or for an older reply from the timestamps, less any of it the avatar
        // was still talking for
        const delay    = msBetween(lastWord, message.start_ts);
        const talking  = msBetween(lastWord, lastSaid) ?? 0;
        const clockOff = (timing === null) ? ((delay !== null) && (delay < 0)) : clockWasOff(timing);
        const recorded = (timing?.version !== undefined) ? replyWaitMs(timing) : null;
        const wait     = recorded ?? ((delay === null) ? null : (delay - ((talking > 0) ? talking : 0)));

        // Their answer needs their own turn right after it (whose words can be the ones dated too late)
        const next        = turns[index + 1];
        const nextTiming  = turns[index + 2]?.timing ?? null;
        const answered    = (next?.role === "user") ? msBetween(message.end_ts, next.start_ts) : null;
        const answeredOff = (nextTiming !== null) && clockWasOff(nextTiming);

        // The stages, from the timing saved with it (older replies have none)
        if ((timing === null) && (delay === null) && (answered === null)) return [];
        const stage = (pick: (saved: ReplyTiming) => number | null): number | null => (timing === null) ? null : pick(timing);
        return [{
            id          : message.id,
            number,
            text        : message.content,
            wait        : clockOff ? null : wait,
            recognizing : clockOff ? null : stage((saved: ReplyTiming) => saved.final_ms ?? saved.stt_ms),
            waiting     : stage((saved: ReplyTiming) => saved.wait_ms ?? null),
            writing     : stage((saved: ReplyTiming) => saved.generate_ms),
            model       : stage(replyLlmMs),
            check       : stage(replyCheckMs),
            hold        : stage((saved: ReplyTiming) => saved.hold_ms),
            speech      : stage((saved: ReplyTiming) => saved.tts_ms),
            answered    : answeredOff ? null : answered,
            clockOff,
            off         : (timing === null) ? [] : featuresOff(timing, withProp),
        }];
    });
}


// ================================================================================
// Response Timing Card
// ================================================================================
// Each column's typical value, then one row per timed reply (nothing for a chat with nothing timed)
export function ResponseTimingCard({session}: {
    session : ChatSession;  // The completed chat, with its messages
}): ReactElement | null {
    const rows = useMemo((): TimingRow[] => timingRows(session.messages, hasProp(session.chat_type)), [session.messages, session.chat_type]);
    if (rows.length === 0) return null;

    // How many replies were held, and how many have their clock off
    const held     = rows.filter((row: TimingRow) => row.hold !== null).length;
    const clockOff = rows.filter((row: TimingRow) => row.clockOff).length;
    return (
        <section className="rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden">
            {/* -------------------------------------------------------------------------------- */}
            {/* Title and Typical Values */}
            {/* -------------------------------------------------------------------------------- */}
            <div className="px-5 py-3 border-b border-admin-border flex flex-wrap items-start justify-between gap-3">
                <div>
                    <div className="text-base font-semibold text-admin-text">Response timing</div>
                    <div className="text-xs text-admin-subtext mt-0.5">
                        {rows.length} {(rows.length === 1) ? "reply" : "replies"} timed{(held > 0) ? `, ${held} held back` : ""}. Hover a heading for what it measures.
                    </div>
                    {(clockOff > 0) ? <div className="text-xs text-admin-subtext mt-0.5">The clock was off for {clockOff} of them, so the times that depend on it are left out.</div> : null}
                </div>
                <div className="flex flex-wrap gap-2 justify-end">
                    {TIMING_COLUMNS.map((column: TimingColumn) => (
                        <Pill key={column.key} label={column.label} value={formatMs(timingStat(rows.map((row: TimingRow) => row[column.key])).typical)} />
                    ))}
                </div>
            </div>

            {/* -------------------------------------------------------------------------------- */}
            {/* One Row per Reply */}
            {/* -------------------------------------------------------------------------------- */}
            <div className="overflow-x-auto">
                <table className="w-full text-sm text-admin-text">
                    <thead>
                        <tr className="text-left text-[11px] uppercase tracking-wide text-admin-subtext">
                            <th className="px-3 py-2 font-semibold">#</th>
                            {TIMING_COLUMNS.map((column: TimingColumn) => <th key={column.key} className="px-3 py-2 font-semibold whitespace-nowrap" title={column.help}>{column.label}</th>)}
                            <th className="px-3 py-2 font-semibold whitespace-nowrap" title="Shared features switched off for this reply, and its avatar's prop when that wasn't in use">Off</th>
                            <th className="px-3 py-2 font-semibold">What it said</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row: TimingRow) => (
                            <tr key={row.id} className="border-t border-admin-border">
                                <td className="px-3 py-2 text-admin-subtext tabular-nums">{row.number}</td>
                                {TIMING_COLUMNS.map((column: TimingColumn) => <td key={column.key} className="px-3 py-2 whitespace-nowrap tabular-nums">{formatMs(row[column.key])}</td>)}
                                <td className="px-3 py-2 whitespace-nowrap text-admin-subtext">{(row.off.length > 0) ? row.off.join(", ") : "—"}</td>
                                <td className="px-3 py-2 max-w-[28rem] truncate text-admin-subtext" title={row.text}>{row.text}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
