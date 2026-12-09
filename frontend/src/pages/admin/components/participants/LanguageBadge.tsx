/* The short colored badge that names a chat language.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/participants/LanguageBadge`

A language is drawn as two letters on a solid color, so a page of participant
cards can be scanned for one language. The study's three languages each have a
color, and every other language is gray. The letters are the language code,
except Greek, which shows its country code (GR): that is what the study accounts'
usernames use. Hovering the badge gives the language's name.

*/
import type { ReactElement } from "react";

// From this project
import type { LanguageChoice } from "@/api";
import      { LANGUAGE_NAMES } from "./ParticipantSettingsFields";

// Badge colors for the study's languages, by language code
const LANGUAGE_BADGE_COLORS: Record<string, string> = {
    en : "bg-blue-600 text-white",
    de : "bg-amber-400 text-stone-900",
    el : "bg-emerald-600 text-white",
};

// Badge colors for every other language
const LANGUAGE_BADGE_OTHER_COLORS = "bg-slate-600 text-white";

// Languages whose badge shows other letters than their language code
const LANGUAGE_BADGE_LETTERS: Record<string, string> = {
    el : "GR",
};


// --------------------------------------------------------------------------------
// Language Badge
// --------------------------------------------------------------------------------
// A chat language's language code ("de" for "de-DE"), which is what a badge is drawn from
export function languageCode(language: LanguageChoice): string {
    return language.split("-")[0];
}

// One language's letters on its color
export function LanguageBadge({code}: {
    code : string;   // Language code ("de")
}): ReactElement {
    // A language outside the study has no color or letters of its own
    const colors  = LANGUAGE_BADGE_COLORS[code]  ?? LANGUAGE_BADGE_OTHER_COLORS;
    const letters = LANGUAGE_BADGE_LETTERS[code] ?? code.toUpperCase();

    return (
        <span title={LANGUAGE_NAMES.of(code)} className={`inline-flex h-6 items-center justify-center rounded-md px-2 text-xs font-bold tracking-wide ${colors}`}>
            {letters}
        </span>
    );
}
