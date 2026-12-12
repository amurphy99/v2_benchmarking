/* Names and visual identities for the chat types in admin session views.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/chat_lists/chatTypePresentation`

*/
import type { IconType } from "react-icons";
import      { LuClipboardList, LuEar, LuHandshake, LuMap, LuMessagesSquare, LuNotebookPen, LuSpeech } from "react-icons/lu";

// One chat type's readable name, icon, and colors
export type ChatTypePresentation = {
    label     : string;     // Readable name
    icon      : IconType;   // Its icon
    className : string;     // Badge colors: a light fill, dark text, and a border
    tile      : string;     // Colors of a square that holds the icon alone: a stronger fill, no border
    accent    : string;     // Its solid color, for a stripe along an edge
};

// The chat-type pill's shape and type, which its colors (`className`) complete (session cards, and the task details button)
export const CHAT_TYPE_PILL_CLASS = "inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm font-semibold";

// Harness names come from backend/chat_app/websocket/harnesses/registry.py
// (negotiation is lime: the hue farthest from the other tasks' colors, and from the study pages' purple and green)
const CHAT_TYPE_PRESENTATION: Record<string, ChatTypePresentation> = {
    map_task             : {label: "Map Task",             icon: LuMap,            className: "bg-sky-50 text-sky-800 border-sky-200",             tile: "bg-sky-100 text-sky-800",         accent: "bg-sky-500"    },
    cooperative_planning : {label: "Cooperative Planning", icon: LuClipboardList,  className: "bg-amber-50 text-amber-800 border-amber-200",       tile: "bg-amber-100 text-amber-800",     accent: "bg-amber-500"  },
    negotiation          : {label: "Negotiation",          icon: LuHandshake,      className: "bg-lime-50 text-lime-800 border-lime-200",          tile: "bg-lime-100 text-lime-800",       accent: "bg-lime-500"   },
    speech_elicitation   : {label: "Speech Elicitation",   icon: LuSpeech,         className: "bg-rose-50 text-rose-800 border-rose-200",          tile: "bg-rose-100 text-rose-800",       accent: "bg-rose-500"   },
    active_listening     : {label: "Active Listening",     icon: LuEar,            className: "bg-violet-50 text-violet-800 border-violet-200",    tile: "bg-violet-100 text-violet-800",   accent: "bg-violet-500" },
    activity             : {label: "Memory Activity",      icon: LuNotebookPen,    className: "bg-emerald-50 text-emerald-800 border-emerald-200", tile: "bg-emerald-100 text-emerald-800", accent: "bg-emerald-500"},
    unguided             : {label: "Open Conversation",    icon: LuMessagesSquare, className: "bg-slate-100 text-slate-700 border-slate-200",      tile: "bg-slate-200 text-slate-700",     accent: "bg-slate-400"  },
};

// Chat types whose completed sessions have a task details page (their maps, decisions, or threads, with stats)
const TASK_DETAIL_CHAT_TYPES: readonly string[] = ["map_task", "cooperative_planning", "negotiation", "speech_elicitation"];

// Whether a completed session has a task details page
export function hasTaskDetails(chatType: string): boolean {
    return TASK_DETAIL_CHAT_TYPES.includes(chatType);
}

// Older sessions have no recorded type; future types still get readable names
// (both are drawn as an open conversation)
export function chatTypePresentation(chatType: string): ChatTypePresentation {
    return CHAT_TYPE_PRESENTATION[chatType] ?? {...CHAT_TYPE_PRESENTATION.unguided, label: chatType ? chatType.replaceAll("_", " ") : "Chat type not recorded"};
}

// Words in variant names shown in capitals ("hcrc_1" shows as "HCRC 1")
const CHAT_RUN_ACRONYMS: readonly string[] = ["hcrc"];

// Cue conditions have short display names; variant names keep their identifying numbers
export function chatRunLabel(value: string): string {
    if (value === "cues")    return "With cues";
    if (value === "no_cues") return "No cues";
    return value.split("_").map((word: string) => CHAT_RUN_ACRONYMS.includes(word) ? word.toUpperCase() : word).join(" ");
}
