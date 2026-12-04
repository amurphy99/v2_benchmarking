/* One question on its own card: an own-scale rating, a choice, or a box.
--------------------------------------------------------------------------------
`@frontend/src/components/study/QuestionField`

The card has the question's text, its control, and, when its answer was refused
or is still missing, what is wrong. The control follows the item's type:

- `rating` (with a scale of its own): the scale's two end words on either side
  of its points, or under each point when the scale names them all. A rating
  without text is a pair of opposite words, so the card is the scale alone. A
  scale's answer apart from its points ("Didn't notice") is a line under them.
- `choice` and `multi_choice`: one row per option, to pick one or any number.
- `text`: one line, or a box of several lines.
- `number`: a number box, with the item's limits.

Ratings that share their section's scale are drawn together by `RatingGrid`
instead. Layouts change with the form's width, not the window's (the form is a
CSS container). Bootstrap's rules for `label`, `input`, and `textarea` outrank
Tailwind's classes, so display and font size carry the `!` modifier.

*/
import type { ChangeEvent, ReactElement } from "react";
import      { useId, useState           } from "react";

// From this project
import type { AnswerError, QuestionItem, QuestionnaireAnswer, QuestionOption } from "@/api";
import type { FormText                                                       } from "./formText";
import      { answerErrorText                                                } from "./formText";
import type { AnswerHandler, RatingItem, ScalePoint                          } from "./questionnaireAnswers";
import      { ANSWER_MAX_CHARS, pointLabel, scalePoints                      } from "./questionnaireAnswers";

// The items with a list of options, typed words, and a typed number
type ChoiceItem = Extract<QuestionItem, {type: "choice" | "multi_choice"}>;
type TextItem   = Extract<QuestionItem, {type: "text"}>;
type NumberItem = Extract<QuestionItem, {type: "number"}>;

// What every control is given
type ControlProps = {
    answer     : QuestionnaireAnswer | undefined;   // The answer so far (undefined before there is one)
    disabled   : boolean;                           // The form can't be changed right now
    labelledBy : string | undefined;                // Id of the question's text (undefined for a rating without any)
    onAnswer   : AnswerHandler;                     // Reports a new answer, or null once there is none
};

// Boxes for typed words and numbers
const FIELD_BOX_CLASS = "w-full rounded-xl border border-chat-border! bg-chat-stage px-4! py-3! text-lg! text-chat-text placeholder:text-chat-subtext/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-chat-accent disabled:opacity-60";

// Lines a box for a few sentences starts with
const FIELD_LONG_TEXT_ROWS = 4;

// A scale with more points than this keeps its end words over the points, however wide the form is
const FIELD_SIDE_WORDS_MAX_POINTS = 7;


// ================================================================================
// Question Field
// ================================================================================
// The question's text, its control, and what is wrong with its answer
export default function QuestionField({item, answer, error, disabled, text, onAnswer}: {
    item     : QuestionItem;                      // The question
    answer   : QuestionnaireAnswer | undefined;   // Its answer so far (undefined before there is one)
    error    : AnswerError | undefined;           // What is wrong with the answer (undefined: nothing)
    disabled : boolean;                           // The form can't be changed right now
    text     : FormText;                          // The form's own words
    onAnswer : AnswerHandler;                     // Reports a new answer
}): ReactElement {
    // The question's text names its control for screen readers
    // (a rating without text is named by its scale's two end words instead)
    const textId     = useId();
    const labelledBy = (item.text === "") ? undefined : textId;
    const control    = {answer, disabled, labelledBy, onAnswer};

    return (
        <div className={`rounded-2xl border px-5! py-4! ${(error === undefined) ? "border-chat-border! bg-chat-panel" : "border-status-error/50! bg-status-error/5"}`}>
            {/* The question */}
            {(item.text === "") ? null : (
                <div className="mb-3! text-lg font-medium leading-snug text-chat-text" id={textId}>
                    {item.text}{item.required ? null : <span className="text-base font-normal text-chat-subtext"> ({text.optional})</span>}
                </div>
            )}

            {/* Its control */}
            {(item.type === "rating") ? <OwnScaleRating item={item} {...control} />
                : (item.type === "text")   ? <TextBox   item={item} placeholder={text.typeHere} {...control} />
                : (item.type === "number") ? <NumberBox item={item} {...control} />
                :                            <ChoiceList item={item} {...control} />}

            {/* What is wrong with the answer */}
            {(error === undefined) ? null : <div className="mt-2 text-base font-medium text-status-error" role="alert">{answerErrorText(error, text)}</div>}
        </div>
    );
}


// --------------------------------------------------------------------------------
// Rating With Its Own Scale
// --------------------------------------------------------------------------------
// A scale's points between its two end words, or with a name under each point
function OwnScaleRating({item, answer, disabled, labelledBy, onAnswer}: ControlProps & {item: RatingItem}): ReactElement {
    const groupName = useId();
    const {scale}   = item;
    const {apart}   = scale;
    const points    = scalePoints(scale);
    const named     = (scale.labels !== null);

    // A rating without text is named by the two words it runs between
    const groupLabel = (labelledBy === undefined) ? `${scale.low} – ${scale.high}` : undefined;

    // One point's radio button
    const radio = (point: ScalePoint): ReactElement => (
        <input
            aria-label = {pointLabel(scale, point)}
            checked    = {answer === point.number}
            className  = "h-6 w-6 shrink-0 cursor-pointer accent-chat-accent"
            disabled   = {disabled}
            name       = {groupName}
            onChange   = {() => onAnswer(item.id, point.number)}
            type       = "radio"
        />
    );

    // The scale's answer apart from its points: a line of its own under them, behind a rule
    const apartChoice = (apart === null) ? null : (
        <label className="mt-2! flex! min-h-11 cursor-pointer items-center gap-3! border-t border-dashed border-chat-border pt-2!">
            <input
                checked   = {answer === apart.id}
                className = "h-6 w-6 shrink-0 cursor-pointer accent-chat-accent"
                disabled  = {disabled}
                name      = {groupName}
                onChange  = {() => onAnswer(item.id, apart.id)}
                type      = "radio"
            />
            <span className="text-lg leading-tight text-chat-text">{apart.label}</span>
        </label>
    );

    // Every point named: a list on a narrow form, and a row with each name under its point on a wide one
    if (named) {
        return (
            <div aria-label={groupLabel} aria-labelledby={labelledBy} aria-required={item.required} className="flex flex-col" role="radiogroup">
                <div className="flex flex-col @3xl:flex-row">
                    {points.map((point: ScalePoint) => (
                        <label className="flex! min-h-11 cursor-pointer items-center gap-3! @3xl:flex-1 @3xl:flex-col @3xl:gap-1 @3xl:px-1" key={point.number}>
                            {radio(point)}
                            <span aria-hidden="true" className="text-lg leading-tight text-chat-text @3xl:text-center @3xl:text-sm">{point.name}</span>
                        </label>
                    ))}
                </div>
                {apartChoice}
            </div>
        );
    }

    // Only the ends named: the two words over the points, or on either side of them when a wide form has
    // room (a scale of many points never does, and its points share the width so they fit a phone)
    const beside = (scale.points <= FIELD_SIDE_WORDS_MAX_POINTS);
    return (
        <div aria-label={groupLabel} aria-labelledby={labelledBy} aria-required={item.required} className="flex flex-col" role="radiogroup">
            <div className={beside ? "flex flex-col gap-1 @3xl:flex-row @3xl:items-center @3xl:gap-4!" : "flex flex-col gap-1"}>
                <div aria-hidden="true" className={`flex justify-between gap-4! text-base font-medium text-chat-text ${beside ? "@3xl:hidden" : ""}`}>
                    <span>{scale.low}</span>
                    <span className="text-right">{scale.high}</span>
                </div>
                {beside ? <span aria-hidden="true" className="hidden flex-1 text-right text-base font-medium text-chat-text @3xl:block">{scale.low}</span> : null}
                <div className={beside ? "flex justify-between @3xl:w-96 @3xl:shrink-0" : "flex"}>
                    {points.map((point: ScalePoint) => (
                        <label className={`flex! min-h-11 cursor-pointer flex-col items-center justify-center ${beside ? "min-w-9" : "min-w-0 flex-1"}`} key={point.number}>
                            {radio(point)}
                            <span aria-hidden="true" className="text-sm text-chat-subtext">{point.number}</span>
                        </label>
                    ))}
                </div>
                {beside ? <span aria-hidden="true" className="hidden flex-1 text-base font-medium text-chat-text @3xl:block">{scale.high}</span> : null}
            </div>
            {apartChoice}
        </div>
    );
}


// --------------------------------------------------------------------------------
// Choices
// --------------------------------------------------------------------------------
// One row per option: pick one (`choice`), or any number (`multi_choice`)
function ChoiceList({item, answer, disabled, labelledBy, onAnswer}: ControlProps & {item: ChoiceItem}): ReactElement {
    const groupName = useId();
    const multiple  = (item.type === "multi_choice");

    // The options picked so far (one option's id, or a list of them)
    const picked = Array.isArray(answer) ? answer : (typeof answer === "string") ? [answer] : [];

    // Pick one option, or switch one of several on or off
    // (kept in the options' own order; none left means no answer)
    const pick = (optionId: string): void => {
        if (!multiple) { onAnswer(item.id, optionId); return; }
        const kept = item.options.map((option: QuestionOption) => option.id).filter((id: string) => (id === optionId) ? !picked.includes(id) : picked.includes(id));
        onAnswer(item.id, (kept.length === 0) ? null : kept);
    };

    return (
        <div aria-labelledby={labelledBy} aria-required={item.required} className="flex flex-col gap-2" role={multiple ? "group" : "radiogroup"}>
            {item.options.map((option: QuestionOption) => {
                const checked = picked.includes(option.id);
                return (
                    <label className={`flex! min-h-12 cursor-pointer items-center gap-3! rounded-xl border px-4! py-2 ${checked ? "border-chat-accent! bg-chat-accentSoft" : "border-chat-border! bg-chat-stage"}`} key={option.id}>
                        <input
                            checked   = {checked}
                            className = "h-5 w-5 shrink-0 cursor-pointer accent-chat-accent"
                            disabled  = {disabled}
                            name      = {groupName}
                            onChange  = {() => pick(option.id)}
                            type      = {multiple ? "checkbox" : "radio"}
                        />
                        <span className="text-lg leading-snug text-chat-text">{option.label}</span>
                    </label>
                );
            })}
        </div>
    );
}


// --------------------------------------------------------------------------------
// Typed Answers
// --------------------------------------------------------------------------------
// A line for a few words, or a box for a few sentences (blank counts as no answer)
function TextBox({item, answer, disabled, labelledBy, placeholder, onAnswer}: ControlProps & {item: TextItem; placeholder: string}): ReactElement {
    const typed    = (typeof answer === "string") ? answer : "";
    const onChange = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void => onAnswer(item.id, (event.target.value.trim() === "") ? null : event.target.value);

    // What both kinds of box share
    const box = {
        "aria-labelledby" : labelledBy,
        "aria-required"   : item.required,
        className         : FIELD_BOX_CLASS,
        disabled          : disabled,
        maxLength         : ANSWER_MAX_CHARS,
        onChange          : onChange,
        placeholder       : placeholder,
        value             : typed,
    };
    return item.long ? <textarea rows={FIELD_LONG_TEXT_ROWS} {...box} /> : <input type="text" {...box} />;
}

// A number box (what is typed may not be a number yet, so the box keeps its own text)
function NumberBox({item, answer, disabled, labelledBy, onAnswer}: ControlProps & {item: NumberItem}): ReactElement {
    const [typed, setTyped] = useState<string>((typeof answer === "number") ? String(answer) : "");

    // Report the number typed, or no answer while the box is empty or holds something else
    const onChange = (event: ChangeEvent<HTMLInputElement>): void => {
        const next   = event.target.value;
        const number = Number(next);
        setTyped(next);
        onAnswer(item.id, ((next.trim() === "") || Number.isNaN(number)) ? null : number);
    };

    return (
        <input
            aria-labelledby = {labelledBy}
            aria-required   = {item.required}
            className       = {`${FIELD_BOX_CLASS} max-w-48`}
            disabled        = {disabled}
            inputMode       = {item.whole ? "numeric" : "decimal"}
            max             = {item.max ?? undefined}
            min             = {item.min ?? undefined}
            onChange        = {onChange}
            step            = {item.whole ? 1 : "any"}
            type            = "number"
            value           = {typed}
        />
    );
}
