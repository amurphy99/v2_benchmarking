/* What the vision program found, drawn over the robot's camera image.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/VisionOverlay`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
One SVG the size of the camera image, lined up the same way (`VideoFeed` fits the
image into its area and puts it at the top). Each layer is drawn as soon as its
result arrives, over whatever image is showing by then: the color of Surfaces or
Depth first, then a box for each object, then the corner points. A result slides
along with the picture until the layer's next one, unless that is switched off in
the Telemetry tab.

*/
import type { CSSProperties, ReactElement } from "react";

// From this project
import type { ImageHeader, VisionObject, VisionStatus } from "../mediaFrames";
import type { ShownResult, VisionState, VisionStore   } from "../visionStore";
import      { layerOn, movedSince, useVision          } from "../visionStore";

// How strongly each color layer covers the image
const SURFACES_OPACITY = 0.4;
const DEPTH_OPACITY    = 0.65;

// Object boxes and their names, in pixels of the image
const BOX_LINE_PX        = 2;
const BOX_CORNER_PX      = 4;
const NAME_SIZE_PX       = 13;
const NAME_HEIGHT_PX     = 18;
const NAME_PER_LETTER_PX = 7.2;   // Average width of a letter at that size
const NAME_PADDING_PX    = 5;

// A person stands out from the things around them
const PERSON_COLOR = "#facc15";
const OBJECT_COLOR = "#ffffff";

// Corner points
const CORNER_COLOR     = "#fde047";
const CORNER_RADIUS_PX = 2;


// ================================================================================
// Vision Overlay
// ================================================================================
// Draw every layer that is on
export default function VisionOverlay({vision, mediaSessionId, header, style}: {
    vision         : VisionStore;                 // What the vision program last sent
    mediaSessionId : string | null;               // Media session on screen (a result from an earlier one is not drawn)
    header         : ImageHeader;                 // The image on screen
    style          : CSSProperties | undefined;   // Rotation and mirroring the image needs
}): ReactElement | null {
    const {status, results, motion, slide}: VisionState = useVision(vision, (state: VisionState): VisionState => state);
    if (status === null) return null;

    // A layer's newest result, unless it is from an earlier media session
    const shown    = <T extends ShownResult>(result: T | undefined): T | null => ((result !== undefined) && (result.media_session_id === mediaSessionId)) ? result : null;
    const surfaces = shown(results.surfaces);
    const depth    = shown(results.depth   );
    const objects  = shown(results.objects );

    // Where a result belongs by now
    const moved   = (result: ShownResult): string | undefined => slide ? `matrix(${movedSince(motion, result.media_session_id, result.image_seq).join(" ")})` : undefined;
    const corners = (layerOn(status, "corners") && (motion.length > 0)) ? motion[motion.length - 1].corners : null;

    return (
        <>
            {/* `no-transition`: the site's rule for every element would make results trail 0.2 s behind the image */}
            <svg viewBox={`0 0 ${header.width} ${header.height}`} preserveAspectRatio="xMidYMin meet" className="no-transition absolute inset-0 h-full w-full pointer-events-none" style={style}>
                {/* Color over the whole image */}
                {(surfaces !== null) ? <image href={`data:image/png;base64,${surfaces.result.png}`} width={header.width} height={header.height} preserveAspectRatio="none" opacity={SURFACES_OPACITY} transform={moved(surfaces)} /> : null}
                {(depth    !== null) ? <image href={`data:image/jpeg;base64,${depth.result.jpeg}`}  width={header.width} height={header.height} preserveAspectRatio="none" opacity={DEPTH_OPACITY}    transform={moved(depth)}    /> : null}

                {/* A box and a name for each object */}
                {(objects !== null) ? <g transform={moved(objects)}>{objects.result.map((object: VisionObject, index: number): ReactElement => <ObjectBox key={index} object={object} />)}</g> : null}

                {/* Corner points, each with a tail from where it was a few images ago */}
                {(corners !== null) ? (
                    <g stroke={CORNER_COLOR} fill={CORNER_COLOR}>
                        {corners.map(([x, y, fromX, fromY], index: number): ReactElement => (
                            <g key={index}>
                                <line x1={fromX} y1={fromY} x2={x} y2={y} strokeOpacity={0.6} />
                                <circle cx={x} cy={y} r={CORNER_RADIUS_PX} stroke="none" />
                            </g>
                        ))}
                    </g>
                ) : null}
            </svg>

            {/* What the surface colors mean, along the top of the image (the floor stays clear), when it is wide enough */}
            {(surfaces !== null) ? (
                <div className="@container absolute inset-x-0 top-1.5 flex justify-center pointer-events-none">
                    <div className="hidden @2xs:flex gap-2.5 rounded-full bg-black/55 px-2.5 py-0.5 text-[10px] font-medium text-white/90">
                        {surfaces.result.legend.map(([name, color]: [string, string]): ReactElement => <span key={name} className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{backgroundColor: color}} />{name}</span>)}
                    </div>
                </div>
            ) : null}
        </>
    );
}


// --------------------------------------------------------------------------------
// Object Box
// --------------------------------------------------------------------------------
// One object's box, with its name on a tab in the corner (inside the box when it reaches the top of the image)
function ObjectBox({object}: {
    object : VisionObject;
}): ReactElement {
    const [left, top, width, height] = object.box;
    const color = (object.name === "person") ? PERSON_COLOR : OBJECT_COLOR;
    const tabY  = (top >= NAME_HEIGHT_PX) ? (top - NAME_HEIGHT_PX) : top;
    return (
        <g>
            <rect x={left} y={top} width={width} height={height} rx={BOX_CORNER_PX} fill="none" stroke={color} strokeWidth={BOX_LINE_PX} />
            <rect x={left} y={tabY} width={(object.name.length * NAME_PER_LETTER_PX) + (2 * NAME_PADDING_PX)} height={NAME_HEIGHT_PX} rx={BOX_CORNER_PX} fill={color} />
            <text x={left + NAME_PADDING_PX} y={tabY + NAME_SIZE_PX} fontSize={NAME_SIZE_PX} fontWeight={600} fill="#18181b">{object.name}</text>
        </g>
    );
}
