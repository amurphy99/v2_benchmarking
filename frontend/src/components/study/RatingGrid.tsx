/* A run of statements rated on one shared scale, drawn as a grid.
--------------------------------------------------------------------------------
`@frontend/src/components/study/RatingGrid`

On a wide form the scale's words sit once above the columns, and each statement
has a row of points beside it. On a narrow one each statement comes first with
its points under it: across the width with the end words beneath, or, for a
scale that names every point, as a list with each point's name beside it.

A scale's answer apart from its points ("Didn't notice") is one more column on
a wide form, set off from the points by a rule, and on a narrow one a line of
its own under them.

"Wide" is measured against the form, not the window (the form is a CSS
container), so the grid follows the space it is given: the whole page for a
participant, or the preview pane on the researchers' Study Materials page.
Each statement has one set of inputs, and only their layout changes.

Bootstrap's `label` rule outranks Tailwind's `flex`, so it carries the `!`
modifier here, as the spacing classes Bootstrap also defines do.

*/
import type { ReactElement } from "react";
import      { useId        } from "react";

// From this project
import type { AnswerError, QuestionnaireAnswer, QuestionnaireAnswers } from "@/api";
import type { FormText                                               } from "./formText";
import      { answerErrorText                                        } from "./formText";
import type { AnswerHandler, RatingItem, ScalePoint                  } from "./questionnaireAnswers";
import      { pointLabel, scalePoints                                } from "./questionnaireAnswers";

// A scale with more points than this draws them closer together on a wide form
const GRID_MANY_POINTS = 7;

// Each point's column width on a wide form, so the header lines up with every row
// (a scale that names every point needs room for the words, and one of many points keeps them close)
const GRID_CELL = {named: "@4xl:w-24", many: "@4xl:w-11", few: "@4xl:w-14"};

// The column of a scale's answer apart from its points: beside them on a wide form, behind a rule
const GRID_APART_COLUMN = "ml-3! w-24 border-l border-chat-border pl-3!";

// That answer in a statement's row: a line under the points (narrow form), or that column (wide)
const GRID_APART_CHOICE = "mt-2! gap-3! border-t border-dashed border-chat-border pt-2! @4xl:mt-0! @4xl:ml-3! @4xl:w-24 @4xl:justify-center @4xl:border-t-0 @4xl:border-l @4xl:border-solid @4xl:pl-3! @4xl:pt-0!";


// ================================================================================
// Rating Grid
// ================================================================================
// The scale's words once (on a wide form), then one row per statement
export default function RatingGrid({items, answers, errors, disabled, text, onAnswer}: {
    items    : RatingItem[];                   // Ratings next to each other that share their section's scale (at least one)
    answers  : QuestionnaireAnswers;           // The form's answers so far
    errors   : Record<string, AnswerError>;    // What is wrong with an answer, by item id
    disabled : boolean;                        // The form can't be changed right now
    text     : FormText;                       // The form's own words
    onAnswer : AnswerHandler;                  // Reports a point picked
}): ReactElement {
    // Every item here has the same scale: its section's
    const {scale} = items[0];
    const {apart} = scale;
    const points  = scalePoints(scale);
    const named   = (scale.labels !== null);
    const cell    = named ? GRID_CELL.named : (scale.points > GRID_MANY_POINTS) ? GRID_CELL.many : GRID_CELL.few;

    return (
        <div className="overflow-hidden rounded-2xl border border-chat-border! bg-chat-panel">
            {/* Wide form: the scale's words, once, over the columns */}
            <div aria-hidden="true" className="hidden items-end gap-x-6 border-b border-chat-border bg-chat-stage px-5! py-3! @4xl:grid @4xl:grid-cols-[minmax(0,1fr)_auto]">
                <span />
                <div className="flex items-end">
                    <div className="flex flex-col gap-1">
                        {named ? null : (
                            <div className="flex justify-between gap-4! text-sm font-semibold text-chat-text">
                                <span>{scale.low}</span>
                                <span>{scale.high}</span>
                            </div>
                        )}
                        <div className="flex">
                            {points.map((point: ScalePoint) => (
                                <span key={point.number} className={`${cell} px-1 text-center text-sm leading-tight ${named ? "font-semibold text-chat-text" : "text-chat-subtext"}`}>
                                    {named ? point.name : point.number}
                                </span>
                            ))}
                        </div>
                    </div>
                    {(apart === null) ? null : <span className={`${GRID_APART_COLUMN} text-center text-sm font-semibold leading-tight text-chat-text`}>{apart.label}</span>}
                </div>
            </div>

            {/* One row per statement */}
            {items.map((item: RatingItem) => (
                <RatingRow
                    answer   = {answers[item.id]}
                    cell     = {cell}
                    disabled = {disabled}
                    error    = {errors[item.id]}
                    item     = {item}
                    key      = {item.id}
                    onAnswer = {onAnswer}
                    points   = {points}
                    text     = {text}
                />
            ))}
        </div>
    );
}


// --------------------------------------------------------------------------------
// Rating Row
// --------------------------------------------------------------------------------
// One statement and its points
function RatingRow({item, points, cell, answer, error, disabled, text, onAnswer}: {
    item     : RatingItem;                        // The statement and its scale
    points   : ScalePoint[];                      // The scale's points, in order
    cell     : string;                            // Each point's column width on a wide form
    answer   : QuestionnaireAnswer | undefined;   // The point picked (undefined before one is)
    error    : AnswerError | undefined;           // What is wrong with the answer (undefined: nothing)
    disabled : boolean;                           // The form can't be changed right now
    text     : FormText;                          // The form's own words
    onAnswer : AnswerHandler;                     // Reports a point picked
}): ReactElement {
    const statementId = useId();
    const groupName   = useId();
    const {scale}     = item;
    const {apart}     = scale;
    const named       = (scale.labels !== null);

    // Named points stack as a list on a narrow form; numbered ones spread across it
    // (many of them share its width instead, so they fit a phone)
    const many         = (scale.points > GRID_MANY_POINTS);
    const pointsLayout = named ? "flex flex-col @4xl:flex-row"             : "flex justify-between @4xl:justify-start";
    const pointLayout  = named ? "items-center gap-3! @4xl:justify-center" : `flex-col items-center justify-center ${many ? "min-w-0 flex-1 @4xl:flex-none" : "min-w-9"}`;

    return (
        <div className={`border-b border-chat-border px-5! py-4! last:border-b-0 @4xl:grid @4xl:grid-cols-[minmax(0,1fr)_auto] @4xl:items-center @4xl:gap-x-6 ${(error === undefined) ? "" : "bg-status-error/5"}`}>
            {/* The statement, and what is wrong with its answer */}
            <div>
                <div className="text-lg leading-snug text-chat-text" id={statementId}>
                    {item.text}{item.required ? null : <span className="text-base text-chat-subtext"> ({text.optional})</span>}
                </div>
                {(error === undefined) ? null : <div className="mt-1 text-base font-medium text-status-error" role="alert">{answerErrorText(error, text)}</div>}
            </div>

            {/* Its answers: the points, then the scale's answer apart from them when it has one */}
            <div aria-labelledby={statementId} aria-required={item.required} className="mt-3! flex flex-col @4xl:mt-0! @4xl:flex-row @4xl:items-center" role="radiogroup">
                <div className={pointsLayout}>
                    {points.map((point: ScalePoint) => (
                        <label className={`flex! min-h-11 cursor-pointer ${pointLayout} ${cell}`} key={point.number}>
                            <input
                                aria-label = {pointLabel(scale, point)}
                                checked    = {answer === point.number}
                                className  = "h-6 w-6 shrink-0 cursor-pointer accent-chat-accent"
                                disabled   = {disabled}
                                name       = {groupName}
                                onChange   = {() => onAnswer(item.id, point.number)}
                                type       = "radio"
                            />
                            <span aria-hidden="true" className={`@4xl:hidden ${named ? "text-lg text-chat-text" : "text-sm text-chat-subtext"}`}>{named ? point.name : point.number}</span>
                        </label>
                    ))}
                </div>

                {/* Narrow form: the words at the scale's two ends, under its points */}
                {named ? null : (
                    <div aria-hidden="true" className="flex justify-between gap-4! text-sm font-medium text-chat-subtext @4xl:hidden">
                        <span>{scale.low}</span>
                        <span className="text-right">{scale.high}</span>
                    </div>
                )}

                {/* The answer apart from the points (its words show beside it on a narrow form only) */}
                {(apart === null) ? null : (
                    <label className={`flex! min-h-11 cursor-pointer items-center ${GRID_APART_CHOICE}`}>
                        <input
                            aria-label = {apart.label}
                            checked    = {answer === apart.id}
                            className  = "h-6 w-6 shrink-0 cursor-pointer accent-chat-accent"
                            disabled   = {disabled}
                            name       = {groupName}
                            onChange   = {() => onAnswer(item.id, apart.id)}
                            type       = "radio"
                        />
                        <span aria-hidden="true" className="text-lg text-chat-text @4xl:hidden">{apart.label}</span>
                    </label>
                )}
            </div>
        </div>
    );
}
