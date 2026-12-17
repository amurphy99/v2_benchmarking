/* Schedule streamed backend TTS and report its playback boundaries.
--------------------------------------------------------------------------------
`@frontend/src/hooks/live-chat/useAudioPlayer`

Google TTS arrives as raw PCM chunks. The hook schedules those chunks on one Web
Audio timeline and reports when each persisted assistant message starts and finishes
playing, as it reaches the speakers (Bluetooth ones can be a few tenths of a second
behind the timeline). Cancelling a response invalidates all callbacks from the
previous timeline.

As each chunk is scheduled, the hook also measures its loudness in the vowel
band (300-1000 Hz, where an open mouth's sound is) in 10 ms frames, stamped
with the time each frame will play. `readSpeechLoudness()` reads that record
around the moment the speakers are playing (output latency included), so the
chat page can move the avatar's mouth in step with the sound and look a little
ahead. It only reads audio that is already scheduled, so it works the same
whether a reply arrives all at once or a sentence at a time.
`readSpeechRemaining()` says how long until the reply's final chunk (the one
marked `last`) finishes playing, once that chunk is scheduled.

For backend plans timed to a reply (`backend/chat_app/websocket/consumers/HARNESS_PROTOCOL.md` §4),
`readReplyTimeline()` gives each recent reply's moments in page time (its first
audio heard, each numbered sentence's, and its end; see `replyMoments`), and
`holdNextReply()` delays the next reply's first audio, so a step that asked for
more lead than the buffer gives gets it. The hold stays 0, and changes nothing,
unless a plan asks.

A reply's audio can stop before its end in two ways. The backend can pause a
reply that is playing (`pauseAudio`) and go on with it later (`resumeAudio`):
the timeline stands still, so the audio queued on it needs no rescheduling, and
`systemSpeaking` is off meanwhile. Or buffered audio is dropped (`cancelAudio`,
`stopPlayer`): each reply cut off that way is reported with how much of its
audio reached the speakers (`onCutOff`), so the backend can work out the words
the user heard, and any of its chunks still arriving are ignored. A reply whose
audio arrives while there is no timeline (the chat is paused or ending) is
reported the same way, as unheard.

NOTE: During earlier testing, the first chunk occasionally seemed to be skipped. The
      exact cause has not been confirmed, so the buffering behavior remains explicit.

*/
import { useRef, useCallback, useEffect, useState } from "react";

// From this project
import        useLatencyLogger                                                       from "@/hooks/useLatencyLogger";
import      { pcmToAudioBuffer                                                     } from "@/utils/functions/audioHelpers";
import type { ReplyRecord, ScheduledReply                                          } from "./replyMoments";
import      { cutOffReplies, heardTime, noteReplyChunk, replyMoments, replyPlaying } from "./replyMoments";

// Loudness record for the avatar's mouth: the length of one frame
export const TTS_LOUDNESS_FRAME_SEC = 0.01;

// ...the band it measures (two cascaded band-pass stages), and how long played frames are kept
const TTS_VOWEL_BAND_LOW_HZ  = 300;
const TTS_VOWEL_BAND_HIGH_HZ = 1_000;
const TTS_LOUDNESS_KEEP_SEC  = 2;

// Gap between two chunks' scheduled times that still counts as back to back (the band-pass filter carries over)
const TTS_CONTIGUOUS_SEC = 0.001;


// ================================================================================
// Playback Types
// ================================================================================
type PlaybackState = "started" | "finished";

interface AudioChunkPayload {
    b64            : string;   // Base64-encoded raw PCM bytes
    responseId?    : number;   // Persisted assistant ChatMessage ID
    sampleRate?    : number;   // PCM samples per second
    channels?      : number;   // Interleaved PCM channel count
    bitsPerSample? : number;   // PCM sample bit depth
    sequence?      : number;   // Zero-based chunk position in the response
    last?          : boolean;  // Whether this is the response's final chunk
    sentence?      : number;   // 1-based sentence of the response (`HARNESS_PROTOCOL.md` §10; for plan steps timed to a sentence)
}

interface AudioPlayerOptions {
    sampleRate?      : number;  // Fallback rate for payloads without format metadata
    numChannels?     : number;  // Fallback channel count
    bitsPerSample?   : number;  // Fallback sample bit depth
    bufferAhead?     : number;  // Seconds scheduled ahead of the browser playhead
    onPlaybackState? : (responseId: number, state: PlaybackState) => void;
    onCutOff?        : (responseId: number, heardMs: number, pausedMs: number) => void;  // A reply's audio was dropped partway: how much of it was heard, and how long it had been paused
}

// One reply whose end hasn't been reported yet
interface ResponsePlayback {
    started    : boolean;        // Whether the start event was already reported
    startTimer : number | null;  // Timer aligned to when the first chunk is heard
}

// One scheduled chunk's vowel-band loudness, one value per frame
interface LoudnessSegment {
    startSec : number;         // Context time the chunk starts playing
    endSec   : number;         // ...and stops
    frames   : Float32Array;   // RMS of each frame (the last one may be shorter)
}

// One browser audio timeline and the loudness of everything scheduled on it
interface PlayerTimeline {
    ctx         : AudioContext;        // Web Audio timeline the chunks are scheduled on
    loudness    : LoudnessSegment[];   // Scheduled chunks' loudness, in play order
    filter      : Float64Array;        // Band-pass memory at the end of the newest chunk (x1, x2, y1, y2 per stage)
    finalEndSec : number | null;       // When the current reply's final chunk stops playing (null until that chunk is scheduled)
}

// What the hook gives its caller
interface AudioPlayerControls {
    startPlayer         : () => void;                                              // Open a timeline (needs a user gesture first)
    sendAudio           : (payload: AudioChunkPayload) => Promise<void>;           // Decode and schedule one TTS chunk
    stopPlayer          : () => void;                                              // Drop buffered audio and close the timeline
    cancelAudio         : () => void;                                              // Drop buffered audio and open a fresh timeline
    pauseAudio          : (responseId: number) => void;                            // Pause that reply where it is, if it is playing
    resumeAudio         : () => void;                                              // Go on with a paused reply from where it stopped
    systemSpeaking      : boolean;                                                 // Scheduled speech has not finished playing
    readSpeechLoudness  : (fromSec: number, frameCount: number) => Float32Array;   // Vowel-band loudness heard from `fromSec` from now, per frame
    readSpeechRemaining : () => number | null;                                     // Seconds until the reply's final audio is heard (negative after; null while unknown)
    readReplyTimeline   : () => readonly ScheduledReply[];                         // The latest replies' moments, oldest first
    readAudioLeadMs     : () => number;                                            // How far ahead of being heard a reply's first audio is scheduled
    holdNextReply       : (ms: number) => void;                                    // Delay the next reply's first audio this long (0 for none)
}


// ================================================================================
// Audio Player Hook
// ================================================================================
export function useAudioPlayer({
    sampleRate      = 24_000,
    numChannels     = 1,
    bitsPerSample   = 16,
    bufferAhead     = 0.2,
    onPlaybackState = () => {},
    onCutOff        = () => {},
}: AudioPlayerOptions): AudioPlayerControls {
    /*
    Schedule each PCM chunk on a shared Web Audio timeline and expose controls for
    starting, stopping, and cancelling assistant speech.
    */
    const [systemSpeaking, setSystemSpeaking] = useState(false);

    // Audio scheduling state (the timeline is null until `startPlayer` and after `stopPlayer`)
    const playerRef       = useRef<PlayerTimeline | null>(null);
    const scheduleTimeRef = useRef<number>(0);
    const firstAudio      = useRef<boolean>(false);

    // Per-response reporting and cancellation state
    const playbackGenerationRef = useRef<number>(0);
    const responsePlaybackRef   = useRef<Map<number, ResponsePlayback>>(new Map());
    const playbackHandlerRef    = useRef(onPlaybackState);
    const cutOffHandlerRef      = useRef(onCutOff);

    // The paused reply and when its pause began (null while none is), and the replies already cut off
    const pausedRef  = useRef<{responseId: number; sinceMs: number} | null>(null);
    const droppedRef = useRef<Set<number>>(new Set());

    // Recent replies' moments, and the next reply's hold (both for plan steps timed to a reply)
    const repliesRef   = useRef<ReplyRecord[]>([]);
    const replyHoldRef = useRef<number>(0);

    const { ttsStart, ttsEnd } = useLatencyLogger();

    // Keep scheduled callbacks pointed at the latest parent handlers
    useEffect(() => {
        playbackHandlerRef.current = onPlaybackState;
        cutOffHandlerRef.current   = onCutOff;
    }, [onPlaybackState, onCutOff]);

    // Create the browser audio timeline once playback is allowed to begin
    const startPlayer = useCallback(() => {
        if (!playerRef.current) {
            const ctx               = new AudioContext({ sampleRate });
            playerRef.current       = {ctx, loudness: [], filter: new Float64Array(8), finalEndSec: null};
            scheduleTimeRef.current = ctx.currentTime + bufferAhead;
        }
    }, [sampleRate, bufferAhead]);

    // Report that a reply finished, once (with its start first, if that was never reported)
    const reportFinished = useCallback((responseId: number): void => {
        const playback = responsePlaybackRef.current.get(responseId);
        if (playback === undefined) return;
        responsePlaybackRef.current.delete(responseId);

        if (playback.startTimer !== null) window.clearTimeout(playback.startTimer);
        if (!playback.started) playbackHandlerRef.current(responseId, "started");
        playbackHandlerRef.current(responseId, "finished");
    }, []);

    // Schedule a start report for when the first response chunk reaches the speakers
    const schedulePlaybackStart = useCallback((responseId: number, startTime: number, generation: number) => {
        let playback = responsePlaybackRef.current.get(responseId);
        if (!playback) {
            playback = {
                started    : false,
                startTimer : null,
            };
            responsePlaybackRef.current.set(responseId, playback);
        }
        if ((playback.started) || (playback.startTimer !== null)) return;

        const player = playerRef.current;
        if (!player) return;

        const delayMs = Math.max(0, (startTime - heardTime(player.ctx)) * 1_000);

        // Ignore this timer if cancellation has replaced its playback generation
        playback.startTimer = window.setTimeout(() => {
            if (generation !== playbackGenerationRef.current) return;

            // Replies play in turn, so the ones before this have finished (their own reports can be late)
            for (const earlier of responsePlaybackRef.current.keys()) {
                if (earlier === responseId) break;
                reportFinished(earlier);
            }

            playback.started    = true;
            playback.startTimer = null;
            playbackHandlerRef.current(responseId, "started");
        }, delayMs);
    }, [reportFinished]);

    // Decode and schedule one raw backend TTS chunk
    const sendAudio = useCallback(async (payload: AudioChunkPayload) => {
        const player  = playerRef.current;
        const replyId = (typeof payload.responseId === "number") ? payload.responseId : null;

        // A reply already cut off stays cut off (the backend may still be sending the rest of it)
        if ((replyId !== null) && droppedRef.current.has(replyId)) return;

        // With no timeline (the chat is paused or ending) the reply is dropped unheard, reported like any cut-off
        if (!player) {
            if (replyId !== null) { droppedRef.current.add(replyId); cutOffHandlerRef.current(replyId, 0, 0); }
            return;
        }
        const ctx = player.ctx;

        const raw = Uint8Array.from(atob(payload.b64), (character) => character.charCodeAt(0));

        try {
            // Decode using payload metadata, with hook settings retained for older servers
            const audioBuffer = pcmToAudioBuffer(
                raw.buffer,
                payload.sampleRate    ?? sampleRate,
                payload.channels      ?? numChannels,
                payload.bitsPerSample ?? bitsPerSample,
                ctx,
            );

            // Schedule this chunk directly after everything already buffered
            // (a new reply's first chunk waits out any hold a plan asked for)
            const newReply   = (replyId !== null) && !repliesRef.current.some((reply: ReplyRecord) => reply.responseId === replyId);
            const holdSec    = newReply ? (replyHoldRef.current / 1_000) : 0;
            const startTime  = Math.max(scheduleTimeRef.current, ctx.currentTime + bufferAhead + holdSec);
            const source     = ctx.createBufferSource();
            const generation = playbackGenerationRef.current;
            source.buffer    = audioBuffer;
            source.connect(ctx.destination);

            // Mark the overall TTS player active on the first scheduled chunk
            // (after a held reply's hold, so speaking still starts `bufferAhead` before the voice)
            if (!firstAudio.current) {
                firstAudio.current = true;
                const markSpeaking = (): void => {
                    if (generation !== playbackGenerationRef.current) return;
                    ttsStart();
                    setSystemSpeaking(true);
                };
                if (holdSec > 0) window.setTimeout(markSpeaking, holdSec * 1_000);
                else             markSpeaking();
            }
            if (typeof payload.responseId === "number") {
                schedulePlaybackStart(payload.responseId, startTime, generation);
            }

            source.start(startTime);
            scheduleTimeRef.current = startTime + audioBuffer.duration;

            // Record the chunk's loudness for the avatar's mouth (the filter's memory carries over from a back-to-back chunk)
            const newest = player.loudness[player.loudness.length - 1];
            if ((newest === undefined) || (Math.abs(newest.endSec - startTime) > TTS_CONTIGUOUS_SEC)) player.filter.fill(0);
            player.loudness.push({startSec: startTime, endSec: startTime + audioBuffer.duration, frames: vowelBandLoudness(audioBuffer.getChannelData(0), audioBuffer.sampleRate, player.filter)});
            while (player.loudness[0].endSec < ctx.currentTime - TTS_LOUDNESS_KEEP_SEC) player.loudness.shift();

            // Note when the reply's final chunk ends (a chunk after that end starts a new reply, whose end isn't known yet)
            if      (payload.last)                                                       player.finalEndSec = startTime + audioBuffer.duration;
            else if ((player.finalEndSec !== null) && (startTime >= player.finalEndSec)) player.finalEndSec = null;

            // ...and the reply's moments in page time, for reply-timed plan steps
            if (replyId !== null) noteReplyChunk(repliesRef.current, replyId, payload.sentence, payload.last === true, startTime, startTime + audioBuffer.duration, ctx);

            // Report completion and clear speaking state after scheduled audio ends
            // (the reply's end is reported once it is heard; one cut off before then is reported as that)
            source.onended = () => {
                if (generation !== playbackGenerationRef.current) return;

                if (payload.last && (replyId !== null)) {
                    const lagMs = (ctx.currentTime - heardTime(ctx)) * 1_000;
                    window.setTimeout(() => { if (generation === playbackGenerationRef.current) reportFinished(replyId); }, lagMs);
                }

                if (scheduleTimeRef.current <= ctx.currentTime + 0.01) {
                    setSystemSpeaking(false);
                    firstAudio.current = false;
                    ttsEnd();
                }
            };

        } catch (error) {
            console.error("Could not decode audio data: ", error);
        }
    }, [sampleRate, numChannels, bitsPerSample, bufferAhead, reportFinished, schedulePlaybackStart, ttsStart, ttsEnd]);

    // Cancel buffered audio and invalidate callbacks from its playback generation
    const stopPlayer = useCallback(() => {
        playbackGenerationRef.current += 1;

        // Report each reply cut off: how much of its audio was heard, and how long it had been paused
        const nowMs  = performance.now();
        const paused = pausedRef.current;
        for (const {responseId, heardMs} of cutOffReplies(repliesRef, nowMs)) {
            droppedRef.current.add(responseId);
            cutOffHandlerRef.current(responseId, heardMs, ((paused !== null) && (paused.responseId === responseId)) ? Math.round(nowMs - paused.sinceMs) : 0);
        }
        pausedRef.current = null;

        responsePlaybackRef.current.forEach((playback) => {
            if (playback.startTimer !== null) window.clearTimeout(playback.startTimer);
        });
        responsePlaybackRef.current.clear();

        if (playerRef.current) {
            playerRef.current.ctx.close();
            playerRef.current = null;
        }

        scheduleTimeRef.current = 0;
        firstAudio.current      = false;
        setSystemSpeaking(false);
    }, []);

    // Replace cancelled playback with a fresh timeline for later TTS responses
    const cancelAudio = useCallback(() => {
        stopPlayer();
        startPlayer();
    }, [stopPlayer, startPlayer]);

    // Pause a reply that is playing: its timeline stops where it is, and the audio queued on it waits
    // (one that isn't playing is left alone: it finished or was cut off before the pause arrived)
    const pauseAudio = useCallback((responseId: number): void => {
        const player = playerRef.current;
        const reply  = repliesRef.current.find((known: ReplyRecord) => known.responseId === responseId);
        if ((player === null) || (pausedRef.current !== null) || (reply === undefined) || !replyPlaying(reply)) return;

        pausedRef.current = {responseId, sinceMs: performance.now()};
        setSystemSpeaking(false);
        player.ctx.suspend().catch((error: unknown) => console.error("Could not pause the reply's audio:", error));
    }, []);

    // Go on with a paused reply from where it stopped
    const resumeAudio = useCallback((): void => {
        const player = playerRef.current;
        if ((player === null) || (pausedRef.current === null)) return;

        pausedRef.current = null;
        if (scheduleTimeRef.current > player.ctx.currentTime) setSystemSpeaking(true);
        player.ctx.resume().catch((error: unknown) => console.error("Could not go on with the reply's audio:", error));
    }, []);

    // Vowel-band loudness of the speech heard `fromSec` from now and in each following frame (0 where nothing is scheduled)
    const readSpeechLoudness = useCallback((fromSec: number, frameCount: number): Float32Array => {
        const levels = new Float32Array(frameCount);
        const player = playerRef.current;
        if (!player) return levels;

        // Walk forward from the moment reaching the speakers right now
        const heardSec = heardTime(player.ctx);

        // Walk the segments in play order alongside the frames
        let index = 0;
        for (let i = 0; i < frameCount; i++) {
            const atSec = heardSec + fromSec + (i * TTS_LOUDNESS_FRAME_SEC);
            while ((index < player.loudness.length) && (player.loudness[index].endSec <= atSec)) index += 1;

            // Nothing scheduled at this moment is silence
            const segment = player.loudness[index];
            if ((segment === undefined) || (atSec < segment.startSec)) continue;
            levels[i] = segment.frames[Math.min(segment.frames.length - 1, Math.floor((atSec - segment.startSec) / TTS_LOUDNESS_FRAME_SEC))];
        }
        return levels;
    }, []);

    // Seconds until the current reply's final audio is heard (negative once it has been; null while that end isn't known)
    const readSpeechRemaining = useCallback((): number | null => {
        const player = playerRef.current;
        if ((player === null) || (player.finalEndSec === null)) return null;
        return player.finalEndSec - heardTime(player.ctx);
    }, []);

    // The latest replies' moments in page time, oldest first
    const readReplyTimeline = useCallback((): readonly ScheduledReply[] => repliesRef.current.map(replyMoments), []);

    // How far ahead of being heard a reply's first audio is scheduled
    // (the buffer, plus the speakers' latency once there is a timeline)
    const readAudioLeadMs = useCallback((): number => {
        const player = playerRef.current;
        return 1_000 * (bufferAhead + ((player === null) ? 0 : (player.ctx.currentTime - heardTime(player.ctx))));
    }, [bufferAhead]);

    // How long the next reply's first audio waits
    const holdNextReply = useCallback((ms: number): void => { replyHoldRef.current = ms; }, []);

    return { startPlayer, sendAudio, stopPlayer, cancelAudio, pauseAudio, resumeAudio, systemSpeaking, readSpeechLoudness, readSpeechRemaining, readReplyTimeline, readAudioLeadMs, holdNextReply };
}


// --------------------------------------------------------------------------------
// Vowel-Band Loudness
// --------------------------------------------------------------------------------
// Band-pass one chunk to the vowel band and return each frame's RMS (`state` carries the filter memory to the next chunk)
function vowelBandLoudness(samples: Float32Array, rate: number, state: Float64Array): Float32Array {
    // 1) Band-pass coefficients (RBJ cookbook, 0 dB at the band's center; b1 is 0 and b2 is -b0)
    const w0    = (2 * Math.PI * Math.sqrt(TTS_VOWEL_BAND_LOW_HZ * TTS_VOWEL_BAND_HIGH_HZ)) / rate;
    const width = Math.log2(TTS_VOWEL_BAND_HIGH_HZ / TTS_VOWEL_BAND_LOW_HZ);
    const alpha = Math.sin(w0) * Math.sinh(((Math.LN2 / 2) * width * w0) / Math.sin(w0));
    const b0    = alpha / (1 + alpha);
    const a1    = (-2 * Math.cos(w0)) / (1 + alpha);
    const a2    = (1 - alpha) / (1 + alpha);

    // 2) Filter each sample through both stages, summing squares per frame
    const frameLength = Math.round(TTS_LOUDNESS_FRAME_SEC * rate);
    const frames      = new Float32Array(Math.ceil(samples.length / frameLength));
    let sumOfSquares  = 0;
    for (let i = 0; i < samples.length; i++) {
        let x = samples[i];
        for (let s = 0; s < state.length; s += 4) {
            const y = (b0 * x) - (b0 * state[s + 1]) - (a1 * state[s + 2]) - (a2 * state[s + 3]);
            state[s + 1] = state[s];     state[s]     = x;
            state[s + 3] = state[s + 2]; state[s + 2] = y;
            x = y;
        }
        sumOfSquares += x * x;

        // 3) Close each frame (and the chunk's shorter last one)
        if ((((i + 1) % frameLength) === 0) || (i === samples.length - 1)) {
            frames[Math.floor(i / frameLength)] = Math.sqrt(sumOfSquares / ((i % frameLength) + 1));
            sumOfSquares = 0;
        }
    }
    return frames;
}
