/* Shortcuts to the faces and animations that show a hand, or floating hearts.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/components/FaceObjectsGroup`

Hands and hearts are not props. A prop (the map, the card) is held by the body
on a plan's say-so, whatever the face. A hand or a heart is an object that one
face shows (`smiley/objects/faceObjects`): the expression or animation lists
it, and it comes and goes with that face. Nothing sends one on its own.

So this lists the avatar's action buttons whose face has such an object, found
in the face catalog, and each sends the same `robot_action` as its button in the
Actions tab. A new face with a hand shows up here by itself.

NOTE: The faces are read as the Smiley draws them. An avatar's own version of a
      face (`ROBOT_FACE_VARIANTS`) changes no objects today; one that did would
      need its variants read here.

*/
import type { ReactElement } from "react";

// From this project
import      { btnClass, groupDivStyle                        } from "@/hooks/chat-listener/chat-controls/styles";
import type { ActionOption, ActionSection, CapabilityProfile } from "@/pages/admin/capabilities/profiles";
import      { animationFor                                   } from "@/pages/common/avatar/smiley/actions/faceAnimations";
import      { expressionFace, SMILEY_NO_VARIANTS             } from "@/pages/common/avatar/smiley/actions/faceExpressions";
import type { FaceObject, ObjectPlacement                    } from "@/pages/common/avatar/smiley/objects/faceObjects";

// The kinds of object a face can show
type ObjectKind = FaceObject["kind"];

// What the panel says above each kind's buttons
const DEMO_OBJECT_NOTES: Record<ObjectKind, string> = {
    hand  : "Faces and animations that bring a hand up. A hand belongs to its face: it leaves when the face does.",
    heart : "Faces with floating hearts. The hearts belong to their face: they leave when the face does.",
};


// Whether an action's face shows an object of a kind (an expression's face, or an animation's own)
function showsObject(action: ActionOption, kind: ObjectKind): boolean {
    if (action.kind === "emotion") {
        const face = expressionFace(action.value, SMILEY_NO_VARIANTS);
        return (face !== null) && face.objects.some((object: FaceObject) => object.kind === kind);
    }

    // A held animation's face, or a timed one's (which may have none), lists what it places
    const animation = animationFor(action.value);
    if (animation === undefined) return false;
    const changes = (animation.kind === "held") ? animation.face : animation.face?.changes;
    return (changes?.objects ?? []).some((placement: ObjectPlacement) => placement.kind === kind);
}


// --------------------------------------------------------------------------------
// Face Objects Group
// --------------------------------------------------------------------------------
// One button per action whose face shows a hand, or hearts
export default function FaceObjectsGroup({kind, capabilities, onAction}: {
    kind         : ObjectKind;                              // Hands, or hearts
    capabilities : CapabilityProfile;                       // The avatar's action buttons (the Actions tab shows them all)
    onAction     : (kind: string, value: string) => void;   // Send one as a `robot_action`
}): ReactElement {
    const actions = capabilities.sections.flatMap((section: ActionSection) => section.options).filter((action: ActionOption) => showsObject(action, kind));

    return (
        <div className={groupDivStyle}>
            <div className="text-xs opacity-60">{DEMO_OBJECT_NOTES[kind]}</div>
            <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-3">
                {actions.map((action: ActionOption) => (
                    <button key={`${action.kind}-${action.value}`} className={btnClass(false, "secondary")} onClick={() => onAction(action.kind, action.value)}>{action.label}</button>
                ))}
            </div>
        </div>
    );
}
