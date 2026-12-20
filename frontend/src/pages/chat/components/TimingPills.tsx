/* Debug mode's timing pills: the reply's waits and stages, and the network.
--------------------------------------------------------------------------------
`@frontend/src/pages/chat/components/TimingPills`

Shown under the chat's title in debug mode: the total wait first, then the
reply's stages, and the round trip to the server last. Each pill puts what it
measures (a small label with its icon) over its main value, with a second,
smaller one in the pill's color at the right edge (`useChatTimings`; left out
on phones). A reply's number shows its latest value and the chat's typical one.
Server ↔ Page shows its recent average and the whole session's, as the robot
page does. Both second values read "avg", though a reply's is its median. Two
lines high, all six fit in one row on the chat page. Hovering a pill says what
it measures. Each kind of number has its own color and icon, and Response and
Reply Check share theirs, as both are model calls. Every pill is at least as
wide as the widest label and the widest numbers ("999 ms" beside "avg 999 ms"),
so a pill keeps its size as its numbers change, and in a chat type with a reply
check the Reply Check pill holds its place from the start.

The Total wait pill opens the latest reply's breakdown, stage by stage
(`replyStages`): Google recognizing their words, any wait to start and why, the
reply being written (its model calls, the reply check beside them, and any
hold), the first sentence's speech, and the network and the browser's buffer
before it plays. When they spoke over the avatar, or the chat was paused, the
wait counts from when that ended, and the breakdown says so.

The STT Delay pill's microphone lights up while the voice detector hears a
voice. The detector only watches: how it compares with Google is on the chat's
history page (`VoiceComparisonCard`).

*/
import type { ReactElement, ReactNode } from "react";
import      { useState                } from "react";
import type { IconType                } from "react-icons";
import      { BsChevronDown, BsCpu, BsMic, BsMicFill, BsSoundwave, BsStopwatch, BsWifi } from "react-icons/bs";

// From this project
import type { ReplyTimingFrame                                              } from "@/hooks/live-chat/debugFrames";
import type { TimingName                                                    } from "@/pages/common/debug/debugLabels";
import      { REPLY_CHECK_FEATURES, STAGE_LABELS, TIMING_LABELS             } from "@/pages/common/debug/debugLabels";
import type { ChatTimings, ReplyNumberName, ReplyStage                      } from "@/pages/common/debug/useChatTimings";
import      { averageOf, formatMs, replyStages, replyWaitMs, waitCountsFrom } from "@/pages/common/debug/useChatTimings";

// The pills' shape: the label over the two values
// (`!`: Bootstrap's border, padding, and fonts win otherwise)
const TIMING_PILL_CLASS = "flex min-w-40 flex-col items-start gap-0.5 whitespace-nowrap rounded-xl! border! px-3! py-1.5! text-left";

// A pill that opens a breakdown: it can be clicked, and shows the keyboard's focus
const TIMING_BUTTON_CLASS = "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2";

// One kind of number's look: its icon, the pill's colors, and its main value's color
type PillLook = {icon: IconType; colors: string; value: string};

// Each number's look (Response and Reply Check share a color and an icon: both are model calls)
const TIMING_PILL_LOOKS: Record<TimingName, PillLook> = {
    delay   : {icon: BsStopwatch, colors: "border-chat-accent/30! bg-chat-accentSoft text-chat-accent", value: "text-chat-text"   },
    stt     : {icon: BsMic,       colors: "border-emerald-200! bg-emerald-50 text-emerald-700",         value: "text-emerald-950"},
    network : {icon: BsWifi,      colors: "border-sky-200! bg-sky-50 text-sky-700",                     value: "text-sky-950"    },
    llm     : {icon: BsCpu,       colors: "border-violet-200! bg-violet-50 text-violet-700",            value: "text-violet-950" },
    check   : {icon: BsCpu,       colors: "border-violet-200! bg-violet-50 text-violet-700",            value: "text-violet-950" },
    tts     : {icon: BsSoundwave, colors: "border-amber-200! bg-amber-50 text-amber-700",               value: "text-amber-950"  },
};

// A pill's two values: its main one, and the second one at its right (each null before the first)
type PillValues = {main: number | null; second: number | null};


// --------------------------------------------------------------------------------
// Pill Pieces
// --------------------------------------------------------------------------------
// One number: its icon and name over its two values (the second at the right, not on phones)
function PillText({name, values, expanded, icon}: {
    name      : TimingName;  // Which number
    values    : PillValues;  // Its main value, and the second one
    expanded? : boolean;     // Whether the breakdown it opens is open (left out for a pill that opens nothing)
    icon?     : ReactNode;   // Drawn in place of the number's own icon
}): ReactElement {
    const look = TIMING_PILL_LOOKS[name];
    const Icon = look.icon;
    return (
        <>
            {/* What it measures */}
            <span className="flex w-full items-center gap-1.5 text-xs font-semibold uppercase leading-4 tracking-wider">
                {icon ?? <Icon aria-hidden="true" className="shrink-0" />}
                {TIMING_LABELS[name].label}
                {(expanded !== undefined) ? <BsChevronDown aria-hidden="true" className={`ml-auto shrink-0 ${expanded ? "rotate-180" : ""}`} /> : null}
            </span>

            {/* The main value, and the second one in the pill's color at the right edge, on its baseline */}
            <span className="flex w-full items-baseline justify-between gap-2">
                <span className={`text-base font-semibold leading-5 tabular-nums ${look.value}`}>{formatMs(values.main)}</span>
                <span className="hidden text-xs leading-4 tabular-nums sm:block">avg {formatMs(values.second)}</span>
            </span>
        </>
    );
}

// One pill (hovering it says what it measures)
function TimingPill({name, values}: {name: TimingName; values: PillValues}): ReactElement {
    return <span className={`${TIMING_PILL_CLASS} ${TIMING_PILL_LOOKS[name].colors}`} title={TIMING_LABELS[name].help}><PillText name={name} values={values} /></span>;
}

// The voice detector's light: lit while it hears a voice (its negative margin keeps the label's line height)
function VoiceLight({heard}: {heard: boolean}): ReactElement {
    const Mic = heard ? BsMicFill : BsMic;
    return (
        <span
            aria-label = {heard ? "The voice detector hears a voice" : "The voice detector hears no voice"}
            className  = {`-my-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${heard ? "bg-emerald-500 text-white ring-4 ring-emerald-200" : "bg-white text-emerald-600/60 ring-1 ring-emerald-200"}`}
            role       = "img"
        >
            <Mic aria-hidden="true" size={11} />
        </span>
    );
}


// ================================================================================
// Timing Pills
// ================================================================================
// Every number's main value and second one, Total wait first (it opens the reply breakdown), the round trip last
export default function TimingPills({timings, features, voiceHeard}: {
    timings    : ChatTimings;  // Every number, and the latest reply's record (`useChatTimings`)
    features   : string[];     // The chat type's shared features (one that runs the reply check shows its pill at once)
    voiceHeard : boolean;      // The voice detector hears a voice right now (it lights the STT Delay pill's microphone)
}): ReactElement {
    const [open, setOpen] = useState(false);

    // With a reply check, the Reply Check pill shows from the start (so it never pushes the pills after it along)
    const checkShown = features.some((feature: string) => REPLY_CHECK_FEATURES.includes(feature)) || (timings.check.last !== null);

    // A reply's number: latest, then typical. The round trip: recent average, then the session's
    const latest  = (name: ReplyNumberName): PillValues => ({main: timings[name].last, second: timings[name].typical});
    const network : PillValues = {main: timings.network.recent, second: averageOf(timings.network)};

    return (
        <div className="flex flex-col gap-2!">
            {/* The numbers */}
            <div className="flex flex-wrap items-stretch gap-2!">
                <button
                    aria-expanded = {open}
                    className     = {`${TIMING_PILL_CLASS} ${TIMING_PILL_LOOKS.delay.colors} ${TIMING_BUTTON_CLASS} hover:border-chat-accent! focus-visible:outline-chat-accent`}
                    onClick       = {() => setOpen((wasOpen: boolean) => !wasOpen)}
                    title         = {`${TIMING_LABELS.delay.help} Click for the latest reply's breakdown.`}
                    type          = "button"
                >
                    <PillText expanded={open} name="delay" values={latest("delay")} />
                </button>
                <span className={`${TIMING_PILL_CLASS} ${TIMING_PILL_LOOKS.stt.colors} ${voiceHeard ? "border-emerald-400!" : ""}`} title={TIMING_LABELS.stt.help}>
                    <PillText icon={<VoiceLight heard={voiceHeard} />} name="stt" values={latest("stt")} />
                </span>
                <TimingPill name="llm"     values={latest("llm")} />
                {checkShown ? <TimingPill name="check" values={latest("check")} /> : null}
                <TimingPill name="tts"     values={latest("tts")} />
                <TimingPill name="network" values={network}       />
            </div>

            {/* The latest reply, stage by stage */}
            {open ? <ReplyBreakdown reply={timings.lastReply} /> : null}
        </div>
    );
}


// --------------------------------------------------------------------------------
// Reply Breakdown
// --------------------------------------------------------------------------------
// The latest reply's wait, stage by stage (a stage that hasn't come in yet shows "—")
function ReplyBreakdown({reply}: {reply: ReplyTimingFrame | null}): ReactElement {
    if (reply === null) return <div className="text-sm text-chat-subtext">No reply timed yet.</div>;

    // Usually the stages add up to the wait, but it can count from later than the first one
    const countsFrom = waitCountsFrom(reply);
    return (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-chat-panel/70 px-4! py-2! text-sm text-chat-subtext">
            <span className="font-semibold text-chat-text">Latest reply:</span>
            {replyStages(reply).map((stage: ReplyStage, index: number) => (
                <span key={stage.name} className="flex items-center gap-2!" title={STAGE_LABELS[stage.name].help}>
                    {(index > 0) ? <span aria-hidden="true">→</span> : null}
                    <span>
                        {STAGE_LABELS[stage.name].short} <span className="font-semibold text-chat-text">{formatMs(stage.ms)}</span>
                        {(stage.parts !== undefined) ? <span> ({stage.parts.join(", ")})</span> : null}
                    </span>
                </span>
            ))}
            <span aria-hidden="true">{(countsFrom === null) ? "=" : "·"}</span>
            <span>{TIMING_LABELS.delay.label} <span className="font-semibold text-chat-text">{formatMs(replyWaitMs(reply))}</span>{(countsFrom === null) ? "" : ` (${countsFrom})`}</span>
        </div>
    );
}
