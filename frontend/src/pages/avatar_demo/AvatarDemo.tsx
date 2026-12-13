/* Public demo page for trying every avatar's behaviors without a live chat.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/AvatarDemo`

Pick an avatar, then trigger its emotions and animations with the same buttons
the AdminChat panel shows (`AvatarActionsGroup`, fed by the same capability
profile). Each button hands a `RobotAction` straight to the avatar's
`performAction`, the same path a live chat's `robot_action` frames take, so a
behavior that works here works in a chat. Example plans are sent through the
same checks and scheduler a chat uses (`utils/usePlanExamples`).

The avatar always stays in view, on a dark backdrop or a light one (a switch in
its panel's corner; the page opens on the dark one). Everything else is in two sets of tabs (`SideTabs`), so one
group of controls shows at a time and each scrolls on its own:

  - under the avatar, a tab per group of controls the avatar supports: the face
    controls (gaze, conversation state, speech level, sleep), the light each
    conversation state shows and light colors by hand (avatars drawn with
    lights: the Robot, which the page opens on), and the props, behind a second
    row of tabs: the Map Task's map, the planning card, the laptop, and the
    hologram screens, each with its examples (avatars whose plans have each),
    then the faces that show a hand and the ones with hearts (those belong to
    a face, not to the body)
  - beside it: the action buttons, the example plans, the log of everything
    sent (and how each example plan ended), and the demo's setup (the avatar,
    its resting face, and each action's hold and strength)

Side by side, the page fills the screen; stacked on a narrow screen, the avatar
stays pinned to the top as the page scrolls.

For tuning one face, the URL can pick the avatar and hold a face from the start
(`/avatar-demo?avatar=smiley&face=Ponder`), so a reload after an edit
lands right back on it.

The Robot's laptop and hologram screens look however the prop preview page
(`prop_preview/`, linked from the avatar's caption) last set them in this
browser (`utils/useStoredPropLooks`); with nothing set, they are the Robot's
own.

NOTE: `AvatarActionsGroup`, `AdminPage`, and `SideTabs` stay in `pages/admin/`
      even though this page uses them too (an agreed exception to moving shared
      UI into `components/`).

*/
import type { ReactElement                } from "react";
import      { useEffect, useRef, useState } from "react";
import      { Link, useSearchParams       } from "react-router-dom";
import        toast                         from "react-hot-toast";

// From this project
import      { btnClass                                                  } from "@/hooks/chat-listener/chat-controls/styles";
import      { useAudioPlayer                                            } from "@/hooks/live-chat/useAudioPlayer";
import      { getCapabilityProfile                                      } from "@/pages/admin/capabilities/profiles";
import        AvatarActionsGroup                                          from "@/pages/admin/components/controlGroups/AvatarActionsGroup";
import      { AdminPage                                                 } from "@/pages/admin/components/ui/AdminPage";
import type { SideTab                                                   } from "@/pages/admin/components/ui/SideTabs";
import        SideTabs                                                    from "@/pages/admin/components/ui/SideTabs";
import      { Avatar                                                    } from "@/pages/common/avatar/Avatar";
import type { AvatarHandle, ConversationState, RobotAction, SpeechPhase } from "@/pages/common/avatar/avatarRegistry";
import      { getAvatarEntry                                            } from "@/pages/common/avatar/avatarRegistry";
import      { RobotPropLooksContext                                     } from "@/pages/common/avatar/robot/props/robotPropLooks";
import      { useSpeakingAvatar                                         } from "@/pages/common/avatar/useSpeakingAvatar";
import        ActionLog                                                   from "./components/ActionLog";
import        DemoSetupGroup                                              from "./components/DemoSetupGroup";
import        FaceControlsGroup                                           from "./components/FaceControlsGroup";
import        FaceObjectsGroup                                            from "./components/FaceObjectsGroup";
import type { GazePoint                                                 } from "./components/GazePad";
import        LightsGroup                                                 from "./components/LightsGroup";
import        MapTaskGroup                                                from "./components/MapTaskGroup";
import        PlanExamplesGroup                                           from "./components/PlanExamplesGroup";
import        PlanningCardGroup                                           from "./components/PlanningCardGroup";
import        RobotPropGroup                                              from "./components/RobotPropGroup";
import        StateLightsGroup                                            from "./components/StateLightsGroup";
import      { DEMO_DEFAULT_DURATION_MS                                  } from "./utils/durationOptions";
import type { PlanExample                                               } from "./utils/planExamples";
import      { DEMO_HOLOGRAM_CONTROLS, DEMO_HOLOGRAM_EXAMPLES            } from "./utils/robotPropExamples";
import      { DEMO_LAPTOP_CONTROLS, DEMO_LAPTOP_EXAMPLES                } from "./utils/robotPropExamples";
import      { useActionLog                                              } from "./utils/useActionLog";
import      { usePlanExamples                                           } from "./utils/usePlanExamples";
import      { useSampleReply                                            } from "./utils/useSampleReply";
import      { useSimulatedSpeech                                        } from "./utils/useSimulatedSpeech";
import      { useSimulatedTurn                                          } from "./utils/useSimulatedTurn";
import      { useStoredPropLooks                                        } from "./utils/useStoredPropLooks";

// Avatar shown when the page opens
const DEMO_DEFAULT_AVATAR_ID = "robot";

// The avatar's panel: no padding, so the avatar fills it
const DEMO_AVATAR_PANEL = "relative overflow-hidden rounded-xl border border-admin-border bg-admin-panel shadow-sm h-[38dvh] lg:h-[52dvh]";

// The panel's dark backdrop: a dark wall, and a floor lit just enough for the avatar's shadow to show on it
const DEMO_DARK_BACKDROP_CSS = [
    "radial-gradient(ellipse 38% 20% at 50% 95%, rgb(255 255 255 / 0.34), transparent 72%)",
    "linear-gradient(#11141c 0%, #171b26 66%, #2f3649 100%)",
].join(", ");

// Commands "Think, then reply" sends when the reply's text arrives (each sent and logged on its own): a nod at its own
// length, and a smile held until this far into the speech, then back to Neutral
const DEMO_REPLY_CUES = [
    {kind: "animation", value: "Nod",          intoSpeechMs: null },
    {kind: "emotion",   value: "Smiling Face", intoSpeechMs: 1_500},
];


// Resting face an avatar starts on (its first option; empty for avatars without a resting picker)
function defaultResting(avatarId: string): string {
    const options = getAvatarEntry(avatarId).restingOptions;
    return (options.length > 0) ? options[0].value : "";
}


// ================================================================================
// Avatar Demo
// ================================================================================
// Show one avatar beside every control it supports
export function AvatarDemo(): ReactElement {
    // Optional starting avatar and held face from the URL (unknown avatars fall back like any model choice)
    const [searchParams] = useSearchParams();
    const startAvatarId  = getAvatarEntry(searchParams.get("avatar") ?? DEMO_DEFAULT_AVATAR_ID).id;
    const startFace      = searchParams.get("face");

    // Selected avatar, and each action's hold time and strength (held when the URL names a face)
    const [avatarId,   setAvatarId  ] = useState<string>(startAvatarId);
    const [durationMs, setDurationMs] = useState<number | null>((startFace === null) ? DEMO_DEFAULT_DURATION_MS : null);
    const [strength,   setStrength  ] = useState<number>(1);
    const avatarRef  = useRef<AvatarHandle>(null);
    const replyIdRef = useRef<number>(0);   // Each sample reply played is a new reply

    // Everything sent so far (actions, resets, and example plans with how each run ended)
    const {log, logAction, logExample, endExample, clearLog} = useActionLog();

    // Face inputs the page drives (a newly picked avatar starts from these defaults too)
    const [restingExpression, setRestingExpression] = useState<string>(defaultResting(startAvatarId));
    const [conversationState, setConversationState] = useState<ConversationState>("idle");
    const [gazePoint,         setGazePoint        ] = useState<GazePoint | null>(null);
    const [talking,           setTalking          ] = useState<boolean>(false);
    const [mouthLevel,        setMouthLevel       ] = useState<number>(0);
    const [asleep,            setAsleep           ] = useState<boolean>(false);

    // Whether the avatar sits on the dark backdrop (the page opens on it)
    const [darkBackdrop, setDarkBackdrop] = useState<boolean>(true);

    // How the Robot's props look: as the prop preview page last set them in this browser
    const propLooks = useStoredPropLooks();

    // What the selected avatar can do (the admin panel resolves the same profile)
    const entry        = getAvatarEntry(avatarId);
    const capabilities = getCapabilityProfile("webapp", avatarId);

    // Feed simulated speech into the avatar's mouth while "talking" is on
    useSimulatedSpeech(talking, (level: number): void => { avatarRef.current?.setSpeechLevel?.(level); });

    // The sample spoken reply plays through a live chat's audio player, which drives the mouth and the speech gaze
    const [speechPhase,   setSpeechPhase  ] = useState<SpeechPhase>("none");
    const [extraPauseSec, setExtraPauseSec] = useState<number>(0);   // Silence added to the reply's sentence break
    const player          = useAudioPlayer({});
    const playSampleReply = useSampleReply(player.cancelAudio, player.sendAudio);
    useSpeakingAvatar(avatarRef, player, player.systemSpeaking, true, setSpeechPhase);

    // Close the audio timeline when the page goes away
    const stopPlayer = player.stopPlayer;
    useEffect(() => stopPlayer, [stopPlayer]);

    // Hold the URL's face once the avatar is up (a 3D robot still loading its model ignores it)
    useEffect(() => {
        if (startFace !== null) avatarRef.current?.performAction({kind: "emotion", value: startFace});
    }, [startFace]);

    // --------------------------------------------------------------------------------
    // Robot Actions
    // --------------------------------------------------------------------------------
    // Send an action as a live chat would, with the chosen hold (none for "Hold") and strength
    // (a caller may pass its own hold; like any newer command, it cuts a running example short)
    const sendAction = (kind: string, value: string, holdMs: number | null = durationMs): void => {
        const action: RobotAction = (holdMs === null) ? {kind, value} : {kind, value, duration_ms: holdMs};
        examples.noteRobotAction();
        avatarRef.current?.performAction(action, strength);
        logAction(action, strength);
    };

    // Return to Neutral at once (cutting a running example plan short)
    const resetAvatar = (): void => {
        examples.noteRobotAction();
        avatarRef.current?.reset();
        logAction({kind: "reset", value: "Neutral"});
    };

    // Switch avatars: stop what's playing, and reset the page's inputs and setup (it mounts fresh)
    const changeAvatar = (id: string): void => {
        cancelTurn();
        examples.stop();
        examples.clearSetup();
        stopPlayer();

        setAvatarId(id);
        clearLog();
        setRestingExpression(defaultResting(id));
        setConversationState("idle");
        setGazePoint(null);
        setTalking(false);
        setMouthLevel(0);
        setAsleep(false);
    };

    // --------------------------------------------------------------------------------
    // Face Inputs
    // --------------------------------------------------------------------------------
    // Each control updates the page's copy and passes the value to the avatar
    const changeRestingExpression = (value: string): void            => { setRestingExpression(value);  avatarRef.current?.setRestingExpression?.(value); };
    const changeConversationState = (state: ConversationState): void => { setConversationState(state);  avatarRef.current?.setConversationState?.(state); };
    const changeGaze              = (x: number, y: number): void     => { setGazePoint({x, y});         avatarRef.current?.setGaze?.(x, y);               };
    const clearGaze               = (): void                         => { setGazePoint(null);           avatarRef.current?.clearGaze?.();                 };
    const changeMouthLevel        = (level: number): void            => { setMouthLevel(level);         avatarRef.current?.setSpeechLevel?.(level);       };

    // Simulated speech starts and stops with a closed mouth (the slider resets with it)
    const changeTalking = (on: boolean): void => {
        setTalking(on);
        setMouthLevel(0);
    };

    // A new reply's `responseId`
    const nextReplyId = (): number => {
        replyIdRef.current += 1;
        return replyIdRef.current;
    };

    // Play the sample reply as this reply, with the chosen extra pause (a missing clip shows a toast)
    const playSample = (freshTimeline: boolean, responseId: number): void => {
        playSampleReply(extraPauseSec, freshTimeline, responseId).catch((error: Error) => toast.error(error.message));
    };

    // A simulated turn: think for a moment right after the user's last word, then reply (see `useSimulatedTurn`)
    const prepareToSpeak          = (inMs: number): void => avatarRef.current?.prepareToSpeak?.(inMs);
    const sendReplyCues           = (untilVoiceMs: number): void => DEMO_REPLY_CUES.forEach(({kind, value, intoSpeechMs}) => sendAction(kind, value, (intoSpeechMs === null) ? durationMs : untilVoiceMs + intoSpeechMs));
    const {startTurn, cancelTurn} = useSimulatedTurn(changeConversationState, prepareToSpeak, sendReplyCues, player.cancelAudio, () => playSample(false, nextReplyId()), player.systemSpeaking);

    // The reply alone ends any turn or example (back to listening, leaving no thinking or speaking on)
    const playReply = (): void => {
        examples.stop();
        if (cancelTurn()) changeConversationState("listening");
        playSample(true, nextReplyId());
    };

    // A simulated turn ends any running example first
    const playTurn = (): void => {
        examples.stop();
        startTurn();
    };

    // Doze the avatar off, or wake it with its yawn (what the chat page does as the chat stops and starts)
    const changeAsleep = (on: boolean): void => {
        setAsleep(on);
        if (on) avatarRef.current?.sleep?.();
        else    avatarRef.current?.wake?.();
    };

    // --------------------------------------------------------------------------------
    // Example Plans
    // --------------------------------------------------------------------------------
    // Sent through a chat's own checks and scheduler (each run is logged with how it ended)
    const examples = usePlanExamples(avatarRef, avatarId, player, {nextId: nextReplyId, play: (responseId: number) => playSample(false, responseId)}, changeConversationState, endExample);

    // Run one (a simulated turn ends first, back to listening)
    const runExample = (example: PlanExample): void => {
        if (cancelTurn()) changeConversationState("listening");
        examples.run(example, logExample(example.name));
    };

    // Forget the session's setup (a task's, or the state lights'): the page's own conversation state and resting face count again
    const clearSetup = (): void => {
        examples.clearSetup();
        avatarRef.current?.setRestingExpression?.(restingExpression);
    };

    // Show "speaking" for the State Lights group, or leave it (only the page's own state can be "speaking")
    const showSpeaking = (on: boolean): void => changeConversationState(on ? "speaking" : "idle");

    // --------------------------------------------------------------------------------
    // Tabs
    // --------------------------------------------------------------------------------
    // Under the avatar: a tab per group of controls it supports
    const controlTabs: SideTab[] = [];
    if (entry.features.length > 0) controlTabs.push({
        id      : "face",
        label   : "Face Controls",
        content : (
            <FaceControlsGroup
                features            = {entry.features}
                conversationState   = {conversationState}
                onConversationState = {changeConversationState}
                gazePoint           = {gazePoint}
                onGaze              = {changeGaze}
                onClearGaze         = {clearGaze}
                talking             = {talking}
                onTalkingChange     = {changeTalking}
                mouthLevel          = {mouthLevel}
                onMouthLevel        = {changeMouthLevel}
                replyPlaying        = {player.systemSpeaking}
                onPlayReply         = {playReply}
                onPlayTurn          = {playTurn}
                extraPauseSec       = {extraPauseSec}
                onExtraPause        = {setExtraPauseSec}
                speechPhase         = {speechPhase}
                asleep              = {asleep}
                onAsleepChange      = {changeAsleep}
            />
        ),
    });

    // Each conversation state's light, then light colors by hand (avatars drawn with lights)
    if (entry.plans?.lights === true) controlTabs.push(
        {id: "state-lights", label: "State Lights", content: <StateLightsGroup onRun={runExample} onSpeaking={showSpeaking} onClearSetup={clearSetup} />},
        {id: "lights",       label: "Lights",       content: <LightsGroup      onRun={runExample} />},
    );

    // The props, each with its examples, behind a second row of tabs (avatars whose plans can hold each)
    const propTabs: SideTab[] = [];
    if (entry.plans?.props.includes("map" ) === true) propTabs.push({id: "map",  label: "Map",           content: <MapTaskGroup      onRun={runExample} onClearSetup={clearSetup} setupOn={examples.setupOn} />});
    if (entry.plans?.props.includes("card") === true) propTabs.push({id: "card", label: "Planning Card", content: <PlanningCardGroup onRun={runExample} onClearSetup={clearSetup} setupOn={examples.setupOn} />});

    // The Robot's own props: each one's moves by hand in button order, and its examples
    if (entry.plans?.props.includes("laptop") === true) propTabs.push({id: "laptop", label: "Laptop", content: (
        <RobotPropGroup
            controls     = {[DEMO_LAPTOP_CONTROLS.out, DEMO_LAPTOP_CONTROLS.raise, DEMO_LAPTOP_CONTROLS.lower, DEMO_LAPTOP_CONTROLS.lookAt, DEMO_LAPTOP_CONTROLS.lookUp]}
            examples     = {DEMO_LAPTOP_EXAMPLES}
            label        = "Laptop"
            onClearSetup = {clearSetup}
            onRun        = {runExample}
            putAway      = {DEMO_LAPTOP_CONTROLS.away}
            setupOn      = {examples.setupOn}
        />
    )});
    if (entry.plans?.props.includes("hologram") === true) propTabs.push({id: "hologram", label: "Hologram Screens", content: (
        <RobotPropGroup
            controls     = {[DEMO_HOLOGRAM_CONTROLS.out, DEMO_HOLOGRAM_CONTROLS.right, DEMO_HOLOGRAM_CONTROLS.left, DEMO_HOLOGRAM_CONTROLS.lookRight, DEMO_HOLOGRAM_CONTROLS.lookLeft, DEMO_HOLOGRAM_CONTROLS.readRight, DEMO_HOLOGRAM_CONTROLS.lookUp]}
            examples     = {DEMO_HOLOGRAM_EXAMPLES}
            label        = "Hologram screens"
            onClearSetup = {clearSetup}
            onRun        = {runExample}
            putAway      = {DEMO_HOLOGRAM_CONTROLS.away}
            setupOn      = {examples.setupOn}
        />
    )});

    // Hands and hearts belong to a face, not the body, so their tabs list the faces that show one (avatars with the Smiley's faces)
    if (entry.plans !== null) propTabs.push(
        {id: "hands",  label: "Hands",  content: <FaceObjectsGroup kind="hand"  capabilities={capabilities} onAction={sendAction} />},
        {id: "hearts", label: "Hearts", content: <FaceObjectsGroup kind="heart" capabilities={capabilities} onAction={sendAction} />},
    );
    if (propTabs.length > 0) controlTabs.push({id: "props", label: "Props", content: <SideTabs label="Props" tabs={propTabs} compact={true} />});

    // Beside the avatar: the same buttons as the AdminChat panel (always "connected": nothing goes over a socket),
    // the example plans (avatars that run plans), everything sent, and the demo's setup (applied as it changes)
    const sideTabs: SideTab[] = [{
        id      : "actions",
        label   : "Actions",
        content : (
            <AvatarActionsGroup
                connected    = {true}
                capabilities = {capabilities}
                pending      = {{robot_emotion: false, robot_animation: false}}
                onEmotion    = {(value: string) => sendAction("emotion",   value)}
                onAnimation  = {(value: string) => sendAction("animation", value)}
            />
        ),
    }];
    if (entry.plans !== null) sideTabs.push({id: "plans", label: "Plans", content: <PlanExamplesGroup onRun={runExample} />});
    sideTabs.push({id: "sent", label: "Sent", count: log.length, content: <ActionLog log={log} />});
    sideTabs.push({
        id      : "setup",
        label   : "Setup",
        content : (
            <DemoSetupGroup
                avatarId            = {avatarId}
                onAvatarChange      = {changeAvatar}
                restingOptions      = {entry.restingOptions}
                restingExpression   = {restingExpression}
                onRestingExpression = {changeRestingExpression}
                durationMs          = {durationMs}
                onDurationChange    = {setDurationMs}
                strength            = {strength}
                onStrengthChange    = {setStrength}
                onReset             = {resetAvatar}
            />
        ),
    });

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <AdminPage bottomSpace={false}>
            {/* Side by side, the page fills the screen exactly (each tab's panel scrolls inside it) */}
            <div className="grid grid-cols-1 gap-x-5 gap-y-3 py-3 lg:h-dvh lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_minmax(0,1fr)]">
                {/* -------------------------------------------------------------------------------- */}
                {/* Avatar */}
                {/* -------------------------------------------------------------------------------- */}
                {/* Pinned to the top of the screen while stacked (its backdrop hides the controls scrolling under it) */}
                <div className="sticky top-0 z-20 bg-admin-surface pb-1 lg:static lg:col-start-1 lg:row-start-1 lg:p-0">
                    {/* The page's name, as the panel's caption */}
                    <div className="mb-1 flex flex-wrap items-baseline gap-x-2 px-1 text-xs text-admin-subtext">
                        <span className="font-semibold text-admin-text">Avatar Demo</span>
                        <span>Try each avatar's behaviors outside of a live chat.</span>
                        <Link className="ml-auto" to="/avatar-demo/props">{propLooks.changed ? "Prop previews (the Robot's props have your settings)" : "Prop previews"}</Link>
                    </div>

                    <div className={DEMO_AVATAR_PANEL} style={darkBackdrop ? {background: DEMO_DARK_BACKDROP_CSS} : undefined}>
                        <RobotPropLooksContext.Provider value={propLooks.looks}>
                            <Avatar model={avatarId} zoom="body" ref={avatarRef} />
                        </RobotPropLooksContext.Provider>
                        <button className={`${btnClass(false, "secondary")} absolute top-2 right-2`} onClick={() => setDarkBackdrop(!darkBackdrop)}>{darkBackdrop ? "Light background" : "Dark background"}</button>
                    </div>
                </div>

                {/* -------------------------------------------------------------------------------- */}
                {/* Controls Under the Avatar */}
                {/* -------------------------------------------------------------------------------- */}
                {/* A new avatar starts on its first tab (its tabs may not be the same) */}
                <div className="lg:min-h-0 lg:col-start-1 lg:row-start-2">
                    {(controlTabs.length > 0) ? <SideTabs key={avatarId} label="Avatar controls" tabs={controlTabs} /> : null}
                </div>

                {/* -------------------------------------------------------------------------------- */}
                {/* Actions, Plans, Log, and Setup */}
                {/* -------------------------------------------------------------------------------- */}
                <div className="lg:min-h-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
                    <SideTabs label="Actions, plans, log, and setup" tabs={sideTabs} />
                </div>
            </div>
        </AdminPage>
    );
}
