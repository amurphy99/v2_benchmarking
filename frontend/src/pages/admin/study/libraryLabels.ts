/* Names the study pages show for a questionnaire's kind and a content language.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/libraryLabels`

*/
import type { QuestionnaireKind } from "@/api";

// The kinds of questionnaire, in the order the pages list them, and what each is called
// (the kinds are `Questionnaire.kind` in `backend/chat_app/services/study/library.py`)
export const QUESTIONNAIRE_KINDS: QuestionnaireKind[] = ["pre_session", "mid_session", "post_session"];
export const QUESTIONNAIRE_KIND_LABELS: Record<QuestionnaireKind, string> = {
    pre_session  : "Pre-session",
    mid_session  : "Mid-session",
    post_session : "Post-session",
};

// English names for language codes ("de" reads "German")
const LANGUAGE_NAMES = new Intl.DisplayNames(["en"], {type: "language"});


// Name to show for a content language ("en", "de", "el")
export function contentLanguageName(content: string): string {
    return LANGUAGE_NAMES.of(content) ?? content;
}
