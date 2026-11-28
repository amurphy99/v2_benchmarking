import type { ReplyTimingFrame } from "@/hooks/live-chat/debugFrames";
import      { parseReplyTiming } from "@/hooks/live-chat/debugFrames";
import type { TaskMonitor      } from "../data_utils/taskMonitor";
import      { parseTaskMonitor } from "../data_utils/taskMonitor";
import type { WsEnvelope       } from "./types";

// ================================================================================
// Handle incoming messages from the backend
// ================================================================================
export function createWsRouter({
    // State setters (owned by the main hook)
    setLastEventAt,
    setLatencyMs,

    // Handlers (from handlersRef.current + onCommandAck/onControlState)
    getHandlers,
    onCommandAck,
    onControlState,
    onStreamStatus,
    onRecordingStatus,
    onTaskMonitor,
    onReplyTiming,
    onReplyCutOff,
}: {
    setLastEventAt : (d: Date         ) => void;
    setLatencyMs   : (n: number | null) => void;

    getHandlers: () => {
        setSessionInfo    : (d: any) => void;
        setHistMessages   : (d: any) => void;
        setHistBiomarkers : (d: any) => void;
        addNewMessage     : (d: any) => void;
        addNewBiomarkers  : (d: any) => void;
    };

    onCommandAck      : (ack     : any) => void;
    onControlState    : (state   : any) => void;
    onStreamStatus    : (status  : any) => void;
    onRecordingStatus : (status  : any) => void;
    onTaskMonitor     : (view    : TaskMonitor     ) => void;   // The chat type's task panel view (checked first)
    onReplyTiming     : (timing  : ReplyTimingFrame) => void;   // One reply's timing (checked first; again once its audio started)
    onReplyCutOff     : (messageId: number, content: string) => void;   // A reply's audio was cut off: the words of it the user heard (checked first)
}) {
    return function onMessage(event: MessageEvent) {
        // Parse the initial event
        let response: WsEnvelope<any>;
        try   { response = JSON.parse(event.data); } 
        catch { console.warn("WS message not JSON:", event.data); return; }
        const { type, data } = response;

        // Handle latency pong
        if (type === "pong") {
              const clientTs = typeof response.client_ts === "number"
                    ? response     .client_ts : typeof (data as any)?.client_ts === "number"
                    ? (data as any).client_ts : null;
            if (clientTs != null) setLatencyMs(Date.now() - clientTs);
            return;
        }

        // console.log(event);

        // Update the last event (for real data or acks only)
        setLastEventAt(new Date());

        // Current handlers
        const h = getHandlers();

        // Call the respective method based on the event type
        if      (type === "session_info"     ) h.setSessionInfo   (data);
        else if (type === "message_history"  ) h.setHistMessages  (data);
        else if (type === "biomarker_history") h.setHistBiomarkers(data);
        else if (type === "message"          ) h.addNewMessage    (data);
        else if (type === "biomarker_scores" ) h.addNewBiomarkers (data);

        // Confirmations from the backend following commands
        else if (type === "command_ack"      )   onCommandAck     (data);
        else if (type === "control_state"    )   onControlState   (data);
        else if (type === "stream_status"    )   onStreamStatus   (data);
        else if (type === "recording_status" )   onRecordingStatus(data);

        // The chat type's task panel view, dropped whole when it isn't one this page can show
        else if (type === "task_monitor") {
            const view = parseTaskMonitor(data);
            if (view !== null) onTaskMonitor(view);
            else               console.warn("Dropped a task_monitor frame this page can't show");
        }

        // One reply's timing (`CLIENT_PROTOCOL.md` §3.9), dropped whole when it doesn't match
        else if (type === "reply_timing") {
            const timing = parseReplyTiming(data);
            if (timing !== null) onReplyTiming(timing);
            else                 console.warn("Dropped a malformed reply_timing frame");
        }

        // A reply trimmed to the words the user heard (`CLIENT_PROTOCOL.md` §3.8; dropped when malformed)
        else if (type === "reply_cut_off") {
            const messageId: unknown = data?.response_id;
            const content  : unknown = data?.content;
            if ((typeof messageId === "number") && Number.isInteger(messageId) && (typeof content === "string")) onReplyCutOff(messageId, content);
            else                                                                                                console.warn("Dropped a malformed reply_cut_off frame");
        }

        // Unhandled events
        else { console.debug("Unhandled WS event type:", type, response); }
    };
}
