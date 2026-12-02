/* The Library page's list: every questionnaire, by kind, and every screen.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/LibraryList`

Each entry shows the file's English heading and its id (the name a protocol
refers to it by), and flags a file that is missing a translation. Picking one
shows it in the preview beside the list.

Bootstrap's rules for buttons, borders, and paragraphs outrank Tailwind's
classes, so an entry's corners, border color, and margins carry the `!` modifier.

*/
import type { ReactElement, ReactNode } from "react";

// From this project
import type { LibraryQuestionnaire, LibraryScreen, QuestionnaireKind, StudyLibrary } from "@/api";
import      { Pill                                                                 } from "../../components/ui/Pill";
import      { QUESTIONNAIRE_KIND_LABELS, QUESTIONNAIRE_KINDS                       } from "../libraryLabels";

// Which file the page is previewing: a questionnaire or a screen, by its id
export type LibraryPick = {kind: "questionnaire" | "screen"; id: string};

// The content language every file has (`SOURCE_CONTENT` in the backend's `harnesses/languages.py`)
export const LIBRARY_SOURCE_LANGUAGE = "en";


// ================================================================================
// Library List
// ================================================================================
// Questionnaires grouped by kind, then screens, each entry a button
export function LibraryList({library, picked, onPick}: {
    library : StudyLibrary;                  // Every file, in each language it has
    picked  : LibraryPick | null;            // The entry being previewed (null before there is one)
    onPick  : (pick: LibraryPick) => void;   // Preview another entry
}): ReactElement {
    // One entry's button, marked when it is the one being previewed
    const entry = (kind: LibraryPick["kind"], file: LibraryQuestionnaire | LibraryScreen): ReactElement => {
        const current = (picked?.kind === kind) && (picked.id === file.id);
        const missing = library.languages.length - Object.keys(file.translations).length;
        return (
            <button
                aria-current = {current}
                className    = {`flex w-full flex-col items-start gap-1 rounded-lg! border px-3 py-2 text-left ${current ? "border-admin-accent! bg-admin-accentSoft" : "border-admin-border! bg-admin-panel hover:bg-admin-muted2"}`}
                key          = {file.id}
                onClick      = {() => onPick({kind, id: file.id})}
                type         = "button"
            >
                <span className="text-sm font-semibold text-admin-text">{file.translations[LIBRARY_SOURCE_LANGUAGE].title}</span>
                <span className="font-mono text-xs text-admin-subtext">{file.id}</span>
                {(missing > 0) ? <Pill variant="severity-moderate" value={`Missing ${missing} translation${(missing === 1) ? "" : "s"}`} /> : null}
            </button>
        );
    };

    return (
        <nav aria-label="Library files" className="flex flex-col gap-5">
            {/* Questionnaires, by when in a session each is meant for */}
            {QUESTIONNAIRE_KINDS.map((kind: QuestionnaireKind) => {
                const files = library.questionnaires.filter((file: LibraryQuestionnaire) => file.kind === kind);
                return (
                    <ListGroup key={kind} title={`${QUESTIONNAIRE_KIND_LABELS[kind]} questionnaires`}>
                        {(files.length === 0) ? <p className="m-0! text-sm text-admin-subtext">None yet.</p> : files.map((file: LibraryQuestionnaire) => entry("questionnaire", file))}
                    </ListGroup>
                );
            })}

            {/* Screens */}
            <ListGroup title="Screens">
                {(library.screens.length === 0) ? <p className="m-0! text-sm text-admin-subtext">None yet.</p> : library.screens.map((file: LibraryScreen) => entry("screen", file))}
            </ListGroup>
        </nav>
    );
}


// One titled group of entries
function ListGroup({title, children}: {title: string; children: ReactNode}): ReactElement {
    return (
        <section className="flex flex-col gap-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-admin-subtext">{title}</div>
            {children}
        </section>
    );
}
