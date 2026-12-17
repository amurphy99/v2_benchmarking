/* Admin page for monitoring and steering one participant's live chat.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/AdminChat`

This page is where admin users can monitor and interact with a users live chat
session in real time. It receives live updates for the current chat's transcript
and biomarkers. It also has a series of "pills" in the header area where we
receive other information about the chat like the duration, time since the last
message, pause/active status from the user, and status of our own connection
with the backend.

The transcript fills the main area and scrolls on its own. Under it sit the
chat controls: pausing automatic responses (to allow more user messages to
build up before the assistant responds), sending commands for it to respond
immediately, a text box for admin users to have the bot say whatever they want,
the recording toggle, and (for a chat type that has them) switches for its
shared features, which hold for the rest of the chat. A chat that runs as a
study session's step shows those switches but can't change them: the step set
them.

The header's End chat button ends the chat normally after asking: the
participant's page is told, and its chat closes. It is how a researcher ends a
study task that should stop.

The side column has tabs. "Avatar" holds the buttons for the avatar or robot
actions, which change based on the "source" attribute of the ChatSession we are
listening in on (the web interface with a virtual avatar, or either of the two
robots we also have configured to work with our system), such as expressions
(e.g. happy, sad, thinking) or movements (e.g. nodding yes or no). A chat type
that sends a task view gets its own tab ("Map" for the Map Task: both maps and
where the avatar has been). "Timing" shows each reply's stages and the waits
the participant heard (the latest one is also a header pill), from the
backend's `reply_timing` frames. "Biomarkers" holds the live biomarker scores,
and shows only when the participant's chats run biomarkers.

On a wide screen the page fits the window and only the panels scroll; on a
narrow one everything stacks and the page itself scrolls.

*/
import { useState, useRef       } from "react";
import { LuSquare               } from "react-icons/lu";
import { useNavigate, useParams } from "react-router-dom";

// Hooks for the WebSocket connection and the commands sent through it
import   useChatListener    from "@/hooks/chat-listener/useChatListener";
import { useCommandAcks   } from "@/hooks/chat-listener/chat-controls/useCommandAcks";

// Command types
import type { ControlState, CommandAck } from "@/hooks/chat-listener/chat-controls/types";
import type { StreamStatus } from "./components/admin_header/StatusComponents";

// Which robot actions the monitored frontend can perform
import { getCapabilityProfile } from "./capabilities/profiles";

// Data received from the backend
import      { SessionInfo              } from "@/hooks/chat-listener/data_utils/sessionData";
import      { useLocalChatSession      } from "@/hooks/live-chat";
import      { useLocalBiomarkers       } from "@/hooks/chat-listener/data_utils/useLocalBiomarkers";
import type { TaskMonitor              } from "@/hooks/chat-listener/data_utils/taskMonitor";
import      { hasProp                  } from "@/pages/chat/chatModes";
import      { TIMING_LABELS            } from "@/pages/common/debug/debugLabels";
import      { formatMs, useChatTimings } from "@/pages/common/debug/useChatTimings";

// Components
import { SessionHeader       } from "./components/admin_header/SessionHeader";
import { ChatMessages        } from "./components/common/ChatMessages";
import { AdminControlsPanel  } from "./components/AdminControlsPanel";
import { LiveSidePanel       } from "./components/LiveSidePanel";
import { LiveTimingPanel     } from "./components/LiveTimingPanel";
import { MapTaskMonitorPanel } from "./components/MapTaskMonitorPanel";
import { Pill                } from "./components/ui/Pill";
import { AdminButton         } from "./components/ui/AdminButton";  // Experimental Buddy media (Robot view link)

// Misc. Helpers
import { makeSampleMessage, makeSampleBiomarkerEvent } from "@/hooks/chat-listener/data_utils/adminChatSamples";

// What the End chat button asks first
const END_CHAT_QUESTION = "End this chat now? The participant's chat closes, as if they had ended it themselves.";

// ================================================================================
// AdminChat -- Monitor a participant's ChatSession in real time
// ================================================================================
// On a wide screen the page is a fixed-viewport layout so the controls always stay
// on screen (no page-level scrolling): the transcript and the side column each
// scroll internally, and the chat controls sit under the transcript.
export function AdminChat() {
    // SessionInfo sent initially by the backend
    const [sessionInfo, setSessionInfo] = useState<SessionInfo | null>(null);

    // Chat Messages & Biomarker Scores
    const { session, setMessages, pushMessageObj, cutOffMessage } = useLocalChatSession();
    const { series,  setScores,   pushScoreObj, pushScoreRows } = useLocalBiomarkers ();

    // The chat type's task view (the Map Task's maps), null until one arrives
    const [taskMonitor, setTaskMonitor] = useState<TaskMonitor | null>(null);

    // Each reply's timing, and the numbers worked out from it
    const { timings, replies, noteReplyTiming } = useChatTimings();

    // --------------------------------------------------------------------------------
    // WebSocket Setup
    // --------------------------------------------------------------------------------
    // Received on page load
    const { id } = useParams();

    // Connect
    const { send, connected, lastEventAt, latencyMs } = useChatListener({
        session_id        : id,
        enabled           : true,
        setSessionInfo    : setSessionInfo,
        setHistMessages   : (data) => { setMessages   (data) },
        setHistBiomarkers : (data) => { setScores     (data) },
        addNewMessage     : (data) => { pushMessageObj(data) },
        addNewBiomarkers  : (data) => { pushScoreRows (data) },

        // For admin commands
        onCommandAck      : (ack)  => { ackHandlerRef.current(ack); },
        onStreamStatus    : (st)   => { setStreamStatus(st?.status ?? "active"); },
        onControlState    : (st)   => {
            setControlState((s) => ({
                listening         : st?.listening         ?? s.listening,
                response_mode     : st?.response_mode     ?? s.response_mode,
                recording_enabled : st?.recording_enabled ?? s.recording_enabled,
                features          : st?.features          ?? s.features,
                prop              : st?.prop              ?? s.prop,
            }));
        },
        onRecordingStatus : (st)   => {
            setControlState((s) => ({...s, recording_enabled: st?.enabled ?? s.recording_enabled}));
        },
        onTaskMonitor     : setTaskMonitor,
        onReplyTiming     : noteReplyTiming,
        onReplyCutOff     : cutOffMessage,
    });

    // [DEBUGGING] Sample Data Methods
    // TODO: I think we can delete these? There are multiple other places we have to look around for though...
    const [isUserRole, setIsUserRole] = useState<boolean>(true);
    function addSampleMessage       () {pushMessageObj(makeSampleMessage(isUserRole)); setIsUserRole((prev) => !prev);}
    function addSampleBiomarkerScore() {  pushScoreObj(makeSampleBiomarkerEvent()); }

    // Stream status (reflects user's chat state: active | paused | ended)
    const [streamStatus, setStreamStatus] = useState<StreamStatus>("active");

    // --------------------------------------------------------------------------------
    // Control state (command success/failure confirmed by backend acks)
    // --------------------------------------------------------------------------------
    const [controlState, setControlState] = useState<ControlState>({
        listening         : "active",
        response_mode     : "automatic",
        recording_enabled : false,
        features          : {},
        prop              : "",
    });

    // Ack routing (useCommandAcks registers a handler; useChatListener calls it)
    const ackHandlerRef      = useRef<(ack: CommandAck) => void>(() => {});
    const registerAckHandler = (fn:   (ack: CommandAck) => void) => { ackHandlerRef.current = fn; };

    // Every control's commands, with the buttons' pending flags (shared by the controls row and the side column)
    const { pending, actions } = useCommandAcks({connected, send, controlState, setControlState, registerAckHandler});

    // Which action buttons to offer, based on what the monitored frontend can actually do.
    // `avatarModel` only matters for the webapp, where the avatar is a per-user setting.
    const capabilities = getCapabilityProfile(sessionInfo?.source, sessionInfo?.avatarModel);

    // The side column's chat-specific tabs: the task view this chat type sends, and biomarkers when the chat runs them (or has scores)
    const taskTab        = (taskMonitor?.kind === "map_task") ? {label: "Map", panel: <MapTaskMonitorPanel view={taskMonitor} />} : null;
    const showBiomarkers = (sessionInfo?.run_biomarkers === true) || (series.points.length > 0);

    // Experimental Buddy media: link to the robot view (see backend/chat_app/websocket/experimental/buddy/README.md)
    const navigate        = useNavigate();
    const robotViewButton = (sessionInfo?.source === "buddyrobot") ? <AdminButton size="sm" variant="outline" onClick={() => navigate(`/admin/chat/${id}/robot`)}>Robot view</AdminButton> : null;

    // The participant's latest wait for a reply, and the chat's average (once a reply's audio has started)
    const delayPill = (timings.delay.last !== null) ? <Pill label={TIMING_LABELS.delay.label} value={`${formatMs(timings.delay.last)} · typical ${formatMs(timings.delay.typical)}`} /> : null;

    // End the chat normally, after asking (nothing is left to end once the participant's side closed)
    const endChat       = (): void => { if (window.confirm(END_CHAT_QUESTION)) actions.endChat(); };
    const endChatButton = <AdminButton disabled={!connected || pending.end_chat || (streamStatus === "ended")} iconLeft={<LuSquare aria-hidden="true" size={14} />} onClick={endChat} size="sm" variant="outline">{pending.end_chat ? "Ending..." : "End chat"}</AdminButton>;

    // A study step's chat keeps its step's feature switches and prop level (the frame names the step)
    const featuresLocked = (sessionInfo !== null) && (typeof sessionInfo.study_step === "number");

    // The chat's type, for what its avatar's prop can be set to ("" until the page is told)
    const chatType = sessionInfo?.chat_type ?? "";

    // ================================================================================
    // UI Components
    // ================================================================================
    return (
        <div className="min-h-screen lg:h-screen flex flex-col bg-admin-surface text-admin-text lg:overflow-hidden">
            {/* Page Header */}
            <SessionHeader
                title         = "Monitor Live Chat Session"
                sessionId     = {id}
                username      = {sessionInfo?.username ?? "unknown_username"}
                source        = {sessionInfo?.source   ?? "unknown"}
                mode          = "listener"
                wsState       = {connected ? "connected" : "disconnected"}
                lastEventAt   = {lastEventAt}
                latencyMs     = {latencyMs}
                startTsUnix   = {sessionInfo?.startTs      ?? null}
                chatRun       = {sessionInfo}
                messageCount  = {session.messages.length}
                streamStatus  = {streamStatus}
                inactive_chat = {false}
                rightActions  = {<>{delayPill}{robotViewButton}{endChatButton}</>}
            />

            {/* -------------------------------------------------------------------------------- */}
            {/* Page Body */}
            {/* -------------------------------------------------------------------------------- */}
            <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[minmax(0,1fr)] gap-4 px-4 md:px-6 pt-3 pb-4">
                {/* Transcript (fills the column and scrolls internally) with the chat controls under it */}
                <div className="min-h-0 flex flex-col gap-3">
                    <div className="h-[60vh] lg:h-auto lg:flex-1 min-h-0 rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden flex flex-col">
                        <ChatMessages messages={session.messages} />
                    </div>
                    <div className="shrink-0">
                        <AdminControlsPanel
                            connected            = {connected}
                            chatType             = {chatType}
                            controlState         = {controlState}
                            pending              = {pending}
                            actions              = {actions}
                            featuresLocked       = {featuresLocked}
                            onAddSampleMessage   = {addSampleMessage}
                            onAddSampleBiomarker = {addSampleBiomarkerScore}
                        />
                    </div>
                </div>

                {/* Side column: the avatar's action buttons and the biomarker scores */}
                <LiveSidePanel
                    connected        = {connected}
                    capabilities     = {capabilities}
                    pendingEmotion   = {pending.robot_emotion}
                    pendingAnimation = {pending.robot_animation}
                    onEmotion        = {actions.robotEmotion}
                    onAnimation      = {actions.robotAnimation}
                    taskTab          = {taskTab}
                    timingPanel      = {<LiveTimingPanel replies={replies} timings={timings} withProp={hasProp(chatType)} />}
                    showBiomarkers   = {showBiomarkers}
                    series           = {series}
                />
            </main>
        </div>
    );
}
