/* Names the study pages show for a library file's kind and a content language.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/libraryLabels`

The pages never say "text page", the files' own word for a page of text. They
name a page by its kind: "Instructions", or "Break".

*/
import type { QuestionnaireKind, TextPageKind } from "@/api";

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
