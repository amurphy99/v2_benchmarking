/* The example plans that use one prop, beside a picture of what it shows.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/components/PropExamples`

Each button sends one example's frames the way a backend would
(`pages/avatar_demo/utils/planExamples`, `robotPropExamples`), with the sample
reply where the example has one. The turns in the page's column are built from
its options; these are whole exchanges written by hand, for what an option
can't show: a traced route, a choice written onto the card, a reply that
arrives before the prop is out.

The map and the card are held facing the avatar, so the page draws each one's
front beside its examples (`SampleMapPicture`, `SampleCardPicture`): the spots
the examples look at can then be followed.

*/
import type { ReactElement } from "react";

// From this project
import type { PropName                                   } from "@/hooks/live-chat/avatarPlanFrames";
import        ExampleButtons                               from "@/pages/avatar_demo/components/ExampleButtons";
import        SampleCardPicture                            from "@/pages/avatar_demo/components/SampleCardPicture";
import        SampleMapPicture                             from "@/pages/avatar_demo/components/SampleMapPicture";
import      { DEMO_HEADING                               } from "@/pages/avatar_demo/utils/demoStyles";
import type { PlanExample                                } from "@/pages/avatar_demo/utils/planExamples";
import      { PREVIEW_PROP_EXAMPLES, PREVIEW_PROP_LABELS } from "../utils/propTurns";

// A picture beside the examples (a column of its own where the panel is wide enough)
const PREVIEW_PICTURE_GRID = "grid grid-cols-1 gap-x-[18px] gap-y-[10px] md:grid-cols-[240px_minmax(0,1fr)]";


// --------------------------------------------------------------------------------
// Prop Examples
// --------------------------------------------------------------------------------
// One prop's example plans, with the map's or the card's picture beside them
export default function PropExamples({prop, onRun}: {
    prop  : PropName;                         // The prop on the page
    onRun : (example: PlanExample) => void;   // Run one example
}): ReactElement {
    const picture = (prop === "map") ? <SampleMapPicture /> : ((prop === "card") ? <SampleCardPicture /> : null);
    return (
        <>
            <div className={DEMO_HEADING}>{PREVIEW_PROP_LABELS[prop]}: example plans</div>
            <div className={(picture !== null) ? PREVIEW_PICTURE_GRID : ""}>
                {picture}
                <ExampleButtons examples={PREVIEW_PROP_EXAMPLES[prop]} onRun={onRun} />
            </div>
        </>
    );
}
