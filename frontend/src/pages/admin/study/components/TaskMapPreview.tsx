/* Study Materials preview of one Map Task map: both maps, and how they differ.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/TaskMapPreview`

Shows a map the way a chat uses it: the participant's map with the route they
describe, the avatar's map with only its start, and what differs between the
two, ringed on both and listed under them. The landmark names are in the
language being previewed. The lines the avatar opens the task with follow.

*/
import type { ReactElement } from "react";

// From this project
import type { MapTaskMaterials             } from "@/api";
import        MapDifferencesList             from "@/components/map_task/MapDifferencesList";
import        MapTaskMap                     from "@/components/map_task/MapTaskMap";
import      { differingIds, mapDifferences } from "@/components/map_task/mapTaskViews";
import      { TaskSpokenLines              } from "./TaskSpokenLines";

// Each map's heading, and the note beside it
const TASK_MAP_HEADING_CLASS = "mb-2 text-sm font-semibold text-admin-text";
const TASK_MAP_NOTE_CLASS    = "font-normal text-admin-subtext";

// Tallest each map is drawn, so a tall pair fits on screen side by side
const TASK_MAP_MAX_HEIGHT = "70vh";


// --------------------------------------------------------------------------------
// Task Map Preview
// --------------------------------------------------------------------------------
// The two maps side by side, their differences, and the avatar's opening lines
export function TaskMapPreview({variant, materials}: {
    variant   : string;             // The map's id, for the maps' labels
    materials : MapTaskMaterials;   // The map in the language being previewed
}): ReactElement {
    const {giver, follower, lines} = materials;
    const differences              = mapDifferences(giver, follower);

    return (
        <div className="flex flex-col gap-6">
            {/* Both maps, the differing landmarks ringed on each */}
            <div className="grid gap-4 md:grid-cols-2">
                <div>
                    <div className={TASK_MAP_HEADING_CLASS}>The participant's map <span className={TASK_MAP_NOTE_CLASS}>· with the route to describe</span></div>
                    <MapTaskMap shape={giver.shape} landmarks={giver.landmarks} route={giver.route} marked={differingIds(differences)} maxHeight={TASK_MAP_MAX_HEIGHT} label={`${variant}: the participant's map`} />
                </div>
                <div>
                    <div className={TASK_MAP_HEADING_CLASS}>The avatar's map <span className={TASK_MAP_NOTE_CLASS}>· no route, only the start</span></div>
                    <MapTaskMap shape={follower.shape} landmarks={follower.landmarks} start={follower.start} marked={differingIds(differences)} maxHeight={TASK_MAP_MAX_HEIGHT} label={`${variant}: the avatar's map`} />
                </div>
            </div>

            {/* What differs between them */}
            <MapDifferencesList differences={differences} />

            <TaskSpokenLines lines={[
                {label: "What the task is",       text: lines.about},
                {label: "How it works",           text: lines.rules},
                {label: "First line of the task", text: lines.start},
            ]} />
        </div>
    );
}
