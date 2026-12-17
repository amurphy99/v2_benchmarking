/* Frames on the admin media viewer socket, and the `BMV1` image reader.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/mediaFrames`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
Mirrors `media_consumer.py` and `viewer_consumer.py` there, and Buddy's media
protocol for the robot state, telemetry, and image header it forwards. Field
names keep their wire spelling. Buddy sends what its protocol says, so frames
are read without field checks. Telemetry values are every field of Buddy's SDK
sensor classes, kept as plain records and shown as sent.

A field marked optional here is one a robot build from before the wheel and
frame-rate commands leaves out; the page shows a dash for what depends on it.

Images arrive as binary messages: the four bytes `BMV1`, a four-byte big-endian
header length, that many bytes of UTF-8 JSON, then the JPEG.

*/
// Bytes before an image's JSON header: `BMV1`, then the header length
const IMAGE_PREFIX_BYTES = 8;


// --------------------------------------------------------------------------------
// Media Session and Robot State
// --------------------------------------------------------------------------------
// Where Buddy's media socket is in its life: no socket, socket open, started, or closed
export type MediaSessionStatus = "none" | "connected" | "ready" | "ended";

// Buddy's media socket's lifecycle
export type MediaSession = {
    status           : MediaSessionStatus;
    media_session_id : string | null;
};

// Buddy's camera counters and measurements
export type RobotVideo = {
    requested_fps  : number;          // Rate the page last asked for
    effective_fps  : number;          // Rate Buddy's stream loop aims for
    measured_fps   : number | null;   // Frames sent over the last second (null for the first second)
    capture_ms?    : number | null;   // Average time to grab and encode one frame over the last second
    frame_kb?      : number | null;   // Average JPEG size over the last second
    queue_bytes?   : number;          // Bytes Buddy has not finished sending
    width          : number | null;   // Null until the first frame
    height         : number | null;
    frames_sent    : number;
    frames_dropped : number;
};

// Buddy's head, read from its SDK when it acks
export type RobotHead = {
    available : boolean;
    busy      : boolean;   // A look move is running
    pitch_deg : number;
    yaw_deg   : number;
};

// Buddy's wheels
export type RobotWheels = {
    unlocked  : boolean;         // Unlocked on Buddy's own screen (the page cannot unlock them)
    moving    : boolean;         // A step or a drive is running
    last_stop : string | null;   // Why the last one was cut short (null when it finished)
};

// State Buddy reports in every ack
export type RobotState = {
    media_session_id  : string;
    robot_time_ms?    : number;          // Buddy's clock when it acked
    commands_handled? : number;          // Commands Buddy had answered by then, this ack's own included (an older robot build sends none)
    video             : RobotVideo;
    head              : RobotHead;
    wheels?           : RobotWheels;
    last_error        : string | null;   // Most recent reason a frame was dropped
};


// --------------------------------------------------------------------------------
// Link Timing
// --------------------------------------------------------------------------------
// How long one relayed command took: Buddy's part, the asking page's round trip, and their sum
export type CommandTiming = {
    name        : string;
    robot_ms    : number;          // The backend's send to Buddy's ack
    page_rtt_ms : number | null;   // The asking page's own round trip (null before its first ping)
    total_ms    : number | null;
};

// What the backend measures about its link to Buddy (each `avg` covers this media socket's life; each `recent` leans on the newest readings)
export type LinkState = {
    robot_rtt_ms            : number | null;          // Newest heartbeat round trip
    robot_rtt_recent_ms     : number | null;
    robot_rtt_avg_ms        : number | null;
    robot_clock_offset_ms   : number | null;          // Buddy's clock minus the backend's (null from an older robot build)
    last_command            : CommandTiming | null;   // The newest command any page sent
    command_total_recent_ms : number | null;
    command_total_avg_ms    : number | null;
};


// --------------------------------------------------------------------------------
// Commands
// --------------------------------------------------------------------------------
// One look move Buddy can make
export type HeadDirection = "up" | "down" | "left" | "right" | "center";

// One wheel step Buddy can take (a turn is in place)
export type WheelDirection = "forward" | "backward" | "turn_left" | "turn_right";

// A drive: 1, 0, or -1 each way, where 1 is forward or left (both 0 ends it)
export type WheelDrive = {forward: number; left: number};

// A head drive: 1, 0, or -1 each way, where 1 is up or right (both 0 ends it)
export type HeadDrive = {pitch: number; yaw: number};

// Commands the viewer socket relays to Buddy (`VIEWER_COMMANDS` in the backend's `config.py`)
export type RobotCommandName = "move_head" | "drive_head" | "stop_head" | "move_wheels" | "drive_wheels" | "stop_wheels" | "set_video_config";

// Buddy's answer to a command (`state` and `timing` are null when the backend refused it without asking Buddy)
export type RobotCommandAck = {
    id      : string;
    name    : string;
    ok      : boolean;
    message : string | null;
    state   : RobotState    | null;
    timing  : CommandTiming | null;
};


// --------------------------------------------------------------------------------
// Viewer Frames
// --------------------------------------------------------------------------------
// One sensor reading in a telemetry message
export type TelemetrySample = {
    source : string;                    // "body", "head", "motor_head", "motor_motion", "vocal"
    seq    : number;                    // Readings this source has sent since the app started
    values : Record<string, unknown>;   // Every public field of the SDK class
};

// One telemetry message from Buddy (newest reading per source)
export type TelemetryMessage = {
    media_session_id : string;
    samples          : TelemetrySample[];
};


// --------------------------------------------------------------------------------
// Vision Frames
// --------------------------------------------------------------------------------
// From the vision program (the `robot-navigation-v1` repository), by way of the backend.
// Positions are in pixels of the image a result came from.

// The layers the program can draw, each with its own switch
export type LayerName = "surfaces" | "objects" | "depth" | "corners";

// One thing the program recognized: its box as left, top, width, and height
export type VisionObject = {name: string; score: number; box: [number, number, number, number]};

// What one layer found in one image (Surfaces and Depth come as small base64 images that stand for the whole one)
export type VisionResult =
    | {layer: "surfaces"; result: {png: string; legend: [string, string][]}}   // The legend pairs each surface's name with its color
    | {layer: "objects";  result: VisionObject[]                           }
    | {layer: "depth";    result: {jpeg: string}                           };

// One layer's result, and the image it belongs to
export type VisionFrame = VisionResult & {
    media_session_id : string;
    image_seq        : number;
    took_ms          : number;   // How long its model took
};

// An SVG matrix (a, b, c, d, e, f)
export type Matrix = [number, number, number, number, number, number];

// How the picture moved from one image to the next
export type VisionMotion = {
    media_session_id : string;
    from_seq         : number | null;                                // Null for the first image
    image_seq        : number;
    step             : Matrix | null;                                // Null when too few points could be followed
    corners          : [number, number, number, number][] | null;   // Each point's x and y, then where its tail starts (null while Corners is off)
};

// One layer as the program runs it
export type LayerStatus = {
    on      : boolean;
    rate_hz : number | null;   // Images handled a second (null for Corners, which take every one)
    took_ms : number | null;
    error   : string | null;   // Type of the failure that stopped it
};

// What the program is doing (sent every second, and after a switch changes)
export type VisionStatus = {
    layers    : Record<LayerName, LayerStatus>;
    recording : boolean;   // It is saving the images and readings on the computer it runs on
};

// A page's command to the program
export type VisionCommand =
    | {name: "set_layers";     data: Partial<Record<LayerName, boolean>>}
    | {name: "clear_room_map"; data: null                               };

// One object on the room map, in meters ahead and to the left of where Buddy's app started
export type PlacedObject = {name: string; x_m: number; y_m: number};

// The room map, as seen from above: ahead is up, and left is left
export type RoomMapData = {
    png     : string;               // Base64, one pixel per 10 cm square: open floor, edges, and the rest see-through
    top_m   : number;               // How far ahead its top edge is
    left_m  : number;               // How far to the left its left edge is
    tall_m  : number;
    wide_m  : number;
    objects : PlacedObject[];
    path    : [number, number][];   // Where Buddy has been: meters ahead, meters to the left
};

// Every frame the program sends
export type ProgramFrame =
    | {type: "vision";        data: VisionFrame }
    | {type: "vision_motion"; data: VisionMotion}
    | {type: "vision_status"; data: VisionStatus}
    | {type: "room_map";      data: RoomMapData | null};   // Null until Buddy has said where it is


// --------------------------------------------------------------------------------
// Every Frame, and Images
// --------------------------------------------------------------------------------
// Every frame the viewer socket sends as JSON
export type ViewerFrame =
    | ProgramFrame
    | {type: "media_session"; data: MediaSession                          }
    | {type: "media_status";  data: {state: RobotState; link: LinkState}  }
    | {type: "telemetry";     data: TelemetryMessage                      }
    | {type: "command_ack";   data: RobotCommandAck                       }
    | {type: "pong";          client_ts: number; server_ts: number        };

// Header fields of one image message that the page reads
export type ImageHeader = {
    seq               : number;
    captured_ms?      : number;           // Buddy's clock when it grabbed the frame
    commands_handled? : number;           // Commands Buddy had answered before it grabbed the frame
    width             : number;
    height            : number;
    rotation_deg      : number  | null;   // Display rotation still needed (null when unknown)
    mirrored          : boolean | null;   // Display mirroring still needed (null when unknown)
    pose?             : RobotPose;        // Where Buddy was just before it grabbed the frame
};

// Buddy's position from its wheels, measured from where it stood and faced when the app started (it drifts)
export type RobotPose = {
    x_m         : number;   // Meters ahead of the start
    y_m         : number;   // Meters to the left of the start
    heading_deg : number;   // Turned to the left since the start (a full turn counts on past 360)
};

// One image, ready to show
export type ParsedImage = {
    header : ImageHeader;
    blob   : Blob;
};


// --------------------------------------------------------------------------------
// Read Frames
// --------------------------------------------------------------------------------
// Short text for one value (null or missing shows as a dash, never as zero)
export function formatValue(value: unknown): string {
    if ((value === null) || (value === undefined)) return "—";
    if (typeof value === "number")                 return Number.isInteger(value) ? String(value) : value.toFixed(2);
    if (typeof value === "string")                 return value;
    if (typeof value === "boolean")                return String(value);
    if (Array.isArray(value))                      return value.map(formatValue).join(", ");
    return JSON.stringify(value);
}

// One JSON frame from the viewer socket
export function parseViewerFrame(text: string): ViewerFrame {
    return JSON.parse(text);
}

// Split one `BMV1` message into its header and JPEG
export function parseImageMessage(buffer: ArrayBuffer): ParsedImage {
    const headerBytes         = new DataView(buffer).getUint32(4, false);
    const header: ImageHeader = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, IMAGE_PREFIX_BYTES, headerBytes)));
    const jpeg                = new Uint8Array(buffer, IMAGE_PREFIX_BYTES + headerBytes);
    return {header, blob: new Blob([jpeg], {type: "image/jpeg"})};
}
