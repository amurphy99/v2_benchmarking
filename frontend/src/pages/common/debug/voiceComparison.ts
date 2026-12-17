/* What the avatar's cues would do if they followed the voice detector.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/debug/voiceComparison`

The backend's voice detector only watches, and each reply saves what it heard of
the turn the reply answers (`ReplyTiming.voice`;
`backend/chat_app/websocket/services/speech/voice_activity.py`). This works out,
over a chat's replies, each number of the comparison (`VoiceComparison`):

* the listening light: how soon after they start each one heard them;
* the thinking light: how soon after they stop Google's final came (with the
  detector it would be the pause picked to end a turn, so there is nothing to
  measure);
* replies started too early, if a pause of each length ended the turn, against
  the replies dropped now because they went on;
* signs of listening at pauses of each length, and how many would come just as
  they went on talking, against the signs given at pauses now;
* voices with no words, and words with no voice.

A pause gets a sign by the rules the avatar uses now: enough words before it,
and enough time since its last sign in that turn.

*/
// From this project
import type { ReplyTiming, VoiceTiming } from "@/api";
import      { timingStat               } from "./useChatTimings";

// The pause lengths tried for ending a turn, and for a sign of listening (ms)
export const VOICE_TURN_PAUSES_MS = [400, 600, 800, 1_000, 1_200];
export const VOICE_SIGN_PAUSES_MS = [500, 700, 1_000];

// A sign this soon before their voice went on came just as they went on talking (about an "mm-hm"'s length)
const VOICE_SIGN_CLASH_MS = 500;

// The rules for a sign at a pause (copied from `BACKCHANNEL_MIN_WORDS` and `BACKCHANNEL_MIN_GAP_SEC`
// in the backend's `websocket/harnesses/features/backchannels/config.py`)
const BACKCHANNEL_MIN_WORDS  = 6;
const BACKCHANNEL_MIN_GAP_MS = 4_000;

// Signs of listening: how many were (or would be) given, and how many of them just as they went on talking
export type VoiceSignCount = {given: number; clashed: number};

// Everything the comparison shows, over a chat's replies (typical values are medians)
export type VoiceComparison = {
    replies         : number;                                              // Replies the detector heard the turn of
    listening       : {google: number | null; detector: number | null};    // Typical time after they start that each heard them
    thinking        : number | null;                                       // Typical time after they stop that Google's final came
    early           : {pauseMs: number; replies: number}[];                // Replies started too early, if a pause this long ended a turn
    earlyNow        : number;                                              // Replies dropped now because they went on
    signs           : (VoiceSignCount & {pauseMs: number})[];              // Signs at pauses at least this long
    signsNow        : VoiceSignCount;                                      // Signs given at pauses now
    noise           : number;                                              // Voices with no words, while the avatar was quiet
    noiseOverAvatar : number;                                              // ...and over its voice
    noVoice         : number;                                              // Words with no voice under them
};


// ================================================================================
// Voice Comparison
// ================================================================================
// The comparison over a chat's replies (null when the detector heard none of them: it was off, or older replies)
export function voiceComparison(replies: ReplyTiming[]): VoiceComparison | null {
    // Each reply the detector heard the turn of, with the replies to it dropped before it
    const heard = replies.flatMap((reply: ReplyTiming): {voice: VoiceTiming; dropped: number}[] => {
        const voice = reply.voice ?? null;
        return (voice === null) ? [] : [{voice, dropped: reply.dropped ?? 0}];
    });
    if (heard.length === 0) return null;

    const voices = heard.map((reply: {voice: VoiceTiming}) => reply.voice);
    const pauses = voices.flatMap((voice: VoiceTiming) => voice.pauses);
    const now    = voices.flatMap((voice: VoiceTiming) => voice.signs).filter((sign: VoiceTiming["signs"][number]) => sign.kind === "pause");
    return {
        replies         : heard.length,
        listening       : {google: timingStat(voices.map((voice: VoiceTiming) => voice.words_ms)).typical, detector: timingStat(voices.map((voice: VoiceTiming) => voice.heard_ms)).typical},
        thinking        : timingStat(voices.map((voice: VoiceTiming) => voice.final_ms)).typical,
        early           : VOICE_TURN_PAUSES_MS.map((pauseMs: number) => ({pauseMs, replies: pauses.filter((pause: VoiceTiming["pauses"][number]) => pause.ms >= pauseMs).length})),
        earlyNow        : sum(heard.map((reply: {dropped: number}) => reply.dropped)),
        signs           : VOICE_SIGN_PAUSES_MS.map((pauseMs: number) => ({pauseMs, ...signsAt(voices, pauseMs)})),
        signsNow        : {given: now.length, clashed: now.filter((sign: VoiceTiming["signs"][number]) => (sign.talk_ms !== null) && (sign.talk_ms < VOICE_SIGN_CLASH_MS)).length},
        noise           : sum(voices.map((voice: VoiceTiming) => voice.noise)),
        noiseOverAvatar : sum(voices.map((voice: VoiceTiming) => voice.noise_over_avatar)),
        noVoice         : sum(voices.map((voice: VoiceTiming) => voice.no_voice)),
    };
}


// --------------------------------------------------------------------------------
// Signs and Sums
// --------------------------------------------------------------------------------
// The signs pauses of at least `pauseMs` would get, turn by turn, and those given just as they went on
function signsAt(voices: VoiceTiming[], pauseMs: number): VoiceSignCount {
    let given = 0, clashed = 0;
    for (const voice of voices) {
        // A sign goes out `pauseMs` into the pause, and the next one waits out the gap
        let lastSignMs = -Infinity;
        for (const pause of voice.pauses) {
            const signMs = pause.at_ms + pauseMs;
            if ((pause.ms < pauseMs) || (pause.words < BACKCHANNEL_MIN_WORDS) || ((signMs - lastSignMs) < BACKCHANNEL_MIN_GAP_MS)) continue;
            lastSignMs = signMs;
            given     += 1;
            if ((pause.ms - pauseMs) < VOICE_SIGN_CLASH_MS) clashed += 1;
        }
    }
    return {given, clashed};
}

// Numbers added up
function sum(values: number[]): number {
    return values.reduce((total: number, value: number) => total + value, 0);
}
