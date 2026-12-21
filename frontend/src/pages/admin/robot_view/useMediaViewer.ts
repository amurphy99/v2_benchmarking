/* Admin viewer socket: one session's robot media, state, and commands.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/useMediaViewer`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Opens `ws/chat/<id>/media/` beside the page's listener socket. It keeps only the
newest image (as an object URL, revoking the one it replaces so a long session
does not hold every frame), the way Buddy came (`drivenPath`), Buddy's newest
state, the backend's link timing, and the newest reading per sensor source.

Commands go out on the same socket in three groups (head, wheels, camera), one
at a time per group: the next press waits for Buddy's ack of the last one. The
stops and the drives are the exceptions. A stop (wheels or head) is sent
whenever it is pressed, whatever else is waiting, and a drive (wheels or head)
repeats while a key is held (`useHeldKeys`), too often to wait for each answer.
For those the group keeps the number of the newest one Buddy accepted and the
newest it answered, so a held key's button can show whether Buddy has taken it
up, and whether it has answered its release.

The hook pings the backend itself, since each ping also reports the last round
trip, which the backend adds to a command's own time for its total.

Frames from the vision program are handed to `takeVision` as they come, and
`sendVision` sends it a command. Both belong to the vision store (`visionStore`).

It also times each of its own commands from the click to the first image Buddy
grabbed after answering it: the input latency. Buddy's ack carries its count of
answered commands, and every image carries that count as of its capture, so the
first image whose count has reached the ack's is the one.

*/
import { createContext, useCallback, useEffect, useRef, useState } from "react";

// From this project
import      { getAccess                                  } from "@/context/AuthProvider";
import type { RunningStat                                } from "@/pages/common/debug/useChatTimings";
import      { EMPTY_STAT, addSample                      } from "@/pages/common/debug/useChatTimings";
import type { DrivenPath                                 } from "./drivenPath";
import      { extendPath                                 } from "./drivenPath";
import type { ClockSample                                } from "./linkTiming";
import      { clockSample, keepClockSample, videoDelayMs } from "./linkTiming";
import      { parseImageMessage, parseViewerFrame        } from "./mediaFrames";
import      { isMoving                                   } from "./useHeldKeys";
import      { VisionStore                                } from "./visionStore";
import type { HeadDirection, HeadDrive, ImageHeader, LinkState, MediaSession, ProgramFrame, RobotCommandAck, RobotCommandName, RobotState, TelemetrySample, VisionCommand, WheelDirection, WheelDrive } from "./mediaFrames";

// Delay before reconnecting an interrupted viewer socket
const MEDIA_RECONNECT_DELAY_MS = 1_000;

// Close codes that end the socket for good: normal close, not signed in, no access, no such session
const MEDIA_FINAL_CLOSE_CODES = [1_000, 4_001, 4_003, 4_404];

// Latency ping interval (pings also keep the proxy from closing a quiet socket)
const MEDIA_PING_INTERVAL_MS = 2_000;

// Image arrivals kept for the arriving frame rate and data rate
const MEDIA_ARRIVALS_KEPT = 20;

// Time without an image until the newest one is stale, and the rates and recent delay are cleared
export const IMAGE_STALE_MS = 5_000;

// Labels a drive's answers are kept under: the wheels' drive, and the head's
export const DRIVE_LABEL = "drive";
export const LOOK_LABEL  = "look";

// ID prefixes of the commands that never wait their group's turn (their acks are matched by them)
const WHEEL_STOP_ID_PREFIX  = "stop-";
const WHEEL_DRIVE_ID_PREFIX = "drive-";
const HEAD_STOP_ID_PREFIX   = "head-stop-";
const HEAD_DRIVE_ID_PREFIX  = "head-drive-";

// Those commands: a stop goes out at once, and a drive repeats too often to wait for each answer
// (`held` marks a drive, whose answer replaces its group's last one only when Buddy refused it)
const UNQUEUED_COMMANDS: Record<string, {name: RobotCommandName; group: CommandGroup; label: string; held: boolean}> = {
    [WHEEL_STOP_ID_PREFIX ] : {name: "stop_wheels",  group: "wheels", label: "stop",      held: false},
    [WHEEL_DRIVE_ID_PREFIX] : {name: "drive_wheels", group: "wheels", label: DRIVE_LABEL, held: true },
    [HEAD_STOP_ID_PREFIX  ] : {name: "stop_head",    group: "head",   label: "stop",      held: false},
    [HEAD_DRIVE_ID_PREFIX ] : {name: "drive_head",   group: "head",   label: LOOK_LABEL,  held: true },
};


// --------------------------------------------------------------------------------
// Viewer Types
// --------------------------------------------------------------------------------
// The newest image, ready for an <img>
export type ShownImage = {
    url        : string;          // Object URL (revoked when the next image replaces it)
    header     : ImageHeader;     // Sequence, size, and display transform
    receivedAt : number;          // Browser time it arrived (ms)
    delayMs    : number | null;   // How old it was on arrival (null when that cannot be worked out)
};

// Images arriving on this page
export type ImageArrivals = {
    fps      : number | null;   // Images per second (both are null before the second image, and once images stop)
    kbPerSec : number | null;   // Kilobytes per second
};

// Newest reading from one sensor source
export type SourceTelemetry = {
    sample    : TelemetrySample;
    changedAt : number;   // Browser time its `seq` last changed (Buddy resends a reading until the sensor reports again)
};

// A group of commands that take turns: one waits for its ack before the next goes out
export type CommandGroup = "head" | "wheels" | "camera";

// Every group, for finding the one an ack answers
const COMMAND_GROUPS: CommandGroup[] = ["head", "wheels", "camera"];

// One group's command waiting for Buddy's ack, Buddy's answer to the last one, and how far it has answered the held keys
export type CommandState = {
    pending  : string | null;                                               // What was asked for ("left", "forward", "10 fps")
    last     : {label: string; ok: boolean; message: string | null} | null;
    heldOk   : number;                                                      // The newest held-key command Buddy accepted (the number in its ID; 0 before any)
    heldDone : number;                                                      // The newest one Buddy answered, accepted or not
};

// Each group's state
export type CommandStates = Record<CommandGroup, CommandState>;

// Send one command in its group (a press that lands while the group waits is ignored)
type SendCommand = (group: CommandGroup, name: RobotCommandName, data: Record<string, unknown>, label: string) => void;

// Send one held key's command (`changed` when the held keys changed, not for a repeat); return the number in its ID, or null when none went out
export type SendHeld<W> = (way: W, changed: boolean) => number | null;

// Latency this page measures itself (the backend measures the rest, in `link`)
export type PageLatency = {
    page  : RunningStat;   // This page's round trip to the backend
    video : RunningStat;   // How old each image was on arrival (its recent average is null once images stop)
    input : RunningStat;   // From a command's click to the first image Buddy grabbed after answering it
};

// A command Buddy has answered whose first image afterwards has not arrived yet
type AwaitedImage = {
    handled   : number;   // Buddy's count of answered commands as it answered this one
    clickedAt : number;   // Browser time of the click (ms)
};

// What the hook holds before the viewer socket has sent anything
const NO_MEDIA_SESSION : MediaSession  = {status: "none", media_session_id: null};
const NO_ARRIVALS      : ImageArrivals = {fps: null, kbPerSec: null};

// What the Telemetry tab shows of the viewer socket
export type TelemetryFeed = {
    connected  : boolean;
    session    : MediaSession;
    robotState : RobotState | null;
    arrivals   : ImageArrivals;
    path       : DrivenPath | null;                 // Where Buddy is and the way it came (null when no image said)
    telemetry  : Record<string, SourceTelemetry>;   // Newest reading per sensor source
    vision     : VisionStore;                       // What the vision program last sent
};

// The Telemetry tab's feed: the tab sits in the chat column, which `RobotConsole`
// is handed whole and cannot pass props into (the default is a socket that has sent nothing)
export const TelemetryContext = createContext<TelemetryFeed>({connected: false, session: NO_MEDIA_SESSION, robotState: null, arrivals: NO_ARRIVALS, path: null, telemetry: {}, vision: new VisionStore()});

// Everything the robot page reads from the viewer socket
export type MediaViewer = {
    connected   : boolean;
    session     : MediaSession;
    robotState  : RobotState | null;
    link        : LinkState  | null;
    image       : ShownImage | null;
    arrivals    : ImageArrivals;
    path        : DrivenPath | null;
    telemetry   : Record<string, SourceTelemetry>;
    latency     : PageLatency;
    commands    : CommandStates;
    moveHead    : (direction: HeadDirection) => void;    // One head step, or straighten it ("center")
    stepWheels  : (direction: WheelDirection) => void;   // One wheel step
    setFps      : (fps: number) => void;                 // The camera's frame rate
    driveWheels : SendHeld<WheelDrive>;
    driveHead   : SendHeld<HeadDrive>;
    stopWheels  : () => void;
    stopHead    : () => void;
    sendVision  : (command: VisionCommand) => void;      // Goes to the vision program, not to Buddy
};

// No command waiting or answered in any group
const IDLE_COMMAND : CommandState  = {pending: null, last: null, heldOk: 0, heldDone: 0};
const IDLE_COMMANDS: CommandStates = {head: IDLE_COMMAND, wheels: IDLE_COMMAND, camera: IDLE_COMMAND};


// Viewer socket URL for one session (it carries the access token, so it is never logged)
function buildMediaViewerWsUrl(sessionId: string | undefined): string | null {
    if (!sessionId) return null;
    const base = (location.hostname === "localhost")
        ? `ws://localhost:8000/ws/chat/${sessionId}/media/`
        : `wss://${location.host}/ws/chat/${sessionId}/media/`;
    return `${base}?token=${getAccess()}&source=webapp`;
}


// ================================================================================
// Media Viewer
// ================================================================================
// Watch one chat session's robot media, and send the robot commands
export function useMediaViewer(sessionId: string | undefined, takeVision: (frame: ProgramFrame) => void): MediaViewer {
    const [connected,  setConnected ] = useState<boolean>(false);
    const [session,    setSession   ] = useState<MediaSession>(NO_MEDIA_SESSION);
    const [robotState, setRobotState] = useState<RobotState | null>(null);
    const [link,       setLink      ] = useState<LinkState  | null>(null);
    const [image,      setImage     ] = useState<ShownImage | null>(null);
    const [arrivals,   setArrivals  ] = useState<ImageArrivals>(NO_ARRIVALS);
    const [path,       setPath      ] = useState<DrivenPath | null>(null);
    const [telemetry,  setTelemetry ] = useState<Record<string, SourceTelemetry>>({});
    const [latency,    setLatency   ] = useState<PageLatency>({page: EMPTY_STAT, video: EMPTY_STAT, input: EMPTY_STAT});
    const [commands,   setCommands  ] = useState<CommandStates>(IDLE_COMMANDS);

    // Read inside socket callbacks without reopening the socket
    const wsRef           = useRef<WebSocket | null>(null);
    const imageUrlRef     = useRef<string    | null>(null);     // Object URL now shown
    const arrivalsRef     = useRef<{at: number; bytes: number}[]>([]);  // Recent image arrivals
    const mediaSessionRef = useRef<string    | null>(null);     // Media session the cached data belongs to
    const commandCountRef = useRef<number         >(0   );     // Commands sent (for command IDs)
    const pendingRef      = useRef<Record<CommandGroup, {id: string; label: string} | null>>({head: null, wheels: null, camera: null});

    // Clocks: the backend's offset from recent pongs, Buddy's offset from the backend, and the last round trip
    const serverClockRef = useRef<ClockSample[]>([]);
    const robotOffsetRef = useRef<number | null>(null);
    const lastRttRef     = useRef<number | null>(null);

    // Input latency: each waiting command's click time, and the answered ones whose first image is still due
    const clickedAtRef     = useRef<Map<string, number>>(new Map());   // Command ID -> browser time of its click (ms)
    const awaitedImagesRef = useRef<AwaitedImage[]>([]);

    const wsUrl = buildMediaViewerWsUrl(sessionId);

    // --------------------------------------------------------------------------------
    // Socket
    // --------------------------------------------------------------------------------
    useEffect(() => {
        if (!wsUrl) return;
        let disposed       = false;
        let reconnectTimer : number | null = null;
        let staleTimer     : number | undefined;   // Runs out when images stop arriving

        // A new media session (Video turned on again) replaces the old one's data and image
        const resetForSession = (mediaSessionId: string | null): void => {
            if (mediaSessionId === mediaSessionRef.current) return;
            mediaSessionRef.current = mediaSessionId;
            arrivalsRef.current     = [];
            robotOffsetRef.current  = null;
            if (imageUrlRef.current !== null) URL.revokeObjectURL(imageUrlRef.current);
            imageUrlRef.current = null;
            setRobotState(null); setLink(null); setImage(null); setPath(null); setTelemetry({}); setArrivals(NO_ARRIVALS);
        };

        // Stop waiting for every command's ack and first image (their media socket changed or closed)
        const dropPending = (): void => {
            clickedAtRef.current.clear();
            awaitedImagesRef.current = [];
            pendingRef.current = {head: null, wheels: null, camera: null};
            setCommands((prev: CommandStates): CommandStates => ({head: {...prev.head, pending: null}, wheels: {...prev.wheels, pending: null}, camera: {...prev.camera, pending: null}}));
        };

        // Show one image, freeing the memory of the one it replaces
        const showImage = (buffer: ArrayBuffer): void => {
            const parsed  = parseImageMessage(buffer);
            const now     = Date.now();
            const delayMs = videoDelayMs(parsed.header.captured_ms, robotOffsetRef.current, serverClockRef.current, now);
            const url     = URL.createObjectURL(parsed.blob);
            if (imageUrlRef.current !== null) URL.revokeObjectURL(imageUrlRef.current);
            imageUrlRef.current = url;
            setImage({url, header: parsed.header, receivedAt: now, delayMs});

            // Follow where Buddy goes (an older robot build does not say)
            const pose = parsed.header.pose;
            if (pose !== undefined) setPath((prev: DrivenPath | null): DrivenPath => extendPath(prev, pose));

            // Keep how old it was
            if (delayMs !== null) setLatency((prev: PageLatency): PageLatency => ({...prev, video: addSample(prev.video, delayMs)}));

            // Input latency: the first image grabbed after every answered command whose count it has reached
            const handled = parsed.header.commands_handled;
            const shown   = (handled === undefined) ? [] : awaitedImagesRef.current.filter((awaited: AwaitedImage): boolean => handled >= awaited.handled);
            if (shown.length > 0) {
                awaitedImagesRef.current = awaitedImagesRef.current.filter((awaited: AwaitedImage): boolean => !shown.includes(awaited));
                setLatency((prev: PageLatency): PageLatency => ({...prev, input: shown.reduce((stat: RunningStat, awaited: AwaitedImage): RunningStat => addSample(stat, now - awaited.clickedAt), prev.input)}));
            }

            // Forget the rates and the recent delay once images stop (they start over with the next image)
            window.clearTimeout(staleTimer);
            staleTimer = window.setTimeout((): void => {
                arrivalsRef.current = [];
                setArrivals(NO_ARRIVALS);
                setLatency((prev: PageLatency): PageLatency => ({...prev, video: {...prev.video, recent: null}}));
            }, IMAGE_STALE_MS);

            // Frame rate and data rate over the last few arrivals (the first one only starts the clock)
            const recent = [...arrivalsRef.current, {at: now, bytes: buffer.byteLength}].slice(-MEDIA_ARRIVALS_KEPT);
            const spanMs = recent[recent.length - 1].at - recent[0].at;
            arrivalsRef.current = recent;
            if ((recent.length < 2) || (spanMs <= 0)) return;
            const bytes = recent.slice(1).reduce((sum: number, arrival: {at: number; bytes: number}): number => sum + arrival.bytes, 0);
            setArrivals({fps: (recent.length - 1) * 1_000 / spanMs, kbPerSec: bytes / 1_024 * 1_000 / spanMs});
        };

        // Keep the newest reading per source, noting when each source's `seq` last moved
        const takeSamples = (samples: TelemetrySample[]): void => {
            const now = Date.now();
            setTelemetry((prev: Record<string, SourceTelemetry>): Record<string, SourceTelemetry> => {
                const next = {...prev};
                for (const sample of samples) {
                    const before: SourceTelemetry | undefined = prev[sample.source];
                    const repeat = (before !== undefined) && (before.sample.seq === sample.seq);
                    next[sample.source] = {sample, changedAt: repeat ? before.changedAt : now};
                }
                return next;
            });
        };

        // Buddy's answer to one of this page's commands (other pages' acks never reach this socket)
        const takeAck = (ack: RobotCommandAck): void => {
            const answer = {ok: ack.ok, message: ack.message};

            // Input latency: wait for the first image after Buddy's answer (a backend refusal never reached Buddy)
            const clickedAt = clickedAtRef.current.get(ack.id);
            const handled   = (ack.state !== null) ? ack.state.commands_handled : undefined;
            clickedAtRef.current.delete(ack.id);
            if ((clickedAt !== undefined) && (handled !== undefined)) awaitedImagesRef.current.push({handled, clickedAt});

            // A stop or a drive waited for nothing, so its answer just replaces its group's last one
            // (a drive repeats, so only its refusal is kept: Buddy's state shows an accepted one), and a drive's moves its group's count on
            const unqueued = Object.keys(UNQUEUED_COMMANDS).find((prefix: string): boolean => ack.id.startsWith(prefix));
            if (unqueued !== undefined) {
                const {group, label, held} = UNQUEUED_COMMANDS[unqueued];
                const number               = Number(ack.id.slice(unqueued.length));
                setCommands((prev: CommandStates): CommandStates => {
                    const next = {...prev[group]};
                    if (held)              next.heldDone = Math.max(next.heldDone, number);
                    if (held && ack.ok)    next.heldOk   = Math.max(next.heldOk,   number);
                    if (!held || !ack.ok)  next.last     = {label, ...answer};
                    return {...prev, [group]: next};
                });
                return;
            }

            // Any other ack frees the group whose command it answers
            for (const group of COMMAND_GROUPS) {
                const sent = pendingRef.current[group];
                if ((sent === null) || (sent.id !== ack.id)) continue;
                pendingRef.current[group] = null;
                setCommands((prev: CommandStates): CommandStates => ({...prev, [group]: {...prev[group], pending: null, last: {label: sent.label, ...answer}}}));
            }
        };

        // A pong times this page's round trip and reads the backend's clock
        const takePong = (clientTs: number, serverTsSec: number): void => {
            const sample = clockSample(clientTs, serverTsSec, Date.now());
            lastRttRef.current     = sample.rttMs;
            serverClockRef.current = keepClockSample(serverClockRef.current, sample);
            setLatency((prev: PageLatency): PageLatency => ({...prev, page: addSample(prev.page, sample.rttMs)}));
        };

        // Buddy's newest state, and the backend's timing of its link to Buddy
        const takeStatus = (state: RobotState, newLink: LinkState): void => {
            robotOffsetRef.current = newLink.robot_clock_offset_ms;
            setRobotState(state);
            setLink(newLink);
        };

        // Binary messages are images; text messages are JSON frames
        const onMessage = (event: MessageEvent): void => {
            if (event.data instanceof ArrayBuffer) { showImage(event.data); return; }

            const frame = parseViewerFrame(event.data);
            switch (frame.type) {
                case "media_session" : resetForSession(frame.data.media_session_id); dropPending(); setSession(frame.data); break;
                case "media_status"  : takeStatus (frame.data.state, frame.data.link);                                       break;
                case "telemetry"     : takeSamples(frame.data.samples);                                                     break;
                case "command_ack"   : takeAck    (frame.data);                                                             break;
                case "pong"          : takePong   (frame.client_ts, frame.server_ts);                                       break;
                case "vision"        :
                case "vision_motion" :
                case "vision_status" :
                case "room_map"      : takeVision (frame);                                                                  break;
            }
        };

        // Open one socket, and schedule a retry when it drops for a retryable reason
        const connect = (): void => {
            if (disposed) return;
            const ws = new WebSocket(wsUrl);
            ws.binaryType = "arraybuffer";
            wsRef.current = ws;
            ws.onopen     = (): void => setConnected(true);
            ws.onmessage  = onMessage;

            // `onclose` owns retries (browsers fire `error` and then `close`)
            ws.onerror = (): void => setConnected(false);
            ws.onclose = (event: CloseEvent): void => {
                if (wsRef.current === ws) wsRef.current = null;
                setConnected(false);
                dropPending();
                if (!disposed && !MEDIA_FINAL_CLOSE_CODES.includes(event.code)) reconnectTimer = window.setTimeout(connect, MEDIA_RECONNECT_DELAY_MS);
            };
        };

        connect();
        return (): void => {
            disposed = true;
            if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
            window.clearTimeout(staleTimer);
            wsRef.current?.close();
            wsRef.current = null;
        };
    }, [wsUrl, takeVision]);

    // Free the last image when the page closes
    useEffect(() => (): void => { if (imageUrlRef.current !== null) URL.revokeObjectURL(imageUrlRef.current); }, []);

    // Latency pings, each reporting the last round trip (the replies arrive as `pong` frames above)
    useEffect(() => {
        if (!connected) return;
        const id = window.setInterval((): void => {
            const ws = wsRef.current;
            if ((ws === null) || (ws.readyState !== WebSocket.OPEN)) return;
            ws.send(JSON.stringify({type: "ping", client_ts: Date.now(), rtt_ms: lastRttRef.current}));
        }, MEDIA_PING_INTERVAL_MS);
        return (): void => window.clearInterval(id);
    }, [connected]);

    // --------------------------------------------------------------------------------
    // Commands
    // --------------------------------------------------------------------------------
    // Send one command in its group (a click that lands before the buttons re-render is ignored)
    const sendCommand = useCallback<SendCommand>((group: CommandGroup, name: RobotCommandName, data: Record<string, unknown>, label: string): void => {
        const ws = wsRef.current;
        if ((ws === null) || (pendingRef.current[group] !== null)) return;

        // Wait for this command's ack before the group's next one
        commandCountRef.current += 1;
        const id = `${group}-${commandCountRef.current}`;
        pendingRef.current[group] = {id, label};
        clickedAtRef.current.set(id, Date.now());
        setCommands((prev: CommandStates): CommandStates => ({...prev, [group]: {...prev[group], pending: label}}));
        ws.send(JSON.stringify({type: "command", data: {id, name, data}}));
    }, []);

    // One head step, one wheel step, and the camera's frame rate, each waiting its group's turn
    const moveHead   = useCallback((direction: HeadDirection ): void => sendCommand("head",   "move_head",        {direction}, direction  ), [sendCommand]);
    const stepWheels = useCallback((direction: WheelDirection): void => sendCommand("wheels", "move_wheels",      {direction}, direction  ), [sendCommand]);
    const setFps     = useCallback((fps: number              ): void => sendCommand("camera", "set_video_config", {fps},       `${fps} fps`), [sendCommand]);

    // Send a command that never waits its group's turn (none while the socket reconnects: Buddy stops a drive by itself then),
    // and return the number in its ID; `press` marks a click or a change of held keys, which is timed
    const sendUnqueued = useCallback((prefix: string, data: HeadDrive | WheelDrive | null, press: boolean): number | null => {
        const ws = wsRef.current;
        if ((ws === null) || (ws.readyState !== WebSocket.OPEN)) return null;
        const {name, group, label, held} = UNQUEUED_COMMANDS[prefix];
        commandCountRef.current += 1;
        const id = `${prefix}${commandCountRef.current}`;

        // A held key going down shows at once as accepted (a refusal replaces it; a stop shows when Buddy answers)
        if (press) {
            clickedAtRef.current.set(id, Date.now());
            if (held && (data !== null) && isMoving(data)) setCommands((prev: CommandStates): CommandStates => ({...prev, [group]: {...prev[group], last: {label, ok: true, message: null}}}));
        }
        ws.send(JSON.stringify({type: "command", data: {id, name, data}}));
        return commandCountRef.current;
    }, []);

    // Drive the wheels or the head while a key is held, and stop either now (never held back by a command that is still waiting)
    const driveWheels = useCallback<SendHeld<WheelDrive>>((way: WheelDrive, changed: boolean): number | null => sendUnqueued(WHEEL_DRIVE_ID_PREFIX, way, changed), [sendUnqueued]);
    const driveHead   = useCallback<SendHeld<HeadDrive >>((way: HeadDrive,  changed: boolean): number | null => sendUnqueued(HEAD_DRIVE_ID_PREFIX,  way, changed), [sendUnqueued]);
    const stopWheels  = useCallback((): void => { sendUnqueued(WHEEL_STOP_ID_PREFIX, null, true); }, [sendUnqueued]);
    const stopHead    = useCallback((): void => { sendUnqueued(HEAD_STOP_ID_PREFIX,  null, true); }, [sendUnqueued]);

    // Send the vision program a command (its next status shows what came of it)
    const sendVision = useCallback((command: VisionCommand): void => {
        const ws = wsRef.current;
        if ((ws === null) || (ws.readyState !== WebSocket.OPEN)) return;
        ws.send(JSON.stringify({type: "vision_command", data: command}));
    }, []);

    return {connected, session, robotState, link, image, arrivals, path, telemetry, latency, commands, moveHead, stepWheels, setFps, driveWheels, driveHead, stopWheels, stopHead, sendVision};
}
