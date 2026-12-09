/* Which accounts the Accounts page shows: one kind, one language, or both.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/participants/accountFilter`

The page's filter narrows its cards by kind of account (`accountKinds`) and by
chat language. A language is matched by its language code, so US and UK English
are one choice. Caregivers and researchers have no chat language, so picking a
language leaves them out.

The filter offers only what the page's accounts hold, with how many accounts
each choice has. That is how it differs by who is looking: staff get every kind,
and a caregiver or a researcher only the kinds among their own participants.

*/
import type { AdminCaregiver, AdminProfile, LanguageChoice } from "@/api";
import      { LANGUAGE_CHOICES                             } from "@/api";
import      { languageCode                                 } from "./LanguageBadge";
import type { AccountKind                                  } from "./accountKinds";
import      { ACCOUNT_KINDS, caregiverKind, profileKind    } from "./accountKinds";

// What an account must be to show (null matches any)
export type AccountFilter = {
    kind     : AccountKind | null;   // The one kind of account
    language : string | null;        // The one language code ("de")
};

// A filter that matches every account
export const ACCOUNT_FILTER_ANY: AccountFilter = {kind: null, language: null};

// One choice in the filter, and how many accounts it holds
export type AccountFilterChoice<T> = {value: T; count: number};

// Every choice the filter offers
export type AccountFilterChoices = {
    kinds     : AccountFilterChoice<AccountKind>[];   // In `ACCOUNT_KINDS` order
    languages : AccountFilterChoice<string>[];        // Language codes, in `LANGUAGE_CHOICES` order
};


// --------------------------------------------------------------------------------
// Matching
// --------------------------------------------------------------------------------
// Whether a participant matches the filter
export function matchesProfile(profile: AdminProfile, filter: AccountFilter): boolean {
    const kindFits     = (filter.kind     === null) || (filter.kind     === profileKind(profile));
    const languageFits = (filter.language === null) || (filter.language === languageCode(profile.language));
    return kindFits && languageFits;
}

// Whether a caregiver or researcher matches the filter (neither has a chat language)
export function matchesCaregiver(caregiver: AdminCaregiver, filter: AccountFilter): boolean {
    return (filter.language === null) && ((filter.kind === null) || (filter.kind === caregiverKind(caregiver)));
}


// --------------------------------------------------------------------------------
// Choices
// --------------------------------------------------------------------------------
// The values in `order` that `found` holds, each with how many times
function countChoices<T>(order: readonly T[], found: T[]): AccountFilterChoice<T>[] {
    return order
        .map((value: T): AccountFilterChoice<T> => ({value, count: found.filter((each: T) => each === value).length}))
        .filter((choice: AccountFilterChoice<T>) => choice.count > 0);
}

// The kinds and languages among the page's accounts
export function accountFilterChoices(participants: AdminProfile[], caregivers: AdminCaregiver[]): AccountFilterChoices {
    const codes = [...new Set(LANGUAGE_CHOICES.map((language: LanguageChoice) => languageCode(language)))];
    return {
        kinds     : countChoices(ACCOUNT_KINDS, [...participants.map(profileKind), ...caregivers.map(caregiverKind)]),
        languages : countChoices(codes,         participants.map((profile: AdminProfile) => languageCode(profile.language))),
    };
}
