/* The pill on an account's card that says what kind of account it is.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/participants/AccountKindPill`

Each kind's name, icon, and colors come from `accountKinds`, which the Accounts
page's filter chips share, so a kind looks the same in both places.

*/
import type { ReactElement } from "react";

// From this project
import type { AccountKind        } from "./accountKinds";
import      { ACCOUNT_KIND_LOOKS } from "./accountKinds";


// --------------------------------------------------------------------------------
// Account Kind Pill
// --------------------------------------------------------------------------------
// One kind's icon and name on its colors
export function AccountKindPill({kind}: {
    kind : AccountKind;   // The account's kind
}): ReactElement {
    const look = ACCOUNT_KIND_LOOKS[kind];
    const Icon = look.icon;

    return (
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${look.className}`}>
            <Icon aria-hidden="true" size={13} />{look.label}
        </span>
    );
}
