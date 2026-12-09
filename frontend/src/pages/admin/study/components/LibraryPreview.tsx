/* Study Materials preview: one file as a participant sees it, in one language.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/LibraryPreview`

The header names the file and what a protocol needs to know about it (its id,
kind, version, and how many questions it asks), and picks the language and the
width it is previewed at. Under it, the file is drawn by the same components the
participant's page uses, inside a frame in that page's colors, and the few
words a questionnaire's form adds of its own are in the previewed language too
(`formText`). The narrow width is about a phone's, where the rating grids stack.

A questionnaire can be filled in here to try it. Nothing is saved: "Check
answers" only marks the questions that still need one, the way the
participant's page will before it sends anything. A question that waits on an
earlier answer appears once that answer is picked, as it will for a
participant, and the header says how many such questions the file has.

Bootstrap's rules for headings, paragraphs, buttons, and borders outrank
Tailwind's classes, so those sizes, margins, corners, and border colors carry
the `!` modifier.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";

// From this project
import type { AnswerError, ContentLanguage, Questionnaire, QuestionnaireAnswer, QuestionnaireAnswers } from "@/api";
import type { QuestionItem, QuestionSection, StudyTextPage                                           } from "@/api";
import        QuestionnaireForm                                                                        from "@/components/study/QuestionnaireForm";
import        TextPageBlocks                                                                           from "@/components/study/TextPageBlocks";
import type { FormText                                                                               } from "@/components/study/formText";
import      { formText                                                                               } from "@/components/study/formText";
import      { askedAnswers, unansweredRequired, withAnswer                                           } from "@/components/study/questionnaireAnswers";
import      { AdminButton                                                                            } from "../../components/ui/AdminButton";
import      { Pill                                                                                   } from "../../components/ui/Pill";
import      { contentLanguageName, QUESTIONNAIRE_KIND_LABELS, TEXT_PAGE_KIND_LABELS                  } from "../libraryLabels";

// One file to preview: a questionnaire or a text page, in each language it has
export type LibraryFile =
    | {kind: "questionnaire"; id: string; translations: Record<string, Questionnaire>}
    | {kind: "text_page";     id: string; translations: Record<string, StudyTextPage>};

// How wide the participant's page is drawn: as on a laptop, or about a phone's width
const PREVIEW_WIDTHS = {wide: "max-w-5xl", narrow: "max-w-[26rem]"};

// A row of buttons where one is picked
const PREVIEW_CHOICE_CLASS = "rounded-md! border px-3 py-1 text-sm! font-medium disabled:cursor-not-allowed disabled:opacity-40";

// How a picked and an unpicked button of such a row look
const PREVIEW_PICKED_CLASS   = "border-admin-accent! bg-admin-accentSoft text-admin-accent2";
const PREVIEW_UNPICKED_CLASS = "border-admin-border! bg-admin-panel text-admin-text hover:bg-admin-muted";


// ================================================================================
// Library Preview
// ================================================================================
// The file's details and preview controls, then the file as a participant sees it
export function LibraryPreview({file, languages}: {
    file      : LibraryFile;         // The file being previewed
    languages : ContentLanguage[];   // Every content language a file can have, English first
}): ReactElement {
    // The language and width it is previewed in (a language the file lacks can't be picked)
    const [language, setLanguage] = useState<ContentLanguage>(languages[0]);
    const [narrow,   setNarrow  ] = useState<boolean        >(false);

    // A file without the picked language shows its English one
    const shown   = (language in file.translations) ? language : languages[0];
    const english = file.translations[languages[0]];

    return (
        <section className="rounded-xl border border-admin-border bg-admin-panel shadow-sm">
            {/* -------------------------------------------------------------------------------- */}
            {/* The File */}
            {/* -------------------------------------------------------------------------------- */}
            <header className="flex flex-col gap-3 border-b border-admin-border px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                    <h2 className="m-0! text-lg! font-semibold! text-admin-text">{english.title}</h2>
                    <span className="font-mono text-sm text-admin-subtext">{file.id}</span>
                    {(file.kind === "questionnaire") ? (
                        <>
                            <Pill variant="accent" value={QUESTIONNAIRE_KIND_LABELS[file.translations[shown].kind]} />
                            <Pill label="Version"   value={file.translations[shown].version} />
                            <Pill label="Questions" value={questionCount(file.translations[shown])} />
                            {(conditionalCount(file.translations[shown]) > 0) ? <Pill label="Shown only after an answer" value={conditionalCount(file.translations[shown])} /> : null}
                        </>
                    ) : <Pill variant="accent" value={TEXT_PAGE_KIND_LABELS[file.translations[shown].kind]} />}
                </div>
                <p className="m-0! text-sm text-admin-subtext">{file.translations[shown].description}</p>

                {/* Language and width */}
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <div aria-label="Preview language" className="flex items-center gap-1" role="group">
                        {languages.map((content: ContentLanguage) => (
                            <button
                                aria-pressed = {content === shown}
                                className    = {`${PREVIEW_CHOICE_CLASS} ${(content === shown) ? PREVIEW_PICKED_CLASS : PREVIEW_UNPICKED_CLASS}`}
                                disabled     = {!(content in file.translations)}
                                key          = {content}
                                onClick      = {() => setLanguage(content)}
                                title        = {(content in file.translations) ? undefined : "This file has no translation in this language yet"}
                                type         = "button"
                            >
                                {contentLanguageName(content)}
                            </button>
                        ))}
                    </div>
                    <div aria-label="Preview width" className="flex items-center gap-1" role="group">
                        {[false, true].map((option: boolean) => (
                            <button
                                aria-pressed = {option === narrow}
                                className    = {`${PREVIEW_CHOICE_CLASS} ${(option === narrow) ? PREVIEW_PICKED_CLASS : PREVIEW_UNPICKED_CLASS}`}
                                key          = {String(option)}
                                onClick      = {() => setNarrow(option)}
                                type         = "button"
                            >
                                {option ? "Narrow" : "Wide"}
                            </button>
                        ))}
                    </div>
                </div>
            </header>

            {/* -------------------------------------------------------------------------------- */}
            {/* As a Participant Sees It */}
            {/* -------------------------------------------------------------------------------- */}
            <div className="rounded-b-xl bg-chat-surface px-4 py-6 md:px-8">
                <div className={`mx-auto ${narrow ? PREVIEW_WIDTHS.narrow : PREVIEW_WIDTHS.wide}`}>
                    {(file.kind === "questionnaire")
                        ? <QuestionnairePreview key={`${file.id}:${shown}`} questionnaire={file.translations[shown]} text={formText(shown)} />
                        : <TextPageBlocks page={file.translations[shown]} />}
                </div>
            </div>
        </section>
    );
}


// How many questions a questionnaire has, and how many of them wait on an earlier answer
function questionCount(questionnaire: Questionnaire): number {
    return questionnaire.sections.reduce((count: number, section: QuestionSection) => count + section.items.length, 0);
}
function conditionalCount(questionnaire: Questionnaire): number {
    return questionnaire.sections.reduce((count: number, section: QuestionSection) => count + section.items.filter((item: QuestionItem) => item.show_if !== null).length, 0);
}


// --------------------------------------------------------------------------------
// Questionnaire Preview
// --------------------------------------------------------------------------------
// The form, filled in here and never saved, with a check for unanswered questions
function QuestionnairePreview({questionnaire, text}: {
    questionnaire : Questionnaire;   // The questionnaire in the language being previewed
    text          : FormText;        // The form's own words in that language
}): ReactElement {
    // The answers so far, the last check's result (null before one), and a counter that resets the form
    const [answers, setAnswers] = useState<QuestionnaireAnswers>({});
    const [errors,  setErrors ] = useState<Record<string, AnswerError> | null>(null);
    const [round,   setRound  ] = useState<number>(0);

    // Keep one answer, drop any to questions it un-asks, and clear the question's mark once it has one
    const onAnswer = (itemId: string, answer: QuestionnaireAnswer | null): void => {
        const next = askedAnswers(questionnaire, withAnswer(answers, itemId, answer));
        setAnswers(next);
        if (errors !== null) setErrors(unansweredRequired(questionnaire, next));
    };

    // Start over with an empty form (the new key rebuilds its boxes)
    const clear = (): void => { setAnswers({}); setErrors(null); setRound(round + 1); };

    const missing = (errors === null) ? null : Object.keys(errors).length;
    return (
        <div className="flex flex-col gap-6">
            <QuestionnaireForm answers={answers} errors={errors ?? {}} key={round} onAnswer={onAnswer} questionnaire={questionnaire} text={text} />

            {/* Try the check the participant's page runs before it sends answers */}
            <div className="flex flex-wrap items-center gap-3 border-t border-chat-border pt-4">
                <AdminButton onClick={() => setErrors(unansweredRequired(questionnaire, answers))} size="sm" variant="primary">Check answers</AdminButton>
                <AdminButton onClick={clear} size="sm" variant="outline">Clear</AdminButton>
                {(missing === null) ? null : (
                    <span className="text-sm text-chat-subtext">{(missing === 0) ? "Every question that needs an answer has one." : `${missing} question${(missing === 1) ? " still needs" : "s still need"} an answer.`}</span>
                )}
            </div>
        </div>
    );
}
