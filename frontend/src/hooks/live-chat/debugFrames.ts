/* The command acks and debug-mode frames the chat page reads, checked on arrival.
--------------------------------------------------------------------------------
`@frontend/src/hooks/live-chat/debugFrames`

Every command the page sends gets a `command_ack` carrying the complete control
state. In debug mode the backend also sends each reply's timing (`reply_timing`),
any control state an admin's command changed (`control_state`), and each voice
the voice detector hears start and stop (`voice_activity`), and the page's pings
get a `pong`. The shapes are in
`backend/chat_app/websocket/consumers/CLIENT_PROTOCOL.md` (§2.7, §3.6, §3.9).
Each is checked here, where it arrives: one that doesn't match comes back as
null, for the socket to drop with a warning.

*/
// From this project
import type { PropSetting, ReplyTiming, ReplyTrigger, ReplyWait, VoiceSignKind, VoiceTiming } from "@/api";
import      { PROP_LEVELS, REPLY_TRIGGERS, REPLY_WAITS, VOICE_SIGN_KINDS                    } from "@/api";
import type { CommandAck, ControlState                                                      } from "@/hooks/chat-listener/chat-controls/types";

// One reply's timing as its frame carries it: the record, and the reply it belongs to
export type ReplyTimingFrame = ReplyTiming & {response_id: number};


// --------------------------------------------------------------------------------
// Field Checks
// --------------------------------------------------------------------------------
// A plain object
function isRecord(value: unknown): value is Record<string, unknown> {
    return (typeof value === "object") && (value !== null) && !Array.isArray(value);
}

// A finite number, or (where a field allows it) null
function isNumber(value: unknown): value is number {
    return (typeof value === "number") && Number.isFinite(value);
}
function isNumberOrNull(value: unknown): value is number | null {
    return (value === null) || isNumber(value);
}

// An object whose every value is a boolean (the shared features, by name)
function isFlags(value: unknown): value is Record<string, boolean> {
    return isRecord(value) && Object.values(value).every((flag: unknown) => typeof flag === "boolean");
}

// A prop setting: one of the prop's levels, or "" for a chat type without the setting
function isPropSetting(value: unknown): value is PropSetting {
    return (value === "") || PROP_LEVELS.some((level: string) => level === value);
}

// What a reply waited for, and what asked for it
function isReplyWait(value: unknown): value is ReplyWait {
    return REPLY_WAITS.some((wait: string) => wait === value);
}
function isReplyTrigger(value: unknown): value is ReplyTrigger {
    return REPLY_TRIGGERS.some((trigger: string) => trigger === value);
}

// One model call in a reply's timing (null when it doesn't match)
function readCall(value: unknown): ReplyTiming["calls"][number] | null {
    if (!isRecord(value) || (typeof value.label !== "string") || !isNumber(value.at_ms) || !isNumber(value.ms)) return null;
    return {label: value.label, at_ms: value.at_ms, ms: value.ms};
}

// What the voice detector heard of a reply's turn: its times, each pause, and each sign of listening
function isVoiceTiming(value: unknown): value is VoiceTiming {
    if (!isRecord(value) || !Array.isArray(value.pauses) || !Array.isArray(value.signs)) return false;
    const {heard_ms, words_ms, final_ms, noise, noise_over_avatar, no_voice} = value;
    if (!isNumberOrNull(heard_ms) || !isNumberOrNull(words_ms) || !isNumberOrNull(final_ms)) return false;
    if (!isNumber(noise) || !isNumber(noise_over_avatar) || !isNumber(no_voice))             return false;
    return value.pauses.every(isVoicePause) && value.signs.every(isVoiceSign);
}
function isVoicePause(value: unknown): boolean {
    return isRecord(value) && isNumber(value.at_ms) && isNumber(value.ms) && isNumber(value.words);
}
function isVoiceSign(value: unknown): boolean {
    return isRecord(value) && VOICE_SIGN_KINDS.some((kind: VoiceSignKind) => kind === value.kind) && isNumber(value.at_ms) && isNumberOrNull(value.talk_ms);
}


// ================================================================================
// Frame Checks
// ================================================================================
// A `reply_timing` frame's data
export function parseReplyTiming(data: unknown): ReplyTimingFrame | null {
    if (!isRecord(data) || !Array.isArray(data.calls)) return null;

    // Which reply, what asked for it, what it waited for, and what it ran with
    const {response_id, version, wait_for, trigger, dropped, features, prop} = data;
    if ((typeof response_id !== "number") || !Number.isInteger(response_id) || !isFlags(features) || !isPropSetting(prop)) return null;
    if (!isNumber(version) || !isReplyWait(wait_for) || !isReplyTrigger(trigger) || !isNumber(dropped))                    return null;

    // Its stages, and what the voice detector heard (null while it is off)
    const {stt_ms, final_ms, wait_ms, generate_ms, hold_ms, save_ms, tts_ms, avatar_until_ms, delay_ms, voice} = data;
    if (!isNumberOrNull(stt_ms)  || !isNumberOrNull(final_ms) || !isNumberOrNull(wait_ms)         || !isNumber(generate_ms) || !isNumberOrNull(hold_ms)) return null;
    if (!isNumberOrNull(save_ms) || !isNumberOrNull(tts_ms)   || !isNumberOrNull(avatar_until_ms) || !isNumberOrNull(delay_ms))                          return null;
    if ((voice !== null) && !isVoiceTiming(voice))                                                                                                     return null;

    // Every model call, or none of the frame
    const calls: ReplyTiming["calls"] = [];
    for (const value of data.calls) {
        const call = readCall(value);
        if (call === null) return null;
        calls.push(call);
    }
    return {response_id, version, stt_ms, final_ms, wait_ms, wait_for, trigger, dropped, generate_ms, calls, hold_ms, save_ms, tts_ms, avatar_until_ms, delay_ms, voice, features, prop};
}

// The complete control state, from an ack or a `control_state` frame
export function parseControlState(data: unknown): ControlState | null {
    if (!isRecord(data)) return null;
    const {listening, response_mode, recording_enabled, features, prop} = data;
    if (((listening !== "active") && (listening !== "paused")) || ((response_mode !== "automatic") && (response_mode !== "manual"))) return null;
    if ((typeof recording_enabled !== "boolean") || !isFlags(features) || !isPropSetting(prop))                                  return null;
    return {listening, response_mode, recording_enabled, features, prop};
}

// A `command_ack` frame's data
export function parseCommandAck(data: unknown): CommandAck | null {
    if (!isRecord(data)) return null;
    const {id, name, ok, message} = data;
    const state = parseControlState(data.state);
    if ((typeof id !== "string") || ((name !== null) && (typeof name !== "string")) || (typeof ok !== "boolean")) return null;
    if (((message !== null) && (typeof message !== "string")) || (state === null))                               return null;
    return {id, name, ok, message, state};
}

// Whether the voice detector hears a voice now, from a `voice_activity` frame's data
export function parseVoiceActivity(data: unknown): boolean | null {
    return (isRecord(data) && (typeof data.voice === "boolean")) ? data.voice : null;
}

// The client timestamp a `pong` echoes (the whole frame: `client_ts` sits at its top level)
export function parsePong(frame: unknown): number | null {
    return (isRecord(frame) && isNumber(frame.client_ts)) ? frame.client_ts : null;
}
