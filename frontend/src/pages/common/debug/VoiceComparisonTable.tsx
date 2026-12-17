/* The voice detector beside Google, drawn as three small tables.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/debug/VoiceComparisonTable`

Draws a chat's `VoiceComparison` (`voiceComparison.ts`): the two lights, then
ending a turn after a pause of each length, then a sign of listening at pauses
of each length, each beside what the avatar does now (Google). A pause length
that would have started no more replies too early than now is marked: it is the
first thing to look for before the detector may end a turn. Under the tables,
voices with no words and words with no voice. Hovering a row's name says what it
counts. The chat's history page shows it (`VoiceComparisonCard`).

*/
import type { ReactElement, ReactNode } from "react";

// From this project
import type { VoiceRowName    } from "./debugLabels";
import      { VOICE_LABELS    } from "./debugLabels";
import      { formatMs        } from "./useChatTimings";
import type { VoiceComparison } from "./voiceComparison";

// The tables' colors: their text, the quieter text, their lines, and the "Now" column's tint
const VOICE_COLORS = {text: "text-admin-text", subtext: "text-admin-subtext", line: "border-admin-border", now: "bg-slate-100/70"};

// A pause length that would have started no more replies too early than now
const VOICE_AS_GOOD_CLASS = "rounded-md bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800";


// ================================================================================
// Voice Comparison Table
// ================================================================================
// The lights, ending a turn, and signs of listening, each with the detector beside what happens now
export function VoiceComparisonTable({comparison}: {comparison: VoiceComparison}): ReactElement {
    // A number, the "Now" column's, and a column's heading (`!`: Bootstrap's `th` alignment wins otherwise)
    const cell = "w-20 px-2 py-1 text-right tabular-nums whitespace-nowrap";
    const now  = `${cell} border-l ${VOICE_COLORS.line} ${VOICE_COLORS.now} font-semibold ${VOICE_COLORS.text}`;
    const head = `w-20 px-2 pb-1 text-right! text-xs font-semibold ${VOICE_COLORS.subtext} whitespace-nowrap`;

    // One row's name, which says what it counts when hovered
    const rowName = (name: VoiceRowName, indent: boolean = false): ReactNode => (
        <th className={`w-[17rem] py-1 pr-3 text-left! font-normal ${VOICE_COLORS.text} ${indent ? "pl-3" : ""}`} scope="row" title={VOICE_LABELS[name].help}>{VOICE_LABELS[name].label}</th>
    );

    return (
        <div className={`flex flex-col items-start gap-4 text-sm ${VOICE_COLORS.text}`}>
            {/* The two lights */}
            <table className="w-auto">
                <thead>
                    <tr>
                        <th className="w-[17rem]" />
                        <th className={`${head} w-28`}>Now (Google)</th>
                        <th className={`${head} w-44`}>With the detector</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        {rowName("listening")}
                        <td className={cell}>{formatMs(comparison.listening.google)}</td>
                        <td className={`${cell} font-semibold text-emerald-700`}>{formatMs(comparison.listening.detector)}</td>
                    </tr>
                    <tr>
                        {rowName("thinking")}
                        <td className={cell}>{formatMs(comparison.thinking)}</td>
                        <td className={`${cell} ${VOICE_COLORS.subtext}`}>the pause picked below</td>
                    </tr>
                </tbody>
            </table>

            {/* Ending a turn after a pause of each length */}
            <table className="w-auto">
                <thead>
                    <tr>
                        <th className={`w-[17rem] pb-1 pr-3 text-left! text-xs font-semibold ${VOICE_COLORS.subtext}`}>If a pause this long ended their turn</th>
                        {comparison.early.map(({pauseMs}: {pauseMs: number}) => <th key={pauseMs} className={head}>{seconds(pauseMs)}</th>)}
                        <th className={`${head} border-l ${VOICE_COLORS.line}`}>Now</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        {rowName("early", true)}
                        {comparison.early.map(({pauseMs, replies}: {pauseMs: number; replies: number}) => (
                            <td key={pauseMs} className={cell}><span className={(replies <= comparison.earlyNow) ? VOICE_AS_GOOD_CLASS : ""}>{replies}</span></td>
                        ))}
                        <td className={now}>{comparison.earlyNow}</td>
                    </tr>
                </tbody>
            </table>

            {/* A sign of listening at pauses of each length */}
            <table className="w-auto">
                <thead>
                    <tr>
                        <th className={`w-[17rem] pb-1 pr-3 text-left! text-xs font-semibold ${VOICE_COLORS.subtext}`}>If a pause this long got an "mm-hm"</th>
                        {comparison.signs.map(({pauseMs}: {pauseMs: number}) => <th key={pauseMs} className={head}>{seconds(pauseMs)}</th>)}
                        <th className={`${head} border-l ${VOICE_COLORS.line}`}>Now</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        {rowName("given", true)}
                        {comparison.signs.map(({pauseMs, given}: {pauseMs: number; given: number}) => <td key={pauseMs} className={cell}>{given}</td>)}
                        <td className={now}>{comparison.signsNow.given}</td>
                    </tr>
                    <tr>
                        {rowName("clashed", true)}
                        {comparison.signs.map(({pauseMs, clashed}: {pauseMs: number; clashed: number}) => <td key={pauseMs} className={cell}>{clashed}</td>)}
                        <td className={now}>{comparison.signsNow.clashed}</td>
                    </tr>
                </tbody>
            </table>

            {/* Sounds and words the two disagreed on */}
            <div className={`flex flex-wrap gap-x-6 gap-y-1 self-stretch border-t ${VOICE_COLORS.line} pt-2 ${VOICE_COLORS.subtext}`}>
                <span title={VOICE_LABELS.noise.help}>{VOICE_LABELS.noise.label}: <span className={`font-semibold ${VOICE_COLORS.text}`}>{comparison.noise + comparison.noiseOverAvatar}</span> ({comparison.noiseOverAvatar} over the avatar)</span>
                <span title={VOICE_LABELS.noVoice.help}>{VOICE_LABELS.noVoice.label}: <span className={`font-semibold ${VOICE_COLORS.text}`}>{comparison.noVoice}</span></span>
                <span>From {comparison.replies} {(comparison.replies === 1) ? "reply" : "replies"}</span>
            </div>
        </div>
    );
}


// A pause length in seconds, to one decimal ("0.4 s")
function seconds(ms: number): string {
    return `${(ms / 1_000).toFixed(1)} s`;
}
