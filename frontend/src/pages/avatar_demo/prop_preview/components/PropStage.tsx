/* The Robot in a card shaped like the chat page's, with its props' looks.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/components/PropStage`

A dark card like the chat page's: the avatar's box on the chat page's backdrop,
and a caption bar under it that says the conversation state and what the
avatar is doing. The box has one of the chat page's proportions
(`utils/propPresets`), and the card is the largest one of that shape that fits
the room the page gives it, so the avatar and its props sit in it as they
would in that chat.

The avatar is drawn inside a `RobotPropLooksContext` provider, which is how it
gets the looks set on the page.

*/
import type { ReactElement, Ref } from "react";
import      { useRef            } from "react";

// From this project
import      { useElementSize                  } from "@/hooks/style/useElementSize";
import      { Avatar                          } from "@/pages/common/avatar/Avatar";
import type { AvatarHandle, ConversationState } from "@/pages/common/avatar/avatarRegistry";
import type { RobotPropLooks                  } from "@/pages/common/avatar/robot/props/robotPropLooks";
import      { RobotPropLooksContext           } from "@/pages/common/avatar/robot/props/robotPropLooks";
import      { CHAT_STAGE_BACKDROP_CSS         } from "@/utils/styling/colors";
import type { CaptionState, TurnCaption       } from "../utils/useTurnCaption";

// The room the page gives the card
const PREVIEW_STAGE_AREA = "flex h-[38dvh] items-center justify-center lg:h-[46dvh]";

// The card: the chat page's dark card
const PREVIEW_CARD = "overflow-hidden rounded-3xl border border-[#3a4157]! bg-[#2b3144] shadow-sm";

// Its caption bar, and what the bar and the card's top and bottom edges take from the room's height (px)
const PREVIEW_CAPTION      = "flex items-center gap-[10px] border-t border-[#3a4157] px-6 text-[15px] text-[#f3f1ec]";
const PREVIEW_CAPTION_H_PX = 46;
const PREVIEW_EDGES_H_PX   = 2;

// The caption's dot, by conversation state (each near that state's light; a ring while an example plan sets the state)
const PREVIEW_STATE_DOT: Record<CaptionState, string> = {idle: "bg-[#e8e9f4]", listening: "bg-[#70e88c]", thinking: "bg-[#ffd856]", speaking: "bg-[#c0aaff]", plan: "border-2 border-[#e8e9f4]"};

// Each conversation state's name in the caption
const PREVIEW_STATE_NAME: Record<ConversationState, string> = {idle: "Idle", listening: "Listening", thinking: "Thinking", speaking: "Speaking"};


// --------------------------------------------------------------------------------
// Prop Stage
// --------------------------------------------------------------------------------
// The avatar's card, fitted into the page's room for it, with the caption under the avatar's box
export default function PropStage({model, ratio, looks, caption, ref}: {
    model   : string;              // The avatar shown (the Robot)
    ratio   : number;              // The box's width over its height
    looks   : RobotPropLooks;      // How the Robot's props look
    caption : TurnCaption;         // What the avatar is doing
    ref?    : Ref<AvatarHandle>;   // Handle the page drives the avatar through
}): ReactElement {
    // The room for the card, and the widest box of this shape that leaves the caption bar its height
    const areaRef = useRef<HTMLDivElement | null>(null);
    const area    = useElementSize(areaRef);
    const width   = (area === null) ? null : Math.min(area.width, (area.height - PREVIEW_CAPTION_H_PX - PREVIEW_EDGES_H_PX) * ratio);

    // The caption: the state and what the avatar is doing in it, or only the latter while an example plan sets the state
    const {state, doing} = caption;
    const text           = (state === "plan") ? `${doing[0].toUpperCase()}${doing.slice(1)}` : `${PREVIEW_STATE_NAME[state]}${(doing !== "") ? ` · ${doing}` : ""}`;

    return (
        <div ref={areaRef} className={PREVIEW_STAGE_AREA}>
            {/* The card, once its room has been measured */}
            {(width !== null) ? (
                <section className={PREVIEW_CARD} style={{width}}>
                    {/* The avatar's box */}
                    <div style={{aspectRatio: ratio, background: CHAT_STAGE_BACKDROP_CSS}}>
                        <RobotPropLooksContext.Provider value={looks}>
                            <Avatar model={model} zoom="body" ref={ref} />
                        </RobotPropLooksContext.Provider>
                    </div>

                    {/* What the avatar is doing (one line: a longer one is cut short) */}
                    <div className={PREVIEW_CAPTION} style={{height: PREVIEW_CAPTION_H_PX}}>
                        <span className={`h-[10px] w-[10px] shrink-0 rounded-full ${PREVIEW_STATE_DOT[state]}`} />
                        <span className="truncate">{text}</span>
                    </div>
                </section>
            ) : null}
        </div>
    );
}
