/* What each switch and timing number is called, and one line on each.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/debug/debugLabels`

Shared by the chat page's debug mode (its panel, timing pills, and help modal)
and the admin live chat page (its feature switches and Timing tab), and the
protocol designer (its prop setting). A shared feature is keyed by its backend
name (the `set_feature` command's `feature`, as `ChatMode.features` and the
control state list it), and a prop level by the `set_prop` command's `level`.
Each switch also has an icon for its pill. The stages are the parts of a reply's
wait, in the order they happen.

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
export type TimingName = "network" | "delay" | "llm" | "check" | "tts";

// The stages of a reply's wait (`replyStages`), and one's name: in full, and short for a line of them
export type StageName  = "recognizing" | "waiting" | "writing" | "speech" | "starting";
export type StageLabel = DebugLabel & {short: string};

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
    delay   : {label: "Total wait", help: "The silence before the avatar spoke: from the end of the participant's last word. If they spoke over the avatar it counts from when the avatar stopped, and if the chat was paused, from when it resumed."},
    network : {label: "Network",    help: "The round trip between this page and the server, from a ping every few seconds. It's the part of every wait that depends on where the browser is."},
    llm     : {label: "Model",      help: "The language model writing the reply (the reply check isn't counted)."},
    check   : {label: "Check",      help: "The reply check's own model call, which runs alongside the reply."},
    tts     : {label: "Speech",     help: "Making the speech for the reply's first sentence (the rest is made while it plays)."},
};

// The stages of a reply's wait, in order
export const STAGE_LABELS: Record<StageName, StageLabel> = {
    recognizing : {short: "Recognizing", label: "Recognizing their words", help: "From the end of the participant's last word to Google's final text of what they said."},
    waiting     : {short: "Waiting",     label: "Waiting to start",        help: "The text was ready, but the reply couldn't start yet: the avatar was still talking, or the chat was paused."},
    writing     : {short: "Writing",     label: "Writing the reply",       help: "Everything it took to work the reply out: the model, the reply check beside it, and any time the reply was held back."},
    speech      : {short: "Speech",      label: "Making the speech",       help: TIMING_LABELS.tts.help},
    starting    : {short: "Starting",    label: "Starting to play",        help: "Saving the reply, sending its audio, and the short buffer the browser keeps before it plays."},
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
