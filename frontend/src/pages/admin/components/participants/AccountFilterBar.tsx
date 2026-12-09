/* Filter chips for the Accounts page: kind of account, and chat language.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/participants/AccountFilterBar`

One row of chips, drawn in the page's header bar. Each chip is one choice with
how many accounts it holds, and the chip that is picked is dark. A group with
fewer than two choices is left out, since there is nothing to narrow. A language
chip carries the same badge as the participant cards, so the row also shows
which color is which language.

*/
import type { ReactElement } from "react";

// From this project
import      { LanguageBadge                                           } from "./LanguageBadge";
import type { AccountFilter, AccountFilterChoice, AccountFilterChoices } from "./accountFilter";
import type { AccountKind                                             } from "./accountKinds";
import      { ACCOUNT_KIND_LOOKS                                      } from "./accountKinds";

// A group's name, to the left of its chips
const GROUP_LABEL_CLASS = "mr-1.5 text-xs font-semibold uppercase tracking-wide text-admin-subtext";

// How many accounts a chip holds, after its name
const CHIP_COUNT_CLASS = "text-xs font-normal opacity-60";

// One chip's look (`!` where Bootstrap's own button styles would win)
function chipClass(picked: boolean): string {
    const base = "inline-flex items-center gap-1.5 rounded-full! border px-3 py-1 text-sm! font-medium cursor-pointer";
    return picked ? `${base} border-admin-text bg-admin-text text-white` : `${base} border-admin-border bg-admin-panel text-admin-text hover:bg-admin-muted`;
}


// --------------------------------------------------------------------------------
// Account Filter Bar
// --------------------------------------------------------------------------------
// A chip per kind of account and per language, each group led by "All"
export function AccountFilterBar({choices, filter, onChange}: {
    choices  : AccountFilterChoices;              // What the page's accounts hold
    filter   : AccountFilter;                     // The filter now
    onChange : (filter: AccountFilter) => void;   // Set the changed filter
}): ReactElement {
    // Every account, for the count on the kinds' "All" chip
    const total = choices.kinds.reduce((sum: number, choice: AccountFilterChoice<AccountKind>) => sum + choice.count, 0);

    return (
        <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
            {/* Kinds of account */}
            {(choices.kinds.length > 1) ? (
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className={GROUP_LABEL_CLASS}>Show</span>
                    <button type="button" aria-pressed={filter.kind === null} className={chipClass(filter.kind === null)} onClick={() => onChange({...filter, kind: null})}>
                        All <span className={CHIP_COUNT_CLASS}>{total}</span>
                    </button>
                    {choices.kinds.map(({value, count}: AccountFilterChoice<AccountKind>) => {
                        const look = ACCOUNT_KIND_LOOKS[value];
                        const Icon = look.icon;
                        return (
                            <button key={value} type="button" aria-pressed={filter.kind === value} className={chipClass(filter.kind === value)} onClick={() => onChange({...filter, kind: value})}>
                                <Icon aria-hidden="true" size={14} />{look.plural} <span className={CHIP_COUNT_CLASS}>{count}</span>
                            </button>
                        );
                    })}
                </div>
            ) : null}

            {/* Chat languages */}
            {(choices.languages.length > 1) ? (
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className={GROUP_LABEL_CLASS}>Language</span>
                    <button type="button" aria-pressed={filter.language === null} className={chipClass(filter.language === null)} onClick={() => onChange({...filter, language: null})}>
                        All
                    </button>
                    {choices.languages.map(({value, count}: AccountFilterChoice<string>) => (
                        <button key={value} type="button" aria-pressed={filter.language === value} className={chipClass(filter.language === value)} onClick={() => onChange({...filter, language: value})}>
                            <LanguageBadge code={value} /> <span className={CHIP_COUNT_CLASS}>{count}</span>
                        </button>
                    ))}
                </div>
            ) : null}
        </div>
    );
}
