/* Try the avatar's props: run turns with each, and set how the Robot's look.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/PropPreview`

A child page of the avatar demo (`/avatar-demo/props`), outside the login
check like its parent. It shows the Robot in a dark card shaped like the chat
page's, with one prop at a time: the hologram screens, the laptop, the Map
Task's map, or the planning card.

Like its parent, the page fills the screen when there is room for two columns,
so the avatar and the controls that run it are always in view:

  - beside the avatar, in a column on the right, a group at a time with a
    thin line between groups: the shape of the avatar's box, which prop is
    out, the turn controls (the conversation state by hand, a whole turn with
    a short think or a longer one and how it goes, and, in a box outlined in
    cyan, what only the chosen prop has: its turn options and its moves by
    hand; `components/PropTurnPanel`, `utils/propTurns`), and how the avatar
    looks at the prop (`components/PropGazeFields`). Every turn and move is
    sent as plans through the same checks and scheduler a chat uses
    (`usePlanExamples`), with the sample reply, so what works here works in a
    chat
  - under the avatar, scrolling on its own: every setting of the laptop's or
    the screens' own look, the screens' turns in a Negotiation chat at a
    chat's pace, and each prop's example plans (the only thing in the panel
    for the map and the card, beside a picture of what the avatar reads on
    it; `components/PropBottomPanel`)

The looks, how the avatar looks at a prop among them, are stored in the browser
(`useStoredPropLooks`), so they outlast a reload. A chat's Robot never takes
them.

Stacked on a narrow screen, the avatar stays pinned to the top as the page
scrolls. The page starts with the switch between the two demo pages, and shares
their look (`pages/avatar_demo/utils/demoStyles`): white panels, white buttons
that fill dark when chosen, and cyan for what runs a turn.

The URL can pick the prop and the box (`?prop=laptop&box=medium`), so a reload
while tuning lands on the same view.

*/
import type { ReactElement                } from "react";
import      { useEffect, useRef, useState } from "react";
import      { useSearchParams             } from "react-router-dom";
import        toast                         from "react-hot-toast";

// From this project
import type { PropName                                 } from "@/hooks/live-chat/avatarPlanFrames";
import      { useAudioPlayer                           } from "@/hooks/live-chat/useAudioPlayer";
import      { AdminPage                                } from "@/pages/admin/components/ui/AdminPage";
import        ChoiceButtons                              from "@/pages/avatar_demo/components/ChoiceButtons";
import        DemoPageSwitch                             from "@/pages/avatar_demo/components/DemoPageSwitch";
import      { DEMO_DIVIDER, DEMO_HEADING, DEMO_PANEL   } from "@/pages/avatar_demo/utils/demoStyles";
import type { PlanExample                              } from "@/pages/avatar_demo/utils/planExamples";
import type { ExampleRunEnd                            } from "@/pages/avatar_demo/utils/usePlanExamples";
import      { usePlanExamples                          } from "@/pages/avatar_demo/utils/usePlanExamples";
import      { useSampleReply                           } from "@/pages/avatar_demo/utils/useSampleReply";
import      { useStoredPropLooks                       } from "@/pages/avatar_demo/utils/useStoredPropLooks";
import type { AvatarHandle, ConversationState          } from "@/pages/common/avatar/avatarRegistry";
import      { robotBoxFit                              } from "@/pages/common/avatar/robot/render_2d/robotDrawing2D";
import      { useSpeakingAvatar                        } from "@/pages/common/avatar/useSpeakingAvatar";
import        PropBottomPanel                            from "./components/PropBottomPanel";
import        PropGazeFields                             from "./components/PropGazeFields";
import        PropStage                                  from "./components/PropStage";
import        PropTurnPanel                              from "./components/PropTurnPanel";
import type { PreviewBox                               } from "./utils/propPresets";
import      { PREVIEW_BOXES, PREVIEW_BOX_OPTIONS       } from "./utils/propPresets";
import type { PreviewTurn, TurnOptions                 } from "./utils/propTurns";
import      { PREVIEW_PROP_OPTIONS, PREVIEW_PUT_AWAY   } from "./utils/propTurns";
import      { propMoves, propState, propTurn           } from "./utils/propTurns";
import      { useTurnCaption                           } from "./utils/useTurnCaption";

// The avatar on the page (the only one with props of its own)
const PREVIEW_AVATAR_ID = "robot";

// What the page opens on, when the URL doesn't say
const PREVIEW_START_PROP : PropName    = "hologram";
const PREVIEW_START_BOX  : PreviewBox  = "medium";
const PREVIEW_START_TURN : TurnOptions = {thinkFirst: false, screens: "both", away: "soon"};


// ================================================================================
// Prop Preview
// ================================================================================
// Show the Robot with one prop, beside the turns to run with it and the settings of its look
export function PropPreview(): ReactElement {
    // Optional starting prop and box from the URL (a name that is neither takes the page's own start)
    const [searchParams] = useSearchParams();
    const startProp      = PREVIEW_PROP_OPTIONS.find(([name]: [PropName,   string]) => name === searchParams.get("prop"))?.[0] ?? PREVIEW_START_PROP;
    const startBox       = PREVIEW_BOX_OPTIONS.find( ([name]: [PreviewBox, string]) => name === searchParams.get("box") )?.[0] ?? PREVIEW_START_BOX;

    // The prop and the box on the page, and the choices a turn is built from
    const [prop, setProp] = useState<PropName>(startProp);
    const [box,  setBox ] = useState<PreviewBox>(startBox);
    const [turn, setTurn] = useState<TurnOptions>(PREVIEW_START_TURN);

    // How the Robot's props look (stored in the browser, and shown on the avatar demo page too)
    const stored = useStoredPropLooks();

    // The avatar, and the numbers that tell one reply and one run from the next
    const avatarRef  = useRef<AvatarHandle>(null);
    const replyIdRef = useRef<number>(0);
    const runIdRef   = useRef<number>(0);

    // The sample reply plays through a live chat's audio player, which drives the mouth
    const player          = useAudioPlayer({});
    const playSampleReply = useSampleReply(player.cancelAudio, player.sendAudio);
    useSpeakingAvatar(avatarRef, player, player.systemSpeaking, true);

    // Close the audio timeline when the page goes away
    const stopPlayer = player.stopPlayer;
    useEffect(() => stopPlayer, [stopPlayer]);

    // What the avatar is doing, for the caption in its box
    const captions = useTurnCaption(player.systemSpeaking);

    // --------------------------------------------------------------------------------
    // Sending Plans
    // --------------------------------------------------------------------------------
    // The page's own conversation state (plans set the state shown; the page's only shows through as "speaking")
    const setConversationState = (state: ConversationState): void => avatarRef.current?.setConversationState?.(state);

    // A new reply's `responseId`, and the sample reply played as it (a missing clip shows a toast)
    const nextReplyId = (): number => {
        replyIdRef.current += 1;
        return replyIdRef.current;
    };
    const playSample = (responseId: number): void => {
        playSampleReply(0, false, responseId).catch((error: Error) => toast.error(error.message));
    };

    // A plan the avatar refused is a mistake in this page's frames, so say which
    const noteRunEnd = (_runId: number, how: ExampleRunEnd): void => {
        if (typeof how === "object") toast.error(`The avatar refused a plan: ${how.rejected}`);
    };

    // Turns and moves go through a chat's own checks and scheduler
    const examples = usePlanExamples(avatarRef, PREVIEW_AVATAR_ID, player, {nextId: nextReplyId, play: playSample}, setConversationState, noteRunEnd);

    // Send one (whatever was running stops first), with the page's own state out of the way
    const send = (example: PlanExample): void => {
        runIdRef.current += 1;
        examples.run(example, runIdRef.current);
        setConversationState("idle");
    };

    // --------------------------------------------------------------------------------
    // The Page's Controls
    // --------------------------------------------------------------------------------
    // Run one whole turn, with its captions
    const runBuilt = (built: PreviewTurn): void => {
        captions.play(built.captions);
        send(built.example);
    };

    // Run a whole turn with the prop, as the options have it
    const runTurn = (long: boolean): void => runBuilt(propTurn(prop, turn, long));

    // Stop whatever is running, quiet the reply, and put the prop away
    const stop = (): void => {
        send(PREVIEW_PUT_AWAY);
        captions.say({state: "idle", doing: ""});
    };

    // One move by hand (the state stays as it was)
    const move = (example: PlanExample): void => {
        send(example);
        captions.say({state: captions.caption.state, doing: `by hand, "${example.name}"`});
    };

    // One of the prop's example plans (its own plans set the state, so the caption only names it)
    const runExample = (example: PlanExample): void => {
        send(example);
        captions.say({state: "plan", doing: `example plan, "${example.name}"`});
    };

    // One conversation state by hand ("speaking" is the page's own to show)
    const showState = (state: ConversationState): void => {
        send(propState(prop, state));
        if (state === "speaking") setConversationState("speaking");
        captions.say({state, doing: "set by hand"});
    };

    // Put another prop on the page: the one that is out goes away, and a choice only the laptop has goes with it
    const pickProp = (next: PropName): void => {
        if (next === prop) return;
        stop();
        setProp(next);
        if ((turn.away === "shut") && (next !== "laptop")) setTurn({...turn, away: PREVIEW_START_TURN.away});
    };

    // The box's shape, and the room it leaves beside the avatar (the hologram screens are sized to it)
    const {width, height} = PREVIEW_BOXES[box];
    const room            = robotBoxFit(width, height).room;

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <AdminPage bottomSpace={false}>
            {/* Side by side, the page fills the screen exactly (the look settings and the column of controls each scroll inside it) */}
            <div className="grid grid-cols-1 gap-x-[20px] gap-y-[12px] py-[12px] text-sm lg:h-dvh lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_minmax(0,1fr)]">
                {/* -------------------------------------------------------------------------------- */}
                {/* Avatar */}
                {/* -------------------------------------------------------------------------------- */}
                {/* Pinned to the top of the screen while stacked (its backdrop hides the controls scrolling under it) */}
                <div className="sticky top-0 z-20 bg-admin-surface pb-1 lg:static lg:col-start-1 lg:row-start-1 lg:p-0">
                    {/* The switch between the demo pages, and what this one is for */}
                    <div className="mb-[8px] flex flex-wrap items-center gap-x-[12px] gap-y-1 text-xs text-admin-subtext">
                        <DemoPageSwitch />
                        <span>Run a turn with each of the avatar's props, and set how the Robot's own props look.</span>
                    </div>

                    <PropStage caption={captions.caption} looks={stored.looks} model={PREVIEW_AVATAR_ID} ratio={width / height} ref={avatarRef} />
                </div>

                {/* -------------------------------------------------------------------------------- */}
                {/* The Box, the Prop, the Turn Controls, and How the Avatar Looks at the Prop */}
                {/* -------------------------------------------------------------------------------- */}
                {/* Second while stacked, so what runs the avatar comes right under it */}
                <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:min-h-0 lg:overflow-y-auto">
                    <div className={DEMO_PANEL}>
                        <div className={DEMO_HEADING}>Avatar's box on the chat page</div>
                        <ChoiceButtons label="" value={box} options={PREVIEW_BOX_OPTIONS} onChange={setBox} />
                        <div className={DEMO_DIVIDER} />

                        <PropTurnPanel
                            moves   = {propMoves(prop)}
                            onMove  = {move}
                            onProp  = {pickProp}
                            onRun   = {runTurn}
                            onState = {showState}
                            onStop  = {stop}
                            onTurn  = {setTurn}
                            prop    = {prop}
                            state   = {(captions.caption.state === "plan") ? null : captions.caption.state}
                            turn    = {turn}
                        />

                        {/* The props with a place of their own are looked at their own way */}
                        {((prop === "laptop") || (prop === "hologram")) ? (
                            <>
                                <div className={DEMO_DIVIDER} />
                                <PropGazeFields looks={stored.looks} onChange={stored.setLooks} prop={prop} />
                            </>
                        ) : null}
                    </div>
                </div>

                {/* -------------------------------------------------------------------------------- */}
                {/* The Prop's Look */}
                {/* -------------------------------------------------------------------------------- */}
                <div className="lg:col-start-1 lg:row-start-2 lg:min-h-0 lg:overflow-y-auto">
                    <PropBottomPanel changed={stored.changed} looks={stored.looks} onChange={stored.setLooks} onReset={stored.reset} onRunExample={runExample} onRunTurn={runBuilt} prop={prop} room={room} />
                </div>
            </div>
        </AdminPage>
    );
}
