/* Library: every questionnaire and screen a study protocol can use, previewed.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/AdminStudyLibrary`

Questionnaires and screens are JSON files in
`backend/chat_app/services/study/` (the formats are in that folder's README),
loaded when the backend starts. This page lists them, and previews the picked
one the way a participant sees it, in each language it has. A change to a file
shows here once the backend has restarted with it.

Staff and researchers only. Opened from the admin header's Studies tab, at
`/admin/study/library`.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";

// From this project
import type { LibraryQuestionnaire, LibraryScreen, StudyLibrary } from "@/api";
import      { useStudyLibrary                                   } from "@/hooks/queries/useStudyLibrary";
import      { AdminPage                                         } from "../components/ui/AdminPage";
import      { AdminPageHeader                                   } from "../components/ui/AdminPageHeader";
import type { LibraryPick                                       } from "./components/LibraryList";
import      { LibraryList                                       } from "./components/LibraryList";
import type { LibraryFile                                       } from "./components/LibraryPreview";
import      { LibraryPreview                                    } from "./components/LibraryPreview";


// The file a pick names, or the first file before one is picked (null for an empty library)
function pickedFile(library: StudyLibrary, pick: LibraryPick | null): LibraryFile | null {
    const questionnaires = library.questionnaires.map((file: LibraryQuestionnaire): LibraryFile => ({kind: "questionnaire", id: file.id, translations: file.translations}));
    const screens        = library.screens       .map((file: LibraryScreen       ): LibraryFile => ({kind: "screen",        id: file.id, translations: file.translations}));
    const files          = [...questionnaires, ...screens];

    if (pick === null) return (files.length === 0) ? null : files[0];
    return files.filter((file: LibraryFile) => (file.kind === pick.kind) && (file.id === pick.id))[0];
}


// ================================================================================
// Admin Study Library
// ================================================================================
// The list of files beside the preview of the picked one
export function AdminStudyLibrary(): ReactElement {
    const {data: library, isLoading} = useStudyLibrary();

    // The file being previewed (null: the first one, once the library arrives)
    const [pick, setPick] = useState<LibraryPick | null>(null);
    const file            = pickedFile(library, pick);

    return (
        <AdminPage contained={false}>
            <AdminPageHeader title="Library" subtitle="Every questionnaire and screen a study protocol can use, as a participant sees it in each language." />

            <div className="mx-auto max-w-[1400px] px-4 md:px-6 pt-6">
                {isLoading ? (
                    <p className="text-sm text-admin-subtext">Loading the library...</p>
                ) : (file === null) ? (
                    <p className="text-sm text-admin-subtext">There are no questionnaires or screens yet.</p>
                ) : (
                    <div className="grid items-start gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
                        <LibraryList library={library} onPick={setPick} picked={{kind: file.kind, id: file.id}} />
                        <LibraryPreview file={file} languages={library.languages} />
                    </div>
                )}
            </div>
        </AdminPage>
    );
}
