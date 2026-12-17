/* The history page's Response timing card: each reply's wait, stage by stage.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/ResponseTimingCard`

One row per assistant reply that was timed, from the timing saved with it
(`ChatMessage.timing`). Its stages add up to its total wait, the silence the
participant heard (`replyWaitMs`), in three groups, each with its heading
highlighted in its own color and its parts under it: Google recognizing their
words (STT), writing the reply, and the first sentence's speech (TTS). A line
splits one group from the next. Writing the reply's parts are all of it, then in
a lighter shade the reply's own model calls (its response) and the reply check
beside them (its asterisk's footnote says it runs alongside, so it adds no
time). All of it is highlighted when the reply check held the reply back, and a
second footnote says how long the hold was. TTS's parts are Google synthesizing
the speech, then the network and the browser's buffer before it plays. Times are
in milliseconds, so a column reads at a glance, except the ones that run
longest: the total wait is in seconds, and all of writing the reply, its
response, and synthesis in either. A reply that waited for the avatar to stop talking (or for the chat to
resume) counts its total wait from then, so its stages add up to more. User
Reply runs the other way round the turn, from the end of the reply's audio to
the participant's first word after it (negative when they started before it
ended).

Above the table, one bar shows the typical reply, group by group
(`TypicalStageBar`), in the same colors as the groups' headings. The card shows
only for a chat with something timed; one from before timing was saved has only
the two waits, from its messages' timestamps.

Replies saved before December 2026 can have their words dated too late. A row
whose times can't be right for that reason shows none of the numbers that depend
on them (`clockWasOff`), and the card says how many. A chat that started before
the latency fixes reached the deployed server (`LATENCY_FIXES_DATE`) has a red
warning beside its title.

*/
import type { ReactElement, ReactNode   } from "react";
import      { useMemo                   } from "react";
import      { BsExclamationTriangleFill } from "react-icons/bs";

// From this project
import type { ChatMessage, ChatSession, ReplyTiming             } from "@/api";
import      { MESSAGE_SOURCE_BACKCHANNEL                        } from "@/api";
import type { StageGroupName, StageName                         } from "@/pages/common/debug/debugLabels";
import      { STAGE_GROUP_LABELS, STAGE_LABELS, TIMING_LABELS   } from "@/pages/common/debug/debugLabels";
import      { clockWasOff, formatMs, replyCheckMs, replyFinalMs } from "@/pages/common/debug/useChatTimings";
import      { replyLlmMs, replyStages, replyWaitMs, timingStat  } from "@/pages/common/debug/useChatTimings";
import type { TypicalStage                                      } from "./TypicalStageBar";
import      { TypicalStageBar                                   } from "./TypicalStageBar";

// One reply's row: its place, its text, and each number (null where it wasn't timed or can't be right)
type TimingRow = {
    id          : number;          // The reply's message ID
    number      : number;          // Its place among the chat's replies (counting the untimed ones)
    text        : string;          // What the avatar said
    wait        : number | null;   // The silence the participant heard before it
    recognizing : number | null;   // Their last word -> Google's final text (any wait to start included, before version 2 of the record)
    writing     : number | null;   // The reply worked out, any hold included
    model       : number | null;   // Its own model calls
    check       : number | null;   // The reply check's call
    hold        : number | null;   // The reply gate's hold
    speech      : number | null;   // The first sentence's speech synthesized
    starting    : number | null;   // Saving it, sending its audio, and the browser's buffer
    tts         : number | null;   // The two together
    answered    : number | null;   // Its audio ended -> the participant's first word after it (negative: before it ended)
    clockOff    : boolean;         // Its word times can't be right, so the numbers that depend on them are left out
};

// The rows' timed numbers, by field
type TimedField = "wait" | "recognizing" | "writing" | "model" | "check" | "hold" | "speech" | "starting" | "tts" | "answered";

// A heading, a part's heading under a group's, and a time (each heading sets its alignment with `!`: Bootstrap's
// `th` alignment wins otherwise)
const HEAD_CLASS      = "px-3 py-2 align-bottom text-[11px] font-semibold uppercase leading-tight tracking-wide text-admin-subtext max-w-[7.5rem]";
const PART_HEAD_CLASS = "px-3 pb-2 pt-1 text-right! text-[11px] font-medium lowercase leading-tight text-admin-subtext/80 whitespace-nowrap";
const CELL_CLASS      = "px-3 py-2 text-right whitespace-nowrap tabular-nums";

// A group's name, highlighted in its color
const GROUP_NAME_CLASS = "rounded px-1.5 py-0.5 text-slate-900/80 whitespace-nowrap";

// A held reply's time, highlighted (in a cell, a negative margin as wide as its padding keeps the numbers lined up)
const HELD_CLASS = "rounded bg-violet-100 px-1.5 py-0.5 text-violet-900";

// A name from the code in a footnote (`!`: Bootstrap colors code pink otherwise)
const CODE_CLASS = "rounded bg-slate-100 px-1 font-mono text-admin-text!";

// When the latency fixes reached the deployed server (2 PM in Chicago), and the warning on a chat from before then
const LATENCY_FIXES_DATE = "2026-12-18T14:00:00-06:00";
const OLD_TIMING_CLASS   = "inline-flex items-center gap-1.5 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800";

// The line before each column after the reply's text, but not inside a group
// (`!`: Bootstrap's table cells have no borders otherwise)
const SPLIT_CLASS = "border-l! border-admin-border!";

// Where a time sits: first in its group (a line before it), inside one, or a part of writing the reply (quieter)
type CellPlace = "first" | "inside" | "part";
const CELL_PLACE_CLASS: Record<CellPlace, string> = {first: SPLIT_CLASS, inside: "", part: "text-admin-subtext"};


// --------------------------------------------------------------------------------
// Time Formats
// --------------------------------------------------------------------------------
// A time in whole milliseconds, thousands grouped ("—" when there is none)
function formatWholeMs(ms: number | null): string {
    return (ms === null) ? "—" : `${Math.round(ms).toLocaleString("en-US")} ms`;
}

// A time in seconds, to one decimal ("—" when there is none)
function formatSeconds(ms: number | null): string {
    return (ms === null) ? "—" : `${(ms / 1_000).toFixed(1)} s`;
}


// --------------------------------------------------------------------------------
// Rows
// --------------------------------------------------------------------------------
// Milliseconds from one saved moment to another (null without both)
function msBetween(from: string | null | undefined, to: string | null | undefined): number | null {
    return ((typeof from === "string") && (typeof to === "string")) ? (Date.parse(to) - Date.parse(from)) : null;
}

// One of a reply's stages, from its record (null when it has no such stage)
function stageMs(timing: ReplyTiming, name: StageName): number | null {
    return replyStages(timing).find((stage: {name: StageName}) => stage.name === name)?.ms ?? null;
}

// The chat's timed replies in order (one with no saved timing and no timestamps to use is left out)
function timingRows(messages: ChatMessage[]): TimingRow[] {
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
        const stage    = (pick: (saved: ReplyTiming) => number | null): number | null => (timing === null) ? null : pick(timing);
        const speech   = stage((saved: ReplyTiming) => saved.tts_ms);
        const starting = clockOff ? null : stage((saved: ReplyTiming) => stageMs(saved, "starting"));
        return [{
            id          : message.id,
            number,
            text        : message.content,
            wait        : clockOff ? null : wait,
            recognizing : clockOff ? null : stage(replyFinalMs),
            writing     : stage((saved: ReplyTiming) => saved.generate_ms),
            model       : stage(replyLlmMs),
            check       : stage(replyCheckMs),
            hold        : stage((saved: ReplyTiming) => saved.hold_ms),
            speech,
            starting,
            tts         : ((speech !== null) && (starting !== null)) ? (speech + starting) : null,
            answered    : answeredOff ? null : answered,
            clockOff,
        }];
    });
}

// A number's typical value over the rows (its median)
function typicalOf(rows: TimingRow[], field: TimedField): number | null {
    return timingStat(rows.map((row: TimingRow) => row[field])).typical;
}


// ================================================================================
// Response Timing Card
// ================================================================================
// The typical reply as a bar, then one row per timed reply (nothing for a chat with nothing timed)
export function ResponseTimingCard({session}: {
    session : ChatSession;  // The completed chat, with its messages
}): ReactElement | null {
    const rows = useMemo((): TimingRow[] => timingRows(session.messages), [session.messages]);
    if (rows.length === 0) return null;

    // How many replies were held, and how many have their clock off
    const held     = rows.filter((row: TimingRow) => row.hold !== null).length;
    const clockOff = rows.filter((row: TimingRow) => row.clockOff).length;

    // The typical reply, group by group
    const stages: TypicalStage[] = [
        {name: "stt",     ms: typicalOf(rows, "recognizing")},
        {name: "writing", ms: typicalOf(rows, "writing")    },
        {name: "tts",     ms: typicalOf(rows, "tts")        },
    ];

    // --------------------------------------------------------------------------------
    // Cells
    // --------------------------------------------------------------------------------
    // A group's name, highlighted in its color (its part of the bar has the same color)
    const groupName = (group: StageGroupName): ReactNode => <span className={`${GROUP_NAME_CLASS} ${STAGE_GROUP_LABELS[group].color}`}>{STAGE_GROUP_LABELS[group].label}</span>;

    // A time, where it sits in its group, in milliseconds unless its column says otherwise
    const time = (ms: number | null, place: CellPlace = "first", format: (ms: number | null) => string = formatWholeMs): ReactNode => (
        <td className={`${CELL_CLASS} ${CELL_PLACE_CLASS[place]}`}>{format(ms)}</td>
    );

    // All of writing the reply, highlighted when the reply check held it back (its hover says for how long)
    const writingAll = (row: TimingRow): ReactNode => (
        <td className={`${CELL_CLASS} ${SPLIT_CLASS}`} title={(row.hold === null) ? undefined : `Held back ${formatWholeMs(row.hold)}`}>
            {(row.hold === null) ? formatMs(row.writing) : <span className={`${HELD_CLASS} -mx-1.5`}>{formatMs(row.writing)}</span>}
        </td>
    );

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <section className="rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden">
            {/* Title, and the typical reply */}
            <div className="px-5 py-3 border-b border-admin-border flex flex-col gap-3">
                <div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <div className="text-base font-semibold text-admin-text">Response timing</div>
                        {(Date.parse(session.date) < Date.parse(LATENCY_FIXES_DATE)) ? <span className={OLD_TIMING_CLASS}><BsExclamationTriangleFill aria-hidden="true" className="shrink-0" />Recorded before the latency fixes: STT, Total wait, and network + buffer may be off</span> : null}
                    </div>
                    <div className="text-xs text-admin-subtext mt-0.5">
                        {rows.length} {(rows.length === 1) ? "reply" : "replies"} timed{(held > 0) ? `, ${held} held back` : ""}. Hover a heading for what it measures.
                        {(clockOff > 0) ? ` The clock was off for ${clockOff} of them, so the times that depend on it are left out.` : ""}
                    </div>
                </div>
                <TypicalStageBar answered={typicalOf(rows, "answered")} stages={stages} total={typicalOf(rows, "wait")} />
            </div>

            {/* One row per reply */}
            <div className="overflow-x-auto">
                <table className="w-full text-sm text-admin-text">
                    <thead className="bg-slate-50">
                        <tr>
                            <th className={`${HEAD_CLASS} text-left!`} rowSpan={2}>#</th>
                            <th className={`${HEAD_CLASS} min-w-[14rem] text-left!`} rowSpan={2}>What the avatar said</th>
                            <th className={`${HEAD_CLASS} ${SPLIT_CLASS} text-right!`} rowSpan={2} title={TIMING_LABELS.delay.help}>{TIMING_LABELS.delay.label}</th>
                            <th className={`${HEAD_CLASS} ${SPLIT_CLASS} pb-1! text-center!`} title={STAGE_GROUP_LABELS.stt.help}>{groupName("stt")}</th>
                            <th className={`${HEAD_CLASS} ${SPLIT_CLASS} pb-1! text-center!`} colSpan={3} title={STAGE_GROUP_LABELS.writing.help}>{groupName("writing")}</th>
                            <th className={`${HEAD_CLASS} ${SPLIT_CLASS} pb-1! text-center!`} colSpan={2} title={STAGE_GROUP_LABELS.tts.help}>{groupName("tts")}</th>
                            <th className={`${HEAD_CLASS} ${SPLIT_CLASS} text-right!`} rowSpan={2} title="From the end of this reply's audio to the participant's first word after it (negative when they started before it ended).">User Reply</th>
                        </tr>
                        <tr>
                            <th className={`${PART_HEAD_CLASS} ${SPLIT_CLASS}`} title={STAGE_LABELS.recognizing.help}>final result delay</th>
                            <th className={`${PART_HEAD_CLASS} ${SPLIT_CLASS}`} title="All of it, any hold included">all</th>
                            <th className={PART_HEAD_CLASS} title={TIMING_LABELS.llm.help}>response</th>
                            <th className={PART_HEAD_CLASS} title={TIMING_LABELS.check.help}>check*</th>
                            <th className={`${PART_HEAD_CLASS} ${SPLIT_CLASS}`} title={STAGE_LABELS.speech.help}>synthesis</th>
                            <th className={PART_HEAD_CLASS} title={STAGE_LABELS.starting.help}>network + buffer</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row: TimingRow) => (
                            <tr key={row.id} className="border-t border-admin-border">
                                <td className="px-3 py-2 text-admin-subtext tabular-nums">{row.number}</td>
                                <td className="px-3 py-2 max-w-[16rem] truncate text-admin-subtext" title={row.text}>{row.text}</td>
                                <td className={`${CELL_CLASS} ${SPLIT_CLASS} font-semibold`}>{formatSeconds(row.wait)}</td>
                                {time(row.recognizing)}
                                {writingAll(row)}
                                {time(row.model, "part", formatMs)}
                                {time(row.check, "part")}
                                {time(row.speech, "first", formatMs)}
                                {time(row.starting, "inside")}
                                {time(row.answered)}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {/* Footnotes: the reply check's asterisk, then what a highlighted time means (the hold's length is the chat type's) */}
            <div className="px-5 py-2 border-t border-admin-border flex flex-col gap-1 text-xs text-admin-subtext">
                <div>*The <code className={CODE_CLASS}>reply_check</code> LLM call runs simultaneously with the response generation call; it doesn't add to response times.</div>
                {(held > 0) ? <div>A <span className={HELD_CLASS}>highlighted</span> time under all includes a {formatMs(typicalOf(rows, "hold"))} hold: the reply check thought the participant was mid-thought, so the reply waited before going out.</div> : null}
            </div>
        </section>
    );
}
