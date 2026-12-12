/* Robot avatar: the smiley's face controller, drawn as a silver robot.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/robot/RobotAvatar`

`useFaceController` (the smiley's) owns all behavior and `RobotFace2D` only
draws, so the robot takes every action, plan, and page input the smiley does.
It plays the smiley's expressions by name, some of them reshaped for its screen
(`robotExpressions.ts`), and shows each conversation state's light and a plan's
`light` colors in its own shades (`render_2d/robotColors.ts`).

It also has two props of its own, which a plan brings out like the map: a
laptop it types on, and hologram screens that open beside it (`props/`). The
face controller keeps which one is out and where the avatar is looking, and
`props/robotProps` adds what each does with that every frame. The laptop is
part of the Robot's drawing. The screens hang in the room beside it, so they
are a layer over the avatar's whole box (`render_2d/RobotHologram2D`), which is
measured for them.

*/
import type { ReactElement, Ref                    } from "react";
import      { useImperativeHandle, useMemo, useRef } from "react";

// From this project
import      { useElementSize                   } from "@/hooks/style/useElementSize";
import type { AvatarHandle, AvatarZoom         } from "@/pages/common/avatar/avatarRegistry";
import      { useFaceController                } from "@/pages/common/avatar/smiley/useFaceController";
import      { ROBOT_HOLOGRAM_LOOK              } from "./props/hologramLook";
import      { ROBOT_LAPTOP_LOOK                } from "./props/laptopLook";
import      { createRobotProps, robotPropSpots } from "./props/robotProps";
import        RobotFace2D                        from "./render_2d/RobotFace2D";
import        RobotHologram2D                    from "./render_2d/RobotHologram2D";
import      { ROBOT_LIGHT_COLORS               } from "./render_2d/robotColors";
import      { ROBOT_FACE_VARIANTS              } from "./robotExpressions";

// Where the laptop and each hologram screen are, for looking at them
const ROBOT_PROP_SPOTS = robotPropSpots(ROBOT_LAPTOP_LOOK);


// ================================================================================
// Robot Avatar
// ================================================================================
// Expose the face controller as the avatar handle and draw its latest face, with the Robot's own props
export default function RobotAvatar({ref}: {
    ref? : Ref<AvatarHandle>;   // Handle the page drives the avatar through
    zoom : AvatarZoom;          // Not used (the robot always fills its box)
}): ReactElement {
    const {face, handle} = useFaceController(false, ROBOT_FACE_VARIANTS, ROBOT_LIGHT_COLORS, ROBOT_PROP_SPOTS);
    useImperativeHandle(ref, (): AvatarHandle => handle, [handle]);

    // What the laptop and the hologram screens do this frame (the layer steps once for each new face)
    const props = useMemo(() => createRobotProps(ROBOT_LAPTOP_LOOK, ROBOT_HOLOGRAM_LOOK), []).step(face);

    // The avatar's box, which the screens are placed in
    const boxRef  = useRef<HTMLDivElement | null>(null);
    const box     = useElementSize(boxRef);
    const screens = ((box !== null) && (props.screens.length > 0)) ? <RobotHologram2D screens={props.screens} look={ROBOT_HOLOGRAM_LOOK} timeSec={face.timeSec} width={box.width} height={box.height} /> : null;

    return (
        <div ref={boxRef} className="relative flex h-full w-full items-center justify-center">
            {ROBOT_HOLOGRAM_LOOK.behind ? screens : null}
            <RobotFace2D face={face} laptop={props.laptop} laptopLook={ROBOT_LAPTOP_LOOK} />
            {ROBOT_HOLOGRAM_LOOK.behind ? null : screens}
        </div>
    );
}
