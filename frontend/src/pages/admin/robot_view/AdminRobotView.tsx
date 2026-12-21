/* Robot view: a robot's camera, controls, and telemetry beside its live chat.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/AdminRobotView`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Opened from the Robot view link on a Buddy session's monitor page. The page has
two halves. The robot half (`RobotConsole`) runs on a second socket for the
robot's media: the latency bar, the camera, and the robot's controls. The chat
half runs on the usual listener socket: a short chat history, and tabs under it
that start on an empty one, so that area stays clear until it is wanted. The
tabs hold the telemetry (the one tab fed by the robot half: every reading, the
video stream's numbers, and the connection details), the chat controls, the
avatar actions, and the biomarkers.

On a wide window, a switch in the camera's header picks one of three display
modes (`RobotConsole`): the chat column beside the camera, under it beside
Robot Controls, or below a camera that fills the window, beside the room map.
The choice is kept here, since the chat column changes with it: away from the
camera's side, its history becomes a tab. Every visit starts in the default
mode, and a narrower window always shows that one.

The page has its own look, white with neutral grays, so panels and warnings
stand out during testing. Tailwind's admin colors are CSS variables, so setting
them on the page's root restyles every admin component it reuses.

NOTE: The listener wiring is copied from `AdminChat.tsx` on purpose, so the
      experiment leaves that page untouched. If this graduates, both pages
      should share one hook.

*/
import type { ReactElement     } from "react";
import      { useRef, useState } from "react";
import      { useParams        } from "react-router-dom";

// From this project
import type { CommandAck, ControlState } from "@/hooks/chat-listener/chat-controls/types";
import      { useCommandAcks           } from "@/hooks/chat-listener/chat-controls/useCommandAcks";
import type { SessionInfo              } from "@/hooks/chat-listener/data_utils/sessionData";
import      { useLocalBiomarkers       } from "@/hooks/chat-listener/data_utils/useLocalBiomarkers";
import        useChatListener            from "@/hooks/chat-listener/useChatListener";
import      { useLocalChatSession      } from "@/hooks/live-chat";
import      { getCapabilityProfile     } from "@/pages/admin/capabilities/profiles";

// Admin components (reused)
import      { SessionHeader      } from "@/pages/admin/components/admin_header/SessionHeader";
import type { StreamStatus       } from "@/pages/admin/components/admin_header/StatusComponents";
import      { BiomarkerPanel     } from "@/pages/admin/components/common/BiomarkerPanel";
import        AvatarActionsGroup   from "@/pages/admin/components/controlGroups/AvatarActionsGroup";
import type { SideTab            } from "@/pages/admin/components/ui/SideTabs";
import        SideTabs             from "@/pages/admin/components/ui/SideTabs";

// Robot view
import        ChatControlsTab    from "./components/ChatControlsTab";
import        ChatHistoryPanel   from "./components/ChatHistoryPanel";
import        RobotConsole       from "./components/RobotConsole";
import        RobotHeaderPills   from "./components/RobotHeaderPills";
import type { InputModeState   } from "./components/RobotStatePanel";
import        TelemetryPanel     from "./components/TelemetryPanel";
import type { DisplayMode      } from "./components/VideoFeed";
import      { useWideLayout    } from "./useWideLayout";

// The page's own colors: white and neutral grays, with blue for what is selected
const ROBOT_VIEW_THEME = [
    "[--color-admin-surface:#ffffff]",
    "[--color-admin-panel:#ffffff]",
    "[--color-admin-muted:#f4f4f5]",
    "[--color-admin-muted2:#fafafa]",
    "[--color-admin-border:#e4e4e7]",
    "[--color-admin-borderStrong:#d4d4d8]",
    "[--color-admin-text:#18181b]",
    "[--color-admin-subtext:#52525b]",
    "[--color-admin-accent:#2563eb]",
    "[--color-admin-accent2:#1d4ed8]",
    "[--color-admin-accentSoft:#dbeafe]",
].join(" ");


// ================================================================================
// Admin Robot View
// ================================================================================
// Watch a robot's camera and telemetry, move its head and wheels, and monitor its live chat
export function AdminRobotView(): ReactElement {
    // Session info, messages, and biomarker scores from the listener socket
    const [sessionInfo, setSessionInfo] = useState<SessionInfo | null>(null);
    const { session, setMessages, pushMessageObj } = useLocalChatSession();
    const { series,  setScores,   pushScoreRows  } = useLocalBiomarkers ();

    // Chat control state, and the input mode the robot's chat socket reports
    const [streamStatus, setStreamStatus] = useState<StreamStatus>("active");
    const [inputMode,    setInputMode   ] = useState<InputModeState | null>(null);
    const [controlState, setControlState] = useState<ControlState>({listening: "active", response_mode: "automatic", recording_enabled: false, features: {}, prop: ""});

    // Ack routing (useCommandAcks registers a handler; useChatListener calls it)
    const ackHandlerRef      = useRef<(ack: CommandAck) => void>((): void => {});
    const registerAckHandler = (fn: (ack: CommandAck) => void): void => { ackHandlerRef.current = fn; };

    // --------------------------------------------------------------------------------
    // Listener Socket (wired as in AdminChat)
    // --------------------------------------------------------------------------------
    const { id } = useParams();
    const { send, connected, lastEventAt } = useChatListener({
        session_id        : id,
        enabled           : true,
        setSessionInfo    : setSessionInfo,
        setHistMessages   : (data) => { setMessages   (data); },
        setHistBiomarkers : (data) => { setScores     (data); },
        addNewMessage     : (data) => { pushMessageObj(data); },
        addNewBiomarkers  : (data) => { pushScoreRows (data); },

        // Commands and the state they confirm
        onCommandAck      : (ack) => { ackHandlerRef.current(ack); },
        onStreamStatus    : (st ) => { setStreamStatus(st.status); },
        onRecordingStatus : (st ) => { setControlState((s: ControlState): ControlState => ({...s, recording_enabled: st.enabled})); },
        onControlState    : (st ) => {
            setControlState({listening: st.listening, response_mode: st.response_mode, recording_enabled: st.recording_enabled, features: st.features, prop: st.prop});

            // Only the robot's own commands carry the input mode (after its capability probe)
            if ((typeof st.input_mode === "string") && (typeof st.input_mode_revision === "number")) setInputMode({mode: st.input_mode, revision: st.input_mode_revision});
        },
    });

    // Every chat control's commands, with the buttons' pending flags
    const { pending, actions } = useCommandAcks({connected, send, controlState, setControlState, registerAckHandler});
    const capabilities         = getCapabilityProfile(sessionInfo?.source, sessionInfo?.avatarModel);

    // --------------------------------------------------------------------------------
    // Chat Tabs
    // --------------------------------------------------------------------------------
    // The display mode picked in the camera's header (a narrower window always shows the default one)
    const [picked, setPicked] = useState<DisplayMode>("default");
    const wideWindow          = useWideLayout();
    const mode                = wideWindow ? picked : "default";

    // The chat column is beside the camera only in the default mode on a wide window
    const beside = wideWindow && (mode === "default");

    // An empty tab or the chat history first, then telemetry, chat controls, avatar actions, and biomarkers
    const history = <ChatHistoryPanel messages={session.messages} startTsUnix={sessionInfo?.startTs ?? null} streamStatus={streamStatus} />;
    const tabs: SideTab[] = [
        // Beside the camera: an empty tab, under the history's panel. Elsewhere the history, filling its tab
        // (except below 900 px, where the chat column has no set height: there the history keeps 300 px)
        beside ? {id: "none", label: "None", content: null} : {id: "history", label: "History", fill: true, content: <div className="h-[300px] min-[900px]:h-full">{history}</div>},
        {
            id      : "telemetry",
            label   : "Telemetry",
            content : <TelemetryPanel inputMode={inputMode} />,
        },
        {
            id      : "chat",
            label   : "Chat",
            content : <ChatControlsTab connected={connected} chatType={sessionInfo?.chat_type ?? ""} controlState={controlState} pending={pending} actions={actions} featuresLocked={(sessionInfo !== null) && (typeof sessionInfo.study_step === "number")} />,
        },
        {
            id      : "avatar",
            label   : "Avatar",
            content : <AvatarActionsGroup connected={connected} capabilities={capabilities} pending={{robot_emotion: pending.robot_emotion, robot_animation: pending.robot_animation}} onEmotion={actions.robotEmotion} onAnimation={actions.robotAnimation} />,
        },
        {
            id      : "biomarkers",
            label   : "Biomarkers",
            count   : series.points.length,
            content : <div className="rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden"><BiomarkerPanel series={series} windowSeconds="all" /></div>,
        },
    ];

    // The page's header, which RobotConsole puts at the top of the first screen
    const header = (
        <SessionHeader
            title         = "Robot View"
            sessionId     = {id}
            username      = {sessionInfo?.username ?? "unknown_username"}
            source        = {sessionInfo?.source   ?? "unknown"}
            mode          = "listener"
            wsState       = {connected ? "connected" : "disconnected"}
            inactive_chat = {false}
            pills         = {<RobotHeaderPills streamStatus={streamStatus} lastEventAt={lastEventAt} connected={connected} />}
        />
    );

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <div className={`min-h-screen flex flex-col bg-admin-surface text-admin-text ${ROBOT_VIEW_THEME}`}>
            {/* -------------------------------------------------------------------------------- */}
            {/* Robot Half, Around the Chat Column */}
            {/* -------------------------------------------------------------------------------- */}
            <RobotConsole sessionId={id} header={header} mode={mode} onMode={setPicked}>
                <div className="h-full min-h-0 flex flex-col gap-3">
                    {/* The chat history (a tab instead, when the column is not beside the camera) */}
                    {beside ? <div className="shrink-0 h-[300px]">{history}</div> : null}

                    {/* The tabs start over on their first one when the layout changes, since that tab is not the same */}
                    <div className="flex-1 min-h-0"><SideTabs key={beside ? "beside" : "elsewhere"} label="Side panel" tabs={tabs} /></div>
                </div>
            </RobotConsole>
        </div>
    );
}
