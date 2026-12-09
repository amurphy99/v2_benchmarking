/* The Study Materials page's list: every questionnaire and text page, by kind.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/LibraryList`

Each entry shows its kind's icon in its color (the one a protocol's timeline
draws it with), the file's English heading, and its id (the name a protocol
refers to it by), and flags a file that is missing a translation. Picking one
shows it in the preview beside the list. Questionnaires are grouped by when in
a session each is meant for, and text pages by what each is: instructions, or a
break.

Bootstrap's rules for buttons, borders, and paragraphs outrank Tailwind's
classes, so an entry's corners, border color, and margins carry the `!`
modifier.

*/
import type { ReactElement, ReactNode } from "react";

// From this project
import type { LibraryQuestionnaire, LibraryTextPage, QuestionnaireKind, StudyLibrary, TextPageKind } from "@/api";
import      { Pill                                                                                 } from "../../components/ui/Pill";
import      { LIBRARY_SOURCE_LANGUAGE, QUESTIONNAIRE_KIND_LABELS, QUESTIONNAIRE_KINDS              } from "../libraryLabels";
import      { TEXT_PAGE_GROUP_LABELS, TEXT_PAGE_KINDS                                              } from "../libraryLabels";
import type { StepLook                                                                             } from "../stepLooks";
import      { QUESTIONNAIRE_LOOK, TEXT_PAGE_LOOKS                                                  } from "../stepLooks";
import      { StepTile                                                                             } from "./StepTile";

// Which file the page is previewing: a questionnaire or a text page, by its id
export type LibraryPick = {kind: "questionnaire" | "text_page"; id: string};

// What a group says when the library has no file of its kind
const LIBRARY_EMPTY_GROUP = "None yet.";


// ================================================================================
// Library List
// ================================================================================
// Questionnaires grouped by kind, then text pages grouped by kind, each entry a button
export function LibraryList({library, picked, onPick}: {
    library : StudyLibrary;                  // Every file, in each language it has
    picked  : LibraryPick | null;            // The entry being previewed (null before there is one)
    onPick  : (pick: LibraryPick) => void;   // Preview another entry
}): ReactElement {
    // One entry's button, marked when it is the one being previewed
    const entry = (kind: LibraryPick["kind"], file: LibraryQuestionnaire | LibraryTextPage, look: StepLook): ReactElement => {
        const current = (picked?.kind === kind) && (picked.id === file.id);
        const missing = library.languages.length - Object.keys(file.translations).length;
        return (
            <button
                aria-current = {current}
                className    = {`flex w-full items-center gap-3 rounded-lg! border px-3 py-2 text-left ${current ? "border-admin-accent! bg-admin-accentSoft" : "border-admin-border! bg-admin-panel hover:bg-admin-muted2"}`}
                key          = {file.id}
                onClick      = {() => onPick({kind, id: file.id})}
                type         = "button"
            >
                {/* Its kind's icon, as a protocol's timeline draws it */}
                <StepTile look={look} />
                <span className="flex min-w-0 flex-col items-start gap-1">
                    <span className="text-sm font-semibold text-admin-text">{file.translations[LIBRARY_SOURCE_LANGUAGE].title}</span>
                    <span className="font-mono text-xs text-admin-subtext">{file.id}</span>
                    {(missing > 0) ? <Pill variant="severity-moderate" value={`Missing ${missing} translation${(missing === 1) ? "" : "s"}`} /> : null}
                </span>
            </button>
        );
    };

    // A group's entries, or its note that there are none
    const entries = (found: ReactElement[]): ReactNode => (found.length === 0) ? <p className="m-0! text-sm text-admin-subtext">{LIBRARY_EMPTY_GROUP}</p> : found;

    return (
        <nav aria-label="Study materials" className="flex flex-col gap-5">
            {/* Questionnaires, by when in a session each is meant for */}
            {QUESTIONNAIRE_KINDS.map((kind: QuestionnaireKind) => (
                <ListGroup key={kind} title={`${QUESTIONNAIRE_KIND_LABELS[kind]} questionnaires`}>
                    {entries(library.questionnaires.filter((file: LibraryQuestionnaire) => file.kind === kind).map((file: LibraryQuestionnaire) => entry("questionnaire", file, QUESTIONNAIRE_LOOK)))}
                </ListGroup>
            ))}

            {/* Text pages, by what each is */}
            {TEXT_PAGE_KINDS.map((kind: TextPageKind) => (
                <ListGroup key={kind} title={TEXT_PAGE_GROUP_LABELS[kind]}>
                    {entries(library.text_pages.filter((file: LibraryTextPage) => file.kind === kind).map((file: LibraryTextPage) => entry("text_page", file, TEXT_PAGE_LOOKS[kind])))}
                </ListGroup>
            ))}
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
