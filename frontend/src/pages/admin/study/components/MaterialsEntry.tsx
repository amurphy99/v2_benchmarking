/* One entry in the Study Materials page's list: a file, or a task's variant.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/MaterialsEntry`

Shows the entry's icon in its color (the one a protocol's timeline draws it
with), its name, and its id, which is the name a protocol refers to it by. The
entry being previewed is filled in the accent color. Anything passed inside it
sits under the id, such as a file's missing-translation flag.

Bootstrap's rules for buttons and borders outrank Tailwind's classes, so an
entry's corners and border color carry the `!` modifier.

*/
import type { ReactElement, ReactNode } from "react";

// From this project
import type { StepLook } from "../stepLooks";
import      { StepTile } from "./StepTile";


// --------------------------------------------------------------------------------
// Materials Entry
// --------------------------------------------------------------------------------
// A button with the entry's icon, name, and id, marked when it is the one being previewed
export function MaterialsEntry({look, title, id, current, onPick, children}: {
    look      : StepLook;                // Its icon and colors
    title     : string;                  // Its name
    id        : string;                  // The name a protocol refers to it by
    current   : boolean;                 // It is the one being previewed
    onPick    : () => void;              // Preview it
    children? : ReactNode | undefined;   // Shown under the id
}): ReactElement {
    return (
        <button
            aria-current = {current}
            className    = {`flex w-full items-center gap-3 rounded-lg! border px-3 py-2 text-left ${current ? "border-admin-accent! bg-admin-accentSoft" : "border-admin-border! bg-admin-panel hover:bg-admin-muted2"}`}
            onClick      = {onPick}
            type         = "button"
        >
            <StepTile look={look} />
            <span className="flex min-w-0 flex-col items-start gap-1">
                <span className="text-sm font-semibold text-admin-text">{title}</span>
                <span className="font-mono text-xs text-admin-subtext">{id}</span>
                {children}
            </span>
        </button>
    );
}
