/* The Study Materials page's list of files: questionnaires, or info pages.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/LibraryList`

Lists one kind of library file, for the page's tab of that kind. Each entry
shows its kind's icon in its color (the one a protocol's timeline draws it
with), the file's English heading, and its id (the name a protocol refers to it
by), and flags a file that is missing a translation. Picking one shows it in the
preview beside the list. Questionnaires are grouped by when in a session each is
meant for, and text pages by what each is: instructions, or a break.

Bootstrap's rules for paragraphs outrank Tailwind's classes, so a group's empty
note carries the `!` modifier on its margins.

*/
import type { ReactElement, ReactNode } from "react";

// From this project
import type { LibraryQuestionnaire, LibraryTextPage, QuestionnaireKind, StudyLibrary, TextPageKind } from "@/api";
import      { Pill                                                                                 } from "../../components/ui/Pill";
import      { LIBRARY_SOURCE_LANGUAGE, QUESTIONNAIRE_KIND_LABELS, QUESTIONNAIRE_KINDS              } from "../libraryLabels";
import      { TEXT_PAGE_GROUP_LABELS, TEXT_PAGE_KINDS                                              } from "../libraryLabels";
import type { StepLook                                                                             } from "../stepLooks";
import      { QUESTIONNAIRE_LOOK, TEXT_PAGE_LOOKS                                                  } from "../stepLooks";
import      { MaterialsEntry                                                                       } from "./MaterialsEntry";

// Which file the page is previewing: a questionnaire or a text page, by its id
export type LibraryPick = {kind: "questionnaire" | "text_page"; id: string};

// What a group says when the library has no file of its kind
const LIBRARY_EMPTY_GROUP = "None yet.";


// ================================================================================
// Library List
// ================================================================================
// One kind of file, grouped, each entry a button
export function LibraryList({library, kind, picked, onPick}: {
    library : StudyLibrary;                  // Every file, in each language it has
    kind    : LibraryPick["kind"];           // The kind of file to list
    picked  : LibraryPick | null;            // The entry being previewed (null when its kind has no file)
    onPick  : (pick: LibraryPick) => void;   // Preview another entry
}): ReactElement {
    // One entry's button: marked when previewed, and flagged when a translation is missing
    const entry = (file: LibraryQuestionnaire | LibraryTextPage, look: StepLook): ReactElement => {
        const missing = library.languages.length - Object.keys(file.translations).length;
        return (
            <MaterialsEntry
                current = {(picked?.kind === kind) && (picked.id === file.id)}
                id      = {file.id}
                key     = {file.id}
                look    = {look}
                onPick  = {() => onPick({kind, id: file.id})}
                title   = {file.translations[LIBRARY_SOURCE_LANGUAGE].title}
            >
                {(missing > 0) ? <Pill variant="severity-moderate" value={`Missing ${missing} translation${(missing === 1) ? "" : "s"}`} /> : null}
            </MaterialsEntry>
        );
    };

    // A group's entries, or its note that there are none
    const entries = (found: ReactElement[]): ReactNode => (found.length === 0) ? <p className="m-0! text-sm text-admin-subtext">{LIBRARY_EMPTY_GROUP}</p> : found;

    return (
        <div className="flex flex-col gap-5">
            {/* Questionnaires, by when in a session each is meant for */}
            {(kind === "questionnaire") ? QUESTIONNAIRE_KINDS.map((group: QuestionnaireKind) => (
                <ListGroup key={group} title={`${QUESTIONNAIRE_KIND_LABELS[group]} questionnaires`}>
                    {entries(library.questionnaires.filter((file: LibraryQuestionnaire) => file.kind === group).map((file: LibraryQuestionnaire) => entry(file, QUESTIONNAIRE_LOOK)))}
                </ListGroup>
            )) : null}

            {/* Text pages, by what each is */}
            {(kind === "text_page") ? TEXT_PAGE_KINDS.map((group: TextPageKind) => (
                <ListGroup key={group} title={TEXT_PAGE_GROUP_LABELS[group]}>
                    {entries(library.text_pages.filter((file: LibraryTextPage) => file.kind === group).map((file: LibraryTextPage) => entry(file, TEXT_PAGE_LOOKS[group])))}
                </ListGroup>
            )) : null}
        </div>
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
