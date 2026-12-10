/* Study Materials: every questionnaire, speech task, and info page, previewed.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/AdminStudyLibrary`

Everything a protocol's steps can use, in three groups picked from a tab bar
over the list: questionnaires, speech tasks, and info pages (instructions and
breaks). Picking an entry previews it beside the list, in each language it has.

Questionnaires and info pages are JSON files in
`backend/chat_app/services/study/` (the formats are in that folder's README),
previewed the way a participant sees them. A speech task's variants (a Map
Task's maps, a planning task's scenarios, a speech elicitation's topics) are
kept by each chat type, and their previews show what a researcher needs to see:
both maps and how they differ, the participant's card beside the avatar's own
constraints, or a topic's opening question. The speech task tab lists the
tasks first and then the picked task's variants.

Each group keeps its own pick, so switching tabs and back returns to the same
entry. A change to a file, a map, or a scenario shows here once the backend has
restarted with it.

Staff and researchers only. Opened from the Study Materials tab of the study
pages, at `/admin/study/library`.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";

// From this project
import type { LibraryQuestionnaire, LibraryTextPage, QuestionnaireKind, StudyLibrary, StudyTask, TextPageKind } from "@/api";
import      { useStudyLibrary                                                                                  } from "@/hooks/queries/useStudyLibrary";
import      { useStudyTasks                                                                                    } from "@/hooks/queries/useStudyTasks";
import      { AdminPage                                                                                        } from "../components/ui/AdminPage";
import type { LibraryPick                                                                                      } from "./components/LibraryList";
import      { LibraryList                                                                                      } from "./components/LibraryList";
import type { LibraryFile                                                                                      } from "./components/LibraryPreview";
import      { LibraryPreview                                                                                   } from "./components/LibraryPreview";
import      { MaterialsTabBar                                                                                  } from "./components/MaterialsTabBar";
import      { StudyPageHeader                                                                                  } from "./components/StudyPageHeader";
import type { TaskPick                                                                                         } from "./components/TaskMenu";
import      { TaskMenu                                                                                         } from "./components/TaskMenu";
import      { TaskPreview                                                                                      } from "./components/TaskPreview";
import type { MaterialsTab                                                                                     } from "./libraryLabels";
import      { QUESTIONNAIRE_KINDS, TEXT_PAGE_KINDS                                                             } from "./libraryLabels";

// What the preview's place says when the picked group has nothing in it
const MATERIALS_EMPTY_GROUP = "There is nothing of this kind yet.";


// --------------------------------------------------------------------------------
// What a Group Previews
// --------------------------------------------------------------------------------
// The questionnaire with an id, or the first one listed before a pick (null when there are none)
function pickedQuestionnaire(library: StudyLibrary, id: string | null): LibraryFile | null {
    const listed = QUESTIONNAIRE_KINDS.flatMap((kind: QuestionnaireKind) => library.questionnaires.filter((file: LibraryQuestionnaire) => file.kind === kind));
    const files  = listed.map((file: LibraryQuestionnaire): LibraryFile => ({kind: "questionnaire", id: file.id, translations: file.translations}));
    if (id === null) return (files.length === 0) ? null : files[0];
    return files.filter((file: LibraryFile) => file.id === id)[0];
}

// The text page with an id, or the first one listed before a pick (null when there are none)
function pickedTextPage(library: StudyLibrary, id: string | null): LibraryFile | null {
    const listed = TEXT_PAGE_KINDS.flatMap((kind: TextPageKind) => library.text_pages.filter((file: LibraryTextPage) => file.kind === kind));
    const files  = listed.map((file: LibraryTextPage): LibraryFile => ({kind: "text_page", id: file.id, translations: file.translations}));
    if (id === null) return (files.length === 0) ? null : files[0];
    return files.filter((file: LibraryFile) => file.id === id)[0];
}

// How many variants the speech tasks have between them
function variantCount(tasks: StudyTask[]): number {
    return tasks.reduce((count: number, task: StudyTask) => count + task.variants.length, 0);
}


// ================================================================================
// Admin Study Library
// ================================================================================
// The tab bar and the picked group's list, beside the preview of the picked entry
export function AdminStudyLibrary(): ReactElement {
    const {data: library,   isLoading: libraryLoading} = useStudyLibrary();
    const {data: materials, isLoading: tasksLoading  } = useStudyTasks();
    const tasks = materials.tasks;

    // The group being listed, and each group's pick (null: its first entry, once its data arrives)
    const [tab,           setTab          ] = useState<MaterialsTab   >("questionnaires");
    const [questionnaire, setQuestionnaire] = useState<string   | null>(null);
    const [textPage,      setTextPage     ] = useState<string   | null>(null);
    const [taskPick,      setTaskPick     ] = useState<TaskPick | null>(null);

    // --------------------------------------------------------------------------------
    // What Is Previewed
    // --------------------------------------------------------------------------------
    // Each group's entry, and the task the picked variant belongs to
    const questionnaireFile = pickedQuestionnaire(library, questionnaire);
    const textPageFile      = pickedTextPage(library, textPage);
    const variant           = taskPick ?? ((tasks.length === 0) ? null : {chatType: tasks[0].chat_type, variant: tasks[0].variants[0].id});
    const task              = (variant === null) ? null : tasks.filter((each: StudyTask) => each.chat_type === variant.chatType)[0];

    // The file the picked tab previews (the speech task tab previews a variant instead)
    const file = (tab === "questionnaires") ? questionnaireFile : textPageFile;

    // Keep a list's pick with its own group
    const pickFile = (pick: LibraryPick): void => { if (pick.kind === "questionnaire") setQuestionnaire(pick.id); else setTextPage(pick.id); };

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <AdminPage contained={false}>
            <StudyPageHeader subtitle="Every questionnaire, speech task, and page of instructions a study protocol can use, in each language it has." />

            <div className="mx-auto max-w-[1400px] px-4 md:px-6 pt-6">
                {(libraryLoading || tasksLoading) ? (
                    <p className="text-sm text-admin-subtext">Loading the study materials...</p>
                ) : (
                    <div className="grid items-start gap-6 lg:grid-cols-[23rem_minmax(0,1fr)]">
                        {/* -------------------------------------------------------------------------------- */}
                        {/* The Groups and the Picked Group's List */}
                        {/* -------------------------------------------------------------------------------- */}
                        <nav aria-label="Study materials" className="flex flex-col gap-4">
                            <MaterialsTabBar counts={{questionnaires: library.questionnaires.length, tasks: variantCount(tasks), pages: library.text_pages.length}} onPick={setTab} tab={tab} />
                            {((tab === "tasks") && (variant !== null)) ? <TaskMenu onPick={setTaskPick} picked={variant} tasks={tasks} /> : null}
                            {(tab === "questionnaires")                ? <LibraryList kind="questionnaire" library={library} onPick={pickFile} picked={(questionnaireFile === null) ? null : {kind: "questionnaire", id: questionnaireFile.id}} /> : null}
                            {(tab === "pages")                         ? <LibraryList kind="text_page"     library={library} onPick={pickFile} picked={(textPageFile      === null) ? null : {kind: "text_page",     id: textPageFile.id     }} /> : null}
                        </nav>

                        {/* -------------------------------------------------------------------------------- */}
                        {/* The Preview */}
                        {/* -------------------------------------------------------------------------------- */}
                        {(tab === "tasks") ? (
                            ((task !== null) && (variant !== null)) ? <TaskPreview languages={library.languages} task={task} variantId={variant.variant} /> : <p className="text-sm text-admin-subtext">{MATERIALS_EMPTY_GROUP}</p>
                        ) : (
                            (file !== null) ? <LibraryPreview file={file} languages={library.languages} /> : <p className="text-sm text-admin-subtext">{MATERIALS_EMPTY_GROUP}</p>
                        )}
                    </div>
                )}
            </div>
        </AdminPage>
    );
}
