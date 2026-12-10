/* The language buttons over a Study Materials preview, one per language.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/PreviewLanguages`

One button per content language, English first, the one being previewed marked.
A language the previewed item has no translation in can't be picked, and says
why when pointed at. The file previews and the speech task previews share it.

Bootstrap's rules for buttons and borders outrank Tailwind's classes, so a
button's corners, border color, and text size carry the `!` modifier.

*/
import type { ReactElement } from "react";

// From this project
import type { ContentLanguage     } from "@/api";
import      { contentLanguageName } from "../libraryLabels";

// A row of buttons where one is picked
export const PREVIEW_CHOICE_CLASS = "rounded-md! border px-3 py-1 text-sm! font-medium disabled:cursor-not-allowed disabled:opacity-40";

// How a picked and an unpicked button of such a row look
export const PREVIEW_PICKED_CLASS   = "border-admin-accent! bg-admin-accentSoft text-admin-accent2";
export const PREVIEW_UNPICKED_CLASS = "border-admin-border! bg-admin-panel text-admin-text hover:bg-admin-muted";


// --------------------------------------------------------------------------------
// Preview Languages
// --------------------------------------------------------------------------------
// A button per content language, the previewed one marked and the missing ones disabled
export function PreviewLanguages({languages, available, shown, onPick}: {
    languages : ContentLanguage[];                     // Every content language, English first
    available : string[];                              // The ones the previewed item has
    shown     : string;                                // The one being previewed
    onPick    : (language: ContentLanguage) => void;   // Preview another
}): ReactElement {
    return (
        <div aria-label="Preview language" className="flex items-center gap-1" role="group">
            {languages.map((content: ContentLanguage) => (
                <button
                    aria-pressed = {content === shown}
                    className    = {`${PREVIEW_CHOICE_CLASS} ${(content === shown) ? PREVIEW_PICKED_CLASS : PREVIEW_UNPICKED_CLASS}`}
                    disabled     = {!available.includes(content)}
                    key          = {content}
                    onClick      = {() => onPick(content)}
                    title        = {available.includes(content) ? undefined : "There is no translation in this language yet"}
                    type         = "button"
                >
                    {contentLanguageName(content)}
                </button>
            ))}
        </div>
    );
}
