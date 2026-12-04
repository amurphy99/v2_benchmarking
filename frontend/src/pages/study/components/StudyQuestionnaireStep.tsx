/* A questionnaire step of a study session, one section at a time.
--------------------------------------------------------------------------------
`@frontend/src/pages/study/components/StudyQuestionnaireStep`

Each section of the questionnaire is a page of its own (`QuestionnaireForm`
draws it), with Back and Next between them and Submit on the last. The
questionnaire's introduction shows on the first page only. Next checks the page
first: a question that needs an answer and has none is marked, and the page
stays. Nothing is sent until Submit, and submitted answers can't be changed, so
a line beside Submit says so.

Submit checks every page once more, then hands the answers in. Answers the
backend refuses come back by question (`refusedAnswers`) and are marked the
same way, on the first page that has one. Any other failure leaves the step as
it is, with a line saying it didn't go through.

The answers so far, and the page the participant is on, belong to the study
page (`draft`), which keeps them while the session shows another step: a
researcher restarting an earlier step takes the participant away from a form
they had begun.

A question that waits on an earlier answer shows only once that answer is one
it names. Changing the earlier answer takes the question away again, and what
was answered to it goes with it, so nothing is handed in for a question that
wasn't asked.

*/
import type { ReactElement                } from "react";
import      { useEffect, useRef, useState } from "react";

// From this project
import type { AnswerError, QuestionItem, Questionnaire, QuestionnaireAnswer, QuestionnaireAnswers } from "@/api";
import type { QuestionSection, StudyProgress                                                      } from "@/api";
import      { refusedAnswers                                                                      } from "@/api";
import        QuestionnaireForm                                                                     from "@/components/study/QuestionnaireForm";
import type { FormText                                                                            } from "@/components/study/formText";
import type { AnswerHandler                                                                       } from "@/components/study/questionnaireAnswers";
import      { askedAnswers, unansweredRequired, withAnswer                                        } from "@/components/study/questionnaireAnswers";
import      { useSubmitStudyAnswers                                                               } from "@/hooks/queries/useStudyParticipant";
import type { StudyText                                                                           } from "../studyText";
import      { StudyButton                                                                         } from "./StudyButton";
import      { StudyFrame                                                                          } from "./StudyFrame";

// A questionnaire being filled in: the answers so far, by item id, and the page (section) showing
export type StudyDraft = {answers: QuestionnaireAnswers; page: number};

// What marks a question needing attention (`QuestionField` and `RatingGrid` put it under one)
const MARKED_QUESTION_SELECTOR = '[role="alert"]';


// ================================================================================
// Study Questionnaire Step
// ================================================================================
// One section's questions, then the page marker, Back, and Next or Submit
export function StudyQuestionnaireStep({stepId, questionnaire, untranslated, draft, onDraft, text, formText, progress, offline}: {
    // The step
    stepId        : number;                                                // The step, for handing its answers in
    questionnaire : Pick<Questionnaire, "title" | "intro" | "sections">;   // The questionnaire, in the session's language
    untranslated  : boolean;                                               // It has no copy in that language yet, so this is the English one

    // What has been filled in
    draft   : StudyDraft;                                             // The answers so far, and the page the participant is on
    onDraft : (change: (draft: StudyDraft) => StudyDraft) => void;    // Change either, from what they are now

    // The page around it
    text     : StudyText;              // The study page's own words
    formText : FormText;               // The form's own words, in the same language
    progress : StudyProgress | null;   // How far along the session is (null: no mark)
    offline  : boolean;                // The backend can't be reached right now
}): ReactElement {
    const hand    = useSubmitStudyAnswers();
    const formRef = useRef<HTMLDivElement>(null);

    // What is wrong with an answer, by item id, and how many times questions have been newly marked
    const [errors, setErrors] = useState<Record<string, AnswerError>>({});
    const [marked, setMarked] = useState(0);

    // The page showing: one section under the questionnaire's title (and its introduction on page one)
    const {sections} = questionnaire;
    const section    = sections[draft.page];
    const lastPage   = (draft.page === sections.length - 1);
    const shown      = {title: questionnaire.title, intro: (draft.page === 0) ? questionnaire.intro : "", sections: [section]};

    // --------------------------------------------------------------------------------
    // Answers and Marks
    // --------------------------------------------------------------------------------
    // Keep one answer (dropping any to questions it un-asks), and take its question's mark away
    const onAnswer: AnswerHandler = (itemId: string, answer: QuestionnaireAnswer | null): void => {
        onDraft((now: StudyDraft) => ({...now, answers: askedAnswers(questionnaire, withAnswer(now.answers, itemId, answer))}));
        if (itemId in errors) setErrors(({[itemId]: _answered, ...others}: Record<string, AnswerError>) => others);
    };

    // Mark questions, and go to the first page that has one (a mark for no question here moves nothing)
    const mark = (marks: Record<string, AnswerError>): void => {
        const page = sections.findIndex((entry: QuestionSection) => entry.items.some((item: QuestionItem) => item.id in marks));
        setErrors(marks);
        setMarked((count: number) => count + 1);
        if (page !== -1) onDraft((now: StudyDraft) => ({...now, page}));
    };

    // Bring the first marked question into view, each time questions are newly marked
    useEffect(() => {
        if (marked > 0) formRef.current?.querySelector(MARKED_QUESTION_SELECTOR)?.scrollIntoView({block: "center"});
    }, [marked]);

    // --------------------------------------------------------------------------------
    // Moving Between Pages, and Handing In
    // --------------------------------------------------------------------------------
    // Show another page from its top, with no marks carried over
    const turnTo = (page: number): void => { setErrors({}); onDraft((now: StudyDraft) => ({...now, page})); window.scrollTo({top: 0}); };

    // Next: this page's questions are checked first
    const onNext = (): void => {
        const missing = unansweredRequired({sections: [section]}, draft.answers);
        if (Object.keys(missing).length > 0) mark(missing);
        else                                 turnTo(draft.page + 1);
    };

    // Submit: every page is checked once more, then the answers go to the backend (it may refuse some)
    const onSubmit = (): void => {
        const missing = unansweredRequired(questionnaire, draft.answers);
        if (Object.keys(missing).length > 0) { mark(missing); return; }
        hand.mutate({stepId, answers: draft.answers}, {onError: (failure: Error): void => { const refused = refusedAnswers(failure); if (refused !== null) mark(refused); }});
    };

    // What to say beside the buttons: questions are marked, or the hand-in failed for another reason
    const needsAnswers = (Object.keys(errors).length > 0);
    const handInFailed = hand.isError && (refusedAnswers(hand.error) === null);

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <StudyFrame layout="form" note={untranslated ? text.untranslated : undefined} offline={offline} progress={progress} text={text}>
            <div ref={formRef}>
                <QuestionnaireForm answers={draft.answers} disabled={hand.isPending} errors={errors} onAnswer={onAnswer} questionnaire={shown} text={formText} />
            </div>

            <div className="mt-8! flex flex-wrap items-center justify-between gap-x-6 gap-y-4!">
                {/* Which page this is, and what needs attention or can't be undone */}
                <div className="flex min-w-0 flex-col gap-1 text-base text-chat-subtext">
                    {(sections.length > 1) ? <span className="font-medium">{text.page(draft.page + 1, sections.length)}</span> : null}
                    {needsAnswers ? <span className="font-medium text-status-error" role="status">{text.answersNeeded}</span> : null}
                    {handInFailed ? <span className="font-medium text-status-error" role="alert">{text.moveFailed}</span> : null}
                    {(lastPage && !needsAnswers && !handInFailed) ? <span>{text.answersFinal}</span> : null}
                </div>

                {/* Back, and Next or Submit */}
                <div className="flex items-center gap-3!">
                    {(draft.page > 0) ? <StudyButton disabled={hand.isPending} kind="quiet" onClick={() => turnTo(draft.page - 1)}>{text.back}</StudyButton> : null}
                    {lastPage
                        ? <StudyButton disabled={hand.isPending} onClick={onSubmit}>{hand.isPending ? text.working : text.submit}</StudyButton>
                        : <StudyButton onClick={onNext}>{text.next}</StudyButton>}
                </div>
            </div>
        </StudyFrame>
    );
}
