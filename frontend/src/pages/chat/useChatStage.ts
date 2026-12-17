/* One live chat as a participant's page holds it: what shows, and its buttons.
--------------------------------------------------------------------------------
`@frontend/src/pages/chat/useChatStage`

The chat page and a study session's chat step both run a chat through this
hook, and draw it with `components/ChatStage`. It keeps what the participant
sees (their last words, the latest reply, their task card, and what the task
revealed as it ended), where the chat is (started, the microphone on, ending,
over), and its numbers for an end bar (`useChatStats`). It runs the chat itself
through `useLiveChat`, and keeps the avatar in step with it (`useChatAvatar`).

The first start fixes the setup the socket sends (the avatar, and whether
subtitles are on), which a task chat's run saves as the chat's setup. A later
change of the page's subtitles never changes it: the socket reopens whenever
its URL changes, so its query must stay as it was while the chat runs. The page
says what the rest of the query is (`query`): the chat type's own parameters,
or the study step the chat runs as.

Ending asks first. The page shows its own question while `askingToEnd` is set
(the chat is paused meanwhile), and answers it with `confirmEnd` or
`cancelEnd`. Nothing here leaves the page when the chat ends, however it ends:
`chatOver` is set, and the page swaps the controls for its own end bar.

A page in debug mode also hears each command's ack, each reply's timing, and
each voice the voice detector hears start and stop, times the round trip to the
backend, and can hide the cues in its browser.

*/
import type { RefObject                   } from "react";
import      { useEffect, useRef, useState } from "react";

// From this project
import type { CommandAck, ControlState  } from "@/hooks/chat-listener/chat-controls/types";
import type { ReplyTimingFrame          } from "@/hooks/live-chat/debugFrames";
import type { TaskCard                  } from "@/hooks/live-chat/taskCardFrame";
import type { TaskReveal                } from "@/hooks/live-chat/taskRevealFrame";
import        useLiveChat                 from "@/hooks/useLiveChat";
import type { AvatarHandle, RobotAction } from "@/pages/common/avatar/avatarRegistry";
import type { ChatStartSetup            } from "./chatModes";
import      { CHAT_PATH                 } from "./chatModes";
import      { useChatAvatar             } from "./useChatAvatar";
import type { ChatStats                 } from "./useChatStats";
import      { useChatStats              } from "./useChatStats";

// One chat, as its page and `ChatStage` read it
export type ChatStageState = {
    // What the participant sees
    avatarRef      : RefObject<AvatarHandle | null>;   // The stage's avatar
    heard          : string | null;                    // Their last words (null before they speak)
    reply          : string | null;                    // The avatar's latest reply (null before its first)
    awaitingReply  : boolean;                          // From their finished utterance until the reply starts
    systemSpeaking : boolean;                          // Reply speech is playing
    taskCard       : TaskCard | null;                  // Their task card (null until the first one comes)
    reveal         : TaskReveal | null;                // What the task revealed as it ended (null until then)

    // Where the chat is
    started        : boolean;     // Started at least once
    recording      : boolean;     // The microphone is on
    adminRecording : boolean;     // An admin set the chat's audio to be kept
    chatEnding     : boolean;     // The chat is ending: the participant ended it, or the backend did
    chatOver       : boolean;     // The socket closed: the chat is over
    stats          : ChatStats;   // Its length and numbers, for an end bar

    // What the buttons do
    startChat   : (avatar: string) => void;   // Start the chat, or resume it (the first start sends the avatar shown)
    pauseChat   : () => void;                 // Pause it
    askToEnd    : () => void;                 // Ask whether to end it (it is paused meanwhile)
    askingToEnd : boolean;                    // That question is showing
    cancelEnd   : () => void;                 // The answer was no
    confirmEnd  : () => void;                 // The answer was yes: end the chat

    // The task view, and commands
    clearTaskCard : () => void;                                              // Forget the task card (the page picked another chat type)
    controlState  : ControlState | null;                                     // The backend's latest control state (null until the first ack)
    sendCommand   : (name: string, data?: Record<string, unknown>) => void;  // Send one command on the chat's socket
};


// ================================================================================
// Chat Stage
// ================================================================================
// Run one chat, and keep what its page shows and where it is
export function useChatStage({model, subtitles, query, onCommandAck, onReplyTiming, onVoiceActivity, onLatency, pingMs = null, hideCues = false}: {
    // The chat
    model     : string | null;                              // The avatar showing (null while the settings load)
    subtitles : boolean;                                    // Whether the caption shows now (the first start sends it)
    query     : (setup: ChatStartSetup | null) => string;   // The socket's query: what the chat is, with its setup once it has started

    // What a page in debug mode adds
    onCommandAck?    : ((ack: CommandAck) => void) | undefined;           // A command's ack arrived
    onReplyTiming?   : ((timing: ReplyTimingFrame) => void) | undefined;  // A reply's timing arrived
    onVoiceActivity? : ((voice: boolean) => void) | undefined;            // The voice detector heard a voice start (true) or stop
    onLatency?       : ((ms: number) => void) | undefined;                // A ping's round trip came back, in ms
    pingMs?          : number | null | undefined;                         // Time the round trip this often (null: never)
    hideCues?        : boolean | undefined;                               // Keep the backend's cues off the avatar
}): ChatStageState {
    const avatarRef = useRef<AvatarHandle>(null);

    // The avatar and subtitles as the chat first started (null until then), which the socket sends
    const [startSetup, setStartSetup] = useState<ChatStartSetup | null>(null);

    // What the participant sees: their words, the latest reply, their task card, and the reveal
    const [heard,         setHeard        ] = useState<string     | null>(null);
    const [reply,         setReply        ] = useState<string     | null>(null);
    const [taskCard,      setTaskCard     ] = useState<TaskCard   | null>(null);
    const [reveal,        setReveal       ] = useState<TaskReveal | null>(null);
    const [awaitingReply, setAwaitingReply] = useState(false);   // From the participant's finished utterance until the reply starts (the avatar's "thinking" look)

    // Where the chat is: started once, the microphone on, an admin keeping the audio, and asking to end
    const [started,        setStarted       ] = useState(false);
    const [recording,      setRecording     ] = useState(false);
    const [adminRecording, setAdminRecording] = useState(false);
    const [askingToEnd,    setAskingToEnd   ] = useState(false);

    // The chat's length and numbers, for an end bar
    const { stats, noteStart, noteMessage, noteEnd } = useChatStats();

    // --------------------------------------------------------------------------------
    // Live Chat
    // --------------------------------------------------------------------------------
    // The participant finished an utterance (the backend's transcript): the avatar starts thinking
    const onUserUtterance = (text: string): void => { setHeard(text); setAwaitingReply(true); };

    // The avatar's reply arrived
    const onSystemUtterance = (text: string): void => { setReply(text); };

    // Backend `robot_action` frames: {kind, value, duration_ms} (each avatar acts them out its own way)
    const onRobotAction = (data: RobotAction): void => { avatarRef.current?.performAction(data); };

    const { start, stop, save, chatEnding, chatOver, systemSpeaking, readSpeechLoudness, readSpeechRemaining, controlState, sendCommand } = useLiveChat({
        onUserUtterance,
        onSystemUtterance,
        onScores           : () => {},
        onRobotAction,
        onTaskCard         : setTaskCard,
        onTaskReveal       : setReveal,
        onCommittedMessage : noteMessage,
        onReplyCutOff      : setReply,
        onChatClosed       : () => { setRecording(false); setAskingToEnd(false); noteEnd(); },
        onChatPaused       : () => { setRecording(false); },
        onChatResumed      : () => { setRecording(true ); },
        onRecordingStatus  : (enabled: boolean) => { setAdminRecording(enabled); },
        wsPath             : CHAT_PATH,
        extraQuery         : query(startSetup),
        avatarRef,
        avatarModel        : model,
        onCommandAck,
        onReplyTiming,
        onVoiceActivity,
        onLatency,
        pingMs,
        hideCues,
    });

    // --------------------------------------------------------------------------------
    // Buttons
    // --------------------------------------------------------------------------------
    // Start or resume (the first start fixes the setup the socket sends), pause, and end
    // (ending asks first; the page stays put, and its end bar comes once the socket closes)
    const startChat  = (avatar: string): void => { if (!started) setStartSetup({avatar, subtitles}); start(); setRecording(true); setStarted(true); noteStart(); };
    const pauseChat  = (): void => { stop (); setRecording(false); };
    const confirmEnd = (): void => { save (); setAskingToEnd(false); };
    const askToEnd   = (): void => { setAskingToEnd(true); if (recording) pauseChat(); };

    // A reply that starts playing, or a chat that stops, ends the wait for a reply
    useEffect(() => { if (systemSpeaking || !recording) setAwaitingReply(false); }, [systemSpeaking, recording]);

    // Doze while stopped, and follow the conversation while running
    useChatAvatar(avatarRef, model, {running: recording, systemSpeaking, awaitingReply}, {readSpeechLoudness, readSpeechRemaining});

    return {
        avatarRef, heard, reply, awaitingReply, systemSpeaking, taskCard, reveal,
        started, recording, adminRecording, chatEnding, chatOver, stats,
        startChat, pauseChat, askToEnd, askingToEnd, confirmEnd,
        cancelEnd     : (): void => setAskingToEnd(false),
        clearTaskCard : (): void => setTaskCard(null),
        controlState, sendCommand,
    };
}
