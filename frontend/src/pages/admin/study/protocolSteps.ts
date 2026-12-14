/* A protocol's steps on the designer: new ones, linked changes, and summaries.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/protocolSteps`

A step is saved whole (`backend/chat_app/services/study/protocols.py` refuses a
chat step that leaves its condition, variant, a feature, or its prop's level
out), so the designer builds whole steps. A speech task starts with its chat
type's first task version, its cues on, every shared feature on, and its
avatar's prop in use. Switching its cues switches its features with them and
moves its prop between in use and only shown, as the chat types run them
(`backend/chat_app/websocket/harnesses/features/config.py`); each feature can
then be switched, and the prop's level picked, on its own.

What a speech task can be comes from the chat page's own list of chat types
(`pages/chat/chatModes.ts`), and a questionnaire's or a text page's name and
kind from the library. How each kind of step looks is in `stepLooks.ts`.

*/
// From this project
import type { ChatStep, LibraryTextPage, ProtocolStep, StudyLibrary, StudyProtocol, StudyProtocolBody, TextPageKind } from "@/api";
import type { ChatMode, ChatVariant                                                                                 } from "@/pages/chat/chatModes";
import      { CHAT_MODES, startingPropLevel                                                                         } from "@/pages/chat/chatModes";
import      { getAvatarEntry                                                                                        } from "@/pages/common/avatar/avatarRegistry";
import      { PROP_LABEL, PROP_LEVEL_LABELS, featureLabel                                                           } from "@/pages/common/debug/debugLabels";
import      { chatRunLabel, chatTypePresentation                                                                    } from "../components/chat_lists/chatTypePresentation";
import      { LIBRARY_SOURCE_LANGUAGE, QUESTIONNAIRE_KIND_LABELS, TEXT_PAGE_KIND_LABELS, TEXT_PAGE_KINDS            } from "./libraryLabels";
import type { StepLook                                                                                              } from "./stepLooks";
import      { QUESTIONNAIRE_LOOK, SPEECH_TASK_LOOK, TEXT_PAGE_LOOKS, TEXT_PAGE_UNKNOWN_LOOK                         } from "./stepLooks";

// The two cue sets a chat type with cues has (`CONDITIONS` of the task harnesses in the backend)
const STEP_CONDITION_CUES    = "cues";
const STEP_CONDITION_NO_CUES = "no_cues";

// The chat types that show the participant something once the chat ends
// (a harness with a `reveal_view`: the backend's `harnesses/README.md`, "The end of a chat")
const STEP_REVEAL_CHAT_TYPES: readonly string[] = ["map_task", "cooperative_planning", "negotiation", "speech_elicitation"];


// --------------------------------------------------------------------------------
// Step Types
// --------------------------------------------------------------------------------
// One step on the designer page (`key` stays with it as it moves, so its row stays as it was)
export type StepRow = {key: number; step: ProtocolStep};

// What a step counts as: a speech task, a questionnaire, or its text page's kind
export type StepCategory = "chat" | "questionnaire" | TextPageKind;

// What to say about a step in a line: on its closed row, and for its icon in a card's strip
export type StepSummary = {
    title    : string;                // What the step is: the task, or the file's heading
    details  : string[];              // Its kind, then the settings worth seeing at a glance
    category : StepCategory | null;   // What it counts as (null for a text page the library doesn't have)
    cues     : boolean | null;        // A speech task's cues, on or off (null for a step with no cues to switch)
    missing  : boolean;               // It names a file the library doesn't have, or a chat type the chat page doesn't offer
};

// One thing the timeline's add buttons offer: how it looks, and the step it adds
export type AddChoice = {
    key  : string;                // Which button it is
    look : StepLook;              // Its name, icon, and colors
    step : ProtocolStep | null;   // The step it adds (null when the library has no file of its kind yet)
};


// --------------------------------------------------------------------------------
// Speech Tasks
// --------------------------------------------------------------------------------
// The chat page's mode for a chat type (undefined for a chat type the chat page doesn't offer)
export function chatModeOf(chatType: string): ChatMode | undefined {
    return CHAT_MODES.find((mode: ChatMode) => mode.chatType === chatType);
}

// What a chat type is called on the study pages: the chat page's name for it, where it has one
export function chatTypeLabel(chatType: string): string {
    const mode = chatModeOf(chatType);
    return (mode === undefined) ? chatTypePresentation(chatType).label : mode.label;
}

// Whether a step's cues are on (always false for a chat type without cues)
export function cuesOn(step: ChatStep): boolean {
    return step.condition === STEP_CONDITION_CUES;
}

// What cues on, or off, is called ("With cues", "No cues": the chat history cards' own words)
export function cuesLabel(on: boolean): string {
    return chatRunLabel(on ? STEP_CONDITION_CUES : STEP_CONDITION_NO_CUES);
}

// Whether a chat type has something to show the participant once the chat ends
export function hasReveal(chatType: string): boolean {
    return STEP_REVEAL_CHAT_TYPES.includes(chatType);
}

// A mode's shared features, all switched one way
function featureSwitches(mode: ChatMode, on: boolean): Record<string, boolean> {
    return Object.fromEntries(mode.features.map((name: string): [string, boolean] => [name, on]));
}

// A speech task of one chat type: its first version, cues and every feature on, its prop in use
// (how the page shows it, and whether it waits, carry over from the step it replaces)
export function chatStepFor(mode: ChatMode, kept: Pick<ChatStep, "subtitles" | "avatar" | "gate">): ChatStep {
    return {
        kind        : "chat",
        chat_type   : mode.chatType,
        condition   : mode.hasCues ? STEP_CONDITION_CUES : "",
        variant     : (mode.variants.length === 0) ? "" : mode.variants[0].value,
        features    : featureSwitches(mode, true),
        prop        : startingPropLevel(mode, true),
        subtitles   : kept.subtitles,
        avatar      : kept.avatar,
        show_reveal : false,
        gate        : kept.gate,
    };
}

// The same task with its cues switched: every feature with them, and its prop where they start it
export function withCues(step: ChatStep, mode: ChatMode, on: boolean): ChatStep {
    return {...step, condition: on ? STEP_CONDITION_CUES : STEP_CONDITION_NO_CUES, features: featureSwitches(mode, on), prop: startingPropLevel(mode, on)};
}


// --------------------------------------------------------------------------------
// New Steps
// --------------------------------------------------------------------------------
// What can be added to a protocol, in the order its buttons show: a questionnaire, a speech task,
// and a text page of each kind (each starts as the first of its kind, to be changed in its row)
export function addChoices(library: StudyLibrary): AddChoice[] {
    const questionnaires = library.questionnaires;
    const firstCued      = CHAT_MODES.filter((mode: ChatMode) => mode.hasCues)[0];

    return [
        {key: "questionnaire", look: QUESTIONNAIRE_LOOK, step: (questionnaires.length === 0) ? null : {kind: "questionnaire", questionnaire: questionnaires[0].id, gate: false}},
        {key: "chat",          look: SPEECH_TASK_LOOK,   step: chatStepFor(firstCued, {subtitles: false, avatar: "", gate: false})},
        ...TEXT_PAGE_KINDS.map((kind: TextPageKind): AddChoice => {
            const pages = library.text_pages.filter((file: LibraryTextPage) => file.kind === kind);
            return {key: kind, look: TEXT_PAGE_LOOKS[kind], step: (pages.length === 0) ? null : {kind: "text_page", text_page: pages[0].id, gate: false}};
        }),
    ];
}

// A protocol's steps as rows, each with a key of its own
export function stepRows(steps: ProtocolStep[]): StepRow[] {
    return steps.map((step: ProtocolStep, index: number): StepRow => ({key: index, step}));
}

// A key no row has yet
export function nextRowKey(rows: StepRow[]): number {
    return rows.reduce((highest: number, row: StepRow) => Math.max(highest, row.key), -1) + 1;
}


// --------------------------------------------------------------------------------
// Summaries
// --------------------------------------------------------------------------------
// What to say about a step: what it is, its kind, and the settings that differ from the usual
export function stepSummary(step: ProtocolStep, library: StudyLibrary): StepSummary {
    // A questionnaire: its heading, and when in a session it is meant for
    if (step.kind === "questionnaire") {
        const kind = QUESTIONNAIRE_LOOK.label;
        const file = library.questionnaires.find((entry) => entry.id === step.questionnaire);
        if (file === undefined) return {title: step.questionnaire, details: [kind], category: "questionnaire", cues: null, missing: true};
        return {title: file.translations[LIBRARY_SOURCE_LANGUAGE].title, details: [`${QUESTIONNAIRE_KIND_LABELS[file.kind]} ${kind.toLowerCase()}`, file.id], category: "questionnaire", cues: null, missing: false};
    }

    // A text page: its heading, and what it is (instructions, or a break)
    if (step.kind === "text_page") {
        const file = library.text_pages.find((entry) => entry.id === step.text_page);
        if (file === undefined) return {title: step.text_page, details: [TEXT_PAGE_UNKNOWN_LOOK.label], category: null, cues: null, missing: true};
        return {title: file.translations[LIBRARY_SOURCE_LANGUAGE].title, details: [TEXT_PAGE_KIND_LABELS[file.kind], file.id], category: file.kind, cues: null, missing: false};
    }

    // A speech task the chat page doesn't offer: only its chat type's name
    const title = chatTypeLabel(step.chat_type);
    const mode  = chatModeOf(step.chat_type);
    if (mode === undefined) return {title, details: [SPEECH_TASK_LOOK.label], category: "chat", cues: null, missing: true};

    // A speech task: its version, each feature switched against its cues, and how the page shows it
    // (and its prop, when that isn't where its cues start it)
    const cues     = cuesOn(step);
    const version  = mode.variants.filter((variant: ChatVariant) => variant.value === step.variant).map((variant: ChatVariant) => variant.label);
    const switched = mode.features.filter((name: string) => step.features[name] !== cues).map((name: string) => `${featureLabel(name)} ${step.features[name] ? "on" : "off"}`);
    const moved    = ((step.prop === "") || (step.prop === startingPropLevel(mode, cues))) ? [] : [`${PROP_LABEL.label} ${PROP_LEVEL_LABELS[step.prop].label.toLowerCase()}`];
    const details  = [SPEECH_TASK_LOOK.label, ...version, ...switched, ...moved];
    if (step.subtitles)     details.push("Subtitles on");
    if (step.avatar !== "") details.push(getAvatarEntry(step.avatar).label);
    if (step.show_reveal)   details.push("Reveal shown");
    return {title, details, category: "chat", cues: mode.hasCues ? cues : null, missing: false};
}


// --------------------------------------------------------------------------------
// Saving
// --------------------------------------------------------------------------------
// What the designer saves of a protocol
export function protocolBody(protocol: StudyProtocol): StudyProtocolBody {
    return {name: protocol.name, description: protocol.description, steps: protocol.steps, show_progress: protocol.show_progress};
}

// Whether two values hold the same, however their keys are ordered
// (the backend sends a step's keys in its own order)
export function sameValue(first: unknown, second: unknown): boolean {
    const ordered = (_key: string, value: unknown): unknown => {
        if ((value === null) || (typeof value !== "object") || Array.isArray(value)) return value;
        return Object.fromEntries(Object.entries(value).sort(([one]: [string, unknown], [other]: [string, unknown]) => one.localeCompare(other)));
    };
    return JSON.stringify(first, ordered) === JSON.stringify(second, ordered);
}
