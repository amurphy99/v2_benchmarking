/* What each switch and timing number is called, and one line on each.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/debug/debugLabels`

Shared by the chat page's debug mode (its panel, timing pills, and help modal)
and the admin live chat page (its feature switches and Timing tab), and the
protocol designer (its prop setting). A shared feature is keyed by its backend
name (the `set_feature` command's `feature`, as `ChatMode.features` and the
control state list it), and a prop level by the `set_prop` command's `level`.
Each switch also has an icon for its pill. A timing pill's name is short so all
six fit in one row. The stages are the parts of a reply's wait, in the order they
happen. The history page groups them in three, each in its own color: Google
recognizing their words (STT), writing the reply, and its speech (TTS: making it,
then getting it to the page and playing it). The voice detector's rows name what
its comparison with Google shows there (`voiceComparison.ts`).

*/
import type { IconType                                                                                                  } from "react-icons";
import      { BsBadgeCc, BsChatDots, BsEar, BsHourglassSplit, BsLightbulb, BsLightningCharge, BsPauseCircle, BsPostcard } from "react-icons/bs";

// From this project
import type { PropLevel, ReplyWait } from "@/api";

// One switch or number: its name on the page, and what it does or measures
export type DebugLabel = {label: string; help: string};

// One switch: its name and what it does, and the icon on its pill
export type SwitchLabel = DebugLabel & {icon: IconType};

// The timing numbers, by the field `useChatTimings` keeps each one in
export type TimingName = "network" | "delay" | "stt" | "llm" | "check" | "tts";

// The stages of a reply's wait (`replyStages`), and one's name (in full, and short for a line of them)
export type StageName  = "recognizing" | "waiting" | "writing" | "speech" | "starting";
export type StageLabel = DebugLabel & {short: string};

// The history page's groups of stages, and one's name and color (its headings' highlight, and its part of the bar)
export type StageGroupName  = "stt" | "writing" | "tts";
export type StageGroupLabel = StageLabel & {color: string};

// The rows of the voice detector's comparison with Google (`VoiceComparison`)
export type VoiceRowName = "listening" | "thinking" | "early" | "given" | "clashed" | "noise" | "noVoice";

// The chat page's own switches (both act in that browser only)
export const SUBTITLES_LABEL: SwitchLabel = {label: "Subtitles", icon: BsBadgeCc, help: "What the participant said and the avatar's reply, as text under the avatar."};
export const CUES_LABEL: SwitchLabel = {
    label : "Cues",
    icon  : BsLightningCharge,
    help  : "The avatar's gestures, glances, and expressions. Off hides them in this browser only, so the avatar looks as it does without cues while the backend keeps running them. What it does with its prop stays, since the prop has a setting of its own, and the nudge it speaks after a long silence in the planning task still plays.",
};

// The chat types' shared features, switched on the backend
export const FEATURE_LABELS: Record<string, SwitchLabel> = {
    backchannels : {label: "Backchannels",         icon: BsChatDots,       help: "A nod, a tilt of the head, or a short sound (\"mm-hm\") when the participant pauses partway through what they're saying. Hidden on a chat page whose cues are off."},
    turn_end     : {label: "Wait if unfinished",   icon: BsHourglassSplit, help: "A quick check runs beside each reply. If the participant seems to be mid-thought, the avatar gives a sign of listening and holds its reply a moment, and the reply goes out only if they stay quiet."},
    misheard     : {label: "Ask if misheard",      icon: BsEar,            help: "The same check looks for a word that was probably misheard and changes what the participant meant. Then the avatar asks about it instead of replying."},
    overlap      : {label: "Yield if talked over", icon: BsPauseCircle,    help: "What happens when the participant talks over the avatar's voice. Listening words (\"mm-hm\") change nothing, a second word pauses the avatar, and a fourth makes it stop and give up its turn. If they go quiet first, it goes on from where it stopped."},
    state_lights : {label: "State lights",         icon: BsLightbulb,      help: "The avatar's lights show the state it is in: one color while it listens, a slow pulse while it works out a reply, its own color while it speaks, and that color faded while nothing is happening. Only the Robot avatar has lights."},
};

// The avatar's prop, with three levels in place of a switch (set on the backend, like a feature)
export const PROP_LABEL: SwitchLabel = {
    label : "Prop",
    icon  : BsPostcard,
    help  : "The avatar's own map, card, or screens. None: no prop at all. Shown: it holds it or has it out, and never raises it, reads it, or looks at it. Used: it also raises it and reads it while it works out a reply, looks at it as it answers, and glances at what the participant names. A task whose avatar has no prop stays on None.",
};

// Each level of the prop: its name in a list, its short name on the debug pill, and what it means
export const PROP_LEVEL_LABELS: Record<PropLevel, DebugLabel & {short: string}> = {
    none  : {label: "None",            short: "None",  help: "No prop at all: just the avatar."},
    shown : {label: "Shown, not used", short: "Shown", help: "The avatar holds its prop or has it out, and never raises it, reads it, or looks at it."},
    used  : {label: "Used",            short: "Used",  help: "The avatar raises its prop and reads it while it works out a reply, looks at it as it answers, and glances at what the participant names."},
};

// What shows in place of a choice of levels, for a task whose avatar has no prop
export const PROP_NONE_NOTE = "This task has no prop";

// The shared features that run the reply check (its checks' names in `reply_gate/gate.py`)
export const REPLY_CHECK_FEATURES: readonly string[] = ["turn_end", "misheard"];

// The timing numbers, in the order the pills show them
export const TIMING_LABELS: Record<TimingName, DebugLabel> = {
    delay   : {label: "Total wait",    help: "The silence before the avatar spoke: from the end of the participant's last word. If they spoke over the avatar it counts from when the avatar stopped, and if the chat was paused, from when it resumed."},
    stt     : {label: "STT Delay",     help: "From the end of the participant's last word to Google's final text of what they said. The microphone lights up while the voice detector hears a voice (it only watches: nothing in the chat waits for it)."},
    llm     : {label: "Response",      help: "The language model writing the reply (the reply check isn't counted)."},
    check   : {label: "Reply Check",   help: "The reply check's own model call, which runs alongside the reply."},
    tts     : {label: "TTS Synth",     help: "Google making the speech for the reply's first sentence: from asking for it until all its audio has come back and gone out to the page. The rest is made while it plays."},
    network : {label: "Server ↔ Page", help: "Round trip: this page's ping to the server and back, every few seconds. The big number is a recent average, which leans on the newest pings; the small one is the whole session's average."},
};

// The stages of a reply's wait, in order
export const STAGE_LABELS: Record<StageName, StageLabel> = {
    recognizing : {short: "STT",              label: "STT Delay",         help: "From the end of the participant's last word to Google's final text of what they said."},
    waiting     : {short: "Wait",             label: "Wait?",             help: "The text was ready, but the reply couldn't start yet: the avatar was still talking, the chat was paused, replies were off until asked for, or a reply that was cut off was being recorded."},
    writing     : {short: "Writing",          label: "Writing the reply", help: "Everything it took to work the reply out: the model, the reply check beside it, and any time the reply was held back."},
    speech      : {short: "TTS Synth",        label: "TTS Synthesis",     help: TIMING_LABELS.tts.help},
    starting    : {short: "Network + buffer", label: "Network + buffer",  help: "Saving the reply, sending its audio to the page, and the short buffer the browser keeps before it plays."},
};

// The history page's groups of stages, in order, each in its own color
export const STAGE_GROUP_LABELS: Record<StageGroupName, StageGroupLabel> = {
    stt     : {short: "STT", label: "STT", color: "bg-sky-300",    help: STAGE_LABELS.recognizing.help},
    writing : {...STAGE_LABELS.writing,          color: "bg-violet-300"},
    tts     : {short: "TTS", label: "TTS", color: "bg-amber-300",  help: "The reply's first sentence becoming sound: Google synthesizing it, then the network and the browser's buffer until it plays."},
};

// The voice detector's comparison with Google, row by row
export const VOICE_LABELS: Record<VoiceRowName, DebugLabel> = {
    listening : {label: "Listening light, after they start", help: "How soon after the participant starts speaking the avatar can show it's listening. Now: when Google's first words come. With the detector: when it hears their voice."},
    thinking  : {label: "Thinking light, after they stop",   help: "How soon after the participant stops speaking the reply starts. Now: when Google's final text comes. With the detector: once their pause is as long as the one picked to end a turn."},
    early     : {label: "Replies started too early",         help: "Pauses inside a turn at least this long: a reply would have started there and been dropped when they went on. Now: the replies dropped because they went on."},
    given     : {label: "Given",                             help: "Signs of listening (\"mm-hm\") at pauses at least this long, by the rules the avatar uses now: a few words first, and a few seconds since its last sign. Now: the signs given at pauses."},
    clashed   : {label: "…just as they went on talking",     help: "Of those signs, the ones given less than an \"mm-hm\"'s length before the participant went on, or after they already had."},
    noise     : {label: "Voices with no words",              help: "Sounds the detector took for a voice, with no words from Google in them: background noise, the avatar's own voice reaching the microphone, or a word Google missed."},
    noVoice   : {label: "Words with no voice",               help: "Words Google heard where the detector heard no voice. Google may have made them up from noise."},
};

// Why a reply waited to start, in words (`ReplyTiming.wait_for`)
export const REPLY_WAIT_LABELS: Record<ReplyWait, string> = {
    ""      : "another reply was still going",
    avatar  : "the avatar was still talking",
    paused  : "the chat was paused",
    manual  : "replies were off until asked for",
    cut_off : "the last reply's cut-off was being recorded",
};


// What a shared feature is called (the backend can name one this page has no name for yet; it shows as named there)
export function featureLabel(name: string): string {
    return (name in FEATURE_LABELS) ? FEATURE_LABELS[name].label : name;
}
