/* Names the study pages show for the study materials and a content language.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/libraryLabels`

The pages never say "text page", the files' own word for a page of text. They
name a page by its kind: "Instructions", or "Break", and the two together are
the Study Materials page's "Info Pages". A speech task's variant is named for
what it is: a map, a scenario, or a topic.

*/
import type { QuestionnaireKind, StudyTask, TextPageKind } from "@/api";
import type { ChatMode, ChatVariant                     } from "@/pages/chat/chatModes";
import      { CHAT_MODES                                } from "@/pages/chat/chatModes";
import      { chatRunLabel                              } from "../components/chat_lists/chatTypePresentation";

// The Study Materials page's groups, in tab order, and what each tab is called
export const MATERIALS_TABS = ["questionnaires", "tasks", "pages"] as const;
export type  MaterialsTab   = (typeof MATERIALS_TABS)[number];
export const MATERIALS_TAB_LABELS: Record<MaterialsTab, string> = {questionnaires: "Questionnaires", tasks: "Speech Tasks", pages: "Info Pages"};

// What one variant of each task chat type is called, and what several are
const TASK_VARIANT_NOUNS: Record<StudyTask["chat_type"], {one: string; many: string}> = {
    map_task             : {one: "map",      many: "maps"     },
    cooperative_planning : {one: "scenario", many: "scenarios"},
    negotiation          : {one: "scenario", many: "scenarios"},
    speech_elicitation   : {one: "topic",    many: "topics"   },
};

// The kinds of questionnaire, in the order the pages list them, and what each is called
// (the kinds are `Questionnaire.kind` in `backend/chat_app/services/study/library.py`)
export const QUESTIONNAIRE_KINDS: QuestionnaireKind[] = ["pre_session", "mid_session", "post_session"];
export const QUESTIONNAIRE_KIND_LABELS: Record<QuestionnaireKind, string> = {
    pre_session  : "Pre-session",
    mid_session  : "Mid-session",
    post_session : "Post-session",
};

// The kinds of text page, in listing order (`TextPage.kind` in the same backend file),
// then what one page of each kind is called, and what a group of them is headed
export const TEXT_PAGE_KINDS: TextPageKind[] = ["instructions", "break"];
export const TEXT_PAGE_KIND_LABELS : Record<TextPageKind, string> = {instructions: "Instructions", break: "Break" };
export const TEXT_PAGE_GROUP_LABELS: Record<TextPageKind, string> = {instructions: "Instructions", break: "Breaks"};

// The content language every file has (`SOURCE_CONTENT` in the backend's `harnesses/languages.py`)
export const LIBRARY_SOURCE_LANGUAGE = "en";

// English names for language codes ("de" reads "German")
const LANGUAGE_NAMES = new Intl.DisplayNames(["en"], {type: "language"});


// Name to show for a content language ("en", "de", "el")
export function contentLanguageName(content: string): string {
    return LANGUAGE_NAMES.of(content) ?? content;
}

// How many variants a task has, in its own words ("5 maps", "1 topic")
export function taskVariantCount(chatType: StudyTask["chat_type"], count: number): string {
    return `${count} ${(count === 1) ? TASK_VARIANT_NOUNS[chatType].one : TASK_VARIANT_NOUNS[chatType].many}`;
}

// A task variant's name, as the chat page's picker calls it ("HCRC map 1")
export function taskVariantLabel(chatType: string, variant: string): string {
    const named = CHAT_MODES
        .filter ((mode: ChatMode) => mode.chatType === chatType)
        .flatMap((mode: ChatMode) => mode.variants)
        .filter ((each: ChatVariant) => each.value === variant);

    // The chat page's list can trail the backend's, so a variant it lacks is named from its id
    return (named.length > 0) ? named[0].label : chatRunLabel(variant);
}
