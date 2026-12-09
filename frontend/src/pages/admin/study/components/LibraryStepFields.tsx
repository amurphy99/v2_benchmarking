/* A questionnaire or text page step's settings on the protocol designer.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/LibraryStepFields`

One dropdown picks which file from the library the step shows: a questionnaire
(grouped by when in a session each is meant for) or a text page (grouped into
instructions and breaks). Under it sits the file's own note for researchers,
and a link that opens the Study Materials page in a new tab to preview it (so
the designer keeps its unsaved changes). A step whose file is no longer in the
library says so, and the protocol can't be saved until another one is picked.

*/
import type { ChangeEvent, ReactElement } from "react";

// From this project
import type { LibraryQuestionnaire, LibraryTextPage, QuestionnaireKind, QuestionnaireStep } from "@/api";
import type { StudyLibrary, TextPageKind, TextPageStep                                    } from "@/api";
import      { LIBRARY_SOURCE_LANGUAGE, QUESTIONNAIRE_KIND_LABELS, QUESTIONNAIRE_KINDS     } from "../libraryLabels";
import      { TEXT_PAGE_GROUP_LABELS, TEXT_PAGE_KINDS                                     } from "../libraryLabels";
import      { STEP_FIELD_CLASS, StepSetting                                               } from "./StepSetting";

// One file as the dropdown offers it, with its note for researchers
type LibraryChoice = {id: string; title: string; description: string};


// The dropdown's choices for some files of one kind
function choices(files: (LibraryQuestionnaire | LibraryTextPage)[]): LibraryChoice[] {
    return files.map((file: LibraryQuestionnaire | LibraryTextPage): LibraryChoice => {
        const english = file.translations[LIBRARY_SOURCE_LANGUAGE];
        return {id: file.id, title: english.title, description: english.description};
    });
}


// ================================================================================
// Library Step Fields
// ================================================================================
// The dropdown, then the picked file's note and a link to preview it
export function LibraryStepFields({step, library, disabled, onChange}: {
    step     : QuestionnaireStep | TextPageStep;                     // The step being set up
    library  : StudyLibrary;                                         // Every questionnaire and text page there is
    disabled : boolean;                                              // The protocol can't be changed right now
    onChange : (step: QuestionnaireStep | TextPageStep) => void;     // Replace the step with another file picked
}): ReactElement {
    // The file the step names, and every file it could name instead
    const pickedId = (step.kind === "questionnaire") ? step.questionnaire : step.text_page;
    const offered  = choices((step.kind === "questionnaire") ? library.questionnaires : library.text_pages);
    const picked   = offered.filter((choice: LibraryChoice) => choice.id === pickedId);

    // Name another file of the step's own kind
    const pick = (event: ChangeEvent<HTMLSelectElement>): void => {
        if (step.kind === "questionnaire") onChange({...step, questionnaire: event.target.value});
        else                               onChange({...step, text_page:     event.target.value});
    };

    // One file's option
    const option = (choice: LibraryChoice): ReactElement => <option key={choice.id} value={choice.id}>{choice.title} ({choice.id})</option>;

    return (
        <div className="flex flex-col gap-3">
            <StepSetting
                hint   = {(step.kind === "questionnaire") ? "Which questionnaire the participant fills in." : "Which page the participant reads: instructions, or a break."}
                label  = {(step.kind === "questionnaire") ? "Questionnaire" : "Page to show"}
                layout = "below"
            >
                <select className={STEP_FIELD_CLASS} disabled={disabled} onChange={pick} value={pickedId}>
                    {/* A file the library no longer has stays listed, so the step shows what it names */}
                    {(picked.length === 0) ? <option disabled value={pickedId}>Not in the study materials: {pickedId}</option> : null}

                    {/* The files, under a heading for each kind */}
                    {(step.kind === "questionnaire") ? QUESTIONNAIRE_KINDS.map((kind: QuestionnaireKind) => (
                        <optgroup key={kind} label={QUESTIONNAIRE_KIND_LABELS[kind]}>
                            {choices(library.questionnaires.filter((file: LibraryQuestionnaire) => file.kind === kind)).map(option)}
                        </optgroup>
                    )) : TEXT_PAGE_KINDS.map((kind: TextPageKind) => (
                        <optgroup key={kind} label={TEXT_PAGE_GROUP_LABELS[kind]}>
                            {choices(library.text_pages.filter((file: LibraryTextPage) => file.kind === kind)).map(option)}
                        </optgroup>
                    ))}
                </select>
            </StepSetting>

            {/* The picked file's note, and where to see it as a participant does */}
            {picked.map((choice: LibraryChoice) => (
                <p className="m-0! text-xs text-admin-subtext" key={choice.id}>
                    {choice.description}{" "}
                    <a className="font-medium text-admin-accent2! underline" href="/admin/study/library" rel="noreferrer" target="_blank">Preview it in Study Materials</a>
                </p>
            ))}
        </div>
    );
}
