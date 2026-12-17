/* Avatar plan frames: setup, plan, and feedback, as the client runs them.
--------------------------------------------------------------------------------
`@frontend/src/hooks/live-chat/avatarPlanFrames`

The backend drives a capable avatar with three frames, specified in
`backend/chat_app/websocket/consumers/HARNESS_PROTOCOL.md` (the frames only some
chat types use): `avatar_setup` (session settings), `avatar_plan` (steps that run
in order on the client's clock), and `avatar_feedback` (what happened, sent
back). These types mirror that wire format as the client runs it: field
names keep the wire's spelling, the protocol's own defaults are filled in, and a
timing an avatar tunes for itself (how fast a face moves in, a breath's depth)
stays null when the plan leaves it out.

Frames are checked where they arrive (`avatarPlanChecks`).

*/
// Every fixed vocabulary in the frames
export const PLAN_FEEDBACK_MODES = ["none", "end", "steps"] as const;
export const PLAN_MOMENT_NAMES   = ["previous", "reply_text", "reply_audio", "reply_end"] as const;
export const PLAN_STATES         = ["idle", "listening", "thinking"] as const;
export const GAZE_FRAMES         = ["user", "screen", "map", "card", "laptop", "hologram_left", "hologram_right"] as const;
export const PROP_NAMES          = ["map", "card", "laptop", "hologram"] as const;
export const PROP_SCREENS        = ["left", "right", "both"] as const;
export const AUTO_BEHAVIORS      = ["idle_glances", "thinking_look", "speech_gaze", "listening_motions", "state_eyes"] as const;
export const LIGHT_COLORS        = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "lilac", "pink", "white"] as const;
export const LIGHT_ZONES         = ["antennas", "face", "glow"] as const;
export const LIGHT_STATES        = ["idle", "listening", "thinking", "speaking"] as const;


// --------------------------------------------------------------------------------
// Plan Types
// --------------------------------------------------------------------------------
// The vocabularies, as types
export type PlanFeedbackMode = typeof PLAN_FEEDBACK_MODES[number];
export type PlanState        = typeof PLAN_STATES[number];
export type GazeFrame        = typeof GAZE_FRAMES[number];
export type PropName         = typeof PROP_NAMES[number];
export type PropScreens      = typeof PROP_SCREENS[number];
export type LightColor       = typeof LIGHT_COLORS[number];
export type LightZone        = typeof LIGHT_ZONES[number];
export type LightState       = typeof LIGHT_STATES[number];

// An [x, y] pair (`HARNESS_PROTOCOL.md` §8)
export type PlanPoint = [number, number];

// A `light` color given as "#rrggbb": its red, green, and blue channels, 0-255 each
export type PlanRgb = [number, number, number];

// A gaze frame on a prop: its points run 0 to 1 across and down it (§8.2), where the others run -1 to 1
export function isPropFrame(on: GazeFrame): boolean {
    return (on !== "user") && (on !== "screen");
}

// A gaze frame on a prop with a look of its own, which a gaze there takes when it names no other (§3.3.1)
export function hasOwnLook(on: GazeFrame): boolean {
    return (on === "laptop") || (on === "hologram_left") || (on === "hologram_right");
}

// The moment a step is measured from
export type PlanMoment = typeof PLAN_MOMENT_NAMES[number] | {sentence: number};

// One action of each kind (null leaves a timing to the avatar's own default)
export type FaceAction      = "rest" | {name: string; strength: number; hold_ms: number | null; in_ms: number | null; out_ms: number | null};
export type MoveAction      = {name: string; strength: number; speed: number};
export type AnimationAction = {name: string; strength: number; hold_ms: number | null; tuned: boolean};   // `tuned`: strength or hold_ms was given (held Animations only)
export type PoseAction      = "rest" | {turn: PlanPoint; tilt: number; move_ms: number | null; hold_ms: number | null};
export type PropAction      = {hold?: PropName | null; raise: number | null; move_ms: number | null; screens: PropScreens | null};   // `hold` left out keeps the prop out; null `raise` keeps it as raised as it is; `screens` are the hologram's
export type BreathAction    = {in_ms: number; depth: number | null; hold_ms: number | null; out_ms: number | null};
export type BlinkAction     = {ms: number | null};
export type SoundAction     = {name: string; volume: number};                                              // One of the setup's sounds, played once beside any reply's audio

// A light's swell and dim: one cycle's length, the strength it dims to (0 up to the light's own strength), and how many
// cycles (null keeps going)
export type LightPulse = {ms: number; low: number; count: number | null};

// What a light looks like: a color on some of the avatar's lights (a name each avatar draws in its own shade, or the
// frame's own color), how strongly, how long it takes to show, and its pulse (null for a steady light)
export type LightLook = {color: LightColor | PlanRgb; zones: LightZone[]; strength: number; in_ms: number | null; pulse: LightPulse | null};

// A plan's light: a look held for a while and then faded back, or "rest"
export type LightAction = "rest" | (LightLook & {hold_ms: number | null; out_ms: number | null});

// The light each conversation state shows (a state left out shows the avatar's own color), and the color that stands
// in for the avatar's own wherever no light shows (left out keeps its own)
export type StateLights = Partial<Record<LightState, LightLook>> & {own?: LightColor | PlanRgb};

// Where a gaze goes in its frame: one point (`at`, or a user `offset`), a scan around a point, a trace along a path,
// a read down it line by line, or the look that belongs to the prop it is on
export type GazeLook =
    | {kind: "point"; at: PlanPoint}
    | {kind: "scan";  around: PlanPoint; radius: number; fix_ms: [number, number] | null}
    | {kind: "trace"; path: PlanPoint[]; speed: number | null}
    | {kind: "read";  lines: number | null; line_ms: number | null}
    | {kind: "own"};
export type GazeAction = "release" | {on: GazeFrame; look: GazeLook; head: number | null; hold_ms: number | null};

// Everything one step does at once (`reset` runs first)
export type StepActions = {
    reset?     : true;
    face?      : FaceAction;
    move?      : MoveAction;
    animation? : AnimationAction;
    pose?      : PoseAction;
    gaze?      : GazeAction;
    prop?      : PropAction;
    breath?    : BreathAction;
    blink?     : BlinkAction;
    sound?     : SoundAction;
    light?     : LightAction;
    state?     : PlanState;
};

// One step: when it starts, how long it lasts, and what it does
export type PlanStep = {
    start_on      : PlanMoment;
    wait_ms       : number;           // After the moment (negative only for audio moments)
    hold_audio_ms : number;           // Most the reply's audio may wait for this step's lead (0 never delays it)
    response_id   : number | null;    // The reply its moment belongs to (null: the plan's reply)
    ms            : number | null;    // How long it lasts (null: its actions' natural length)
    actions       : StepActions;
};

// One plan
export type AvatarPlan = {
    id        : string;
    turn      : number | null;
    feedback  : PlanFeedbackMode;
    expire_ms : number;
    steps     : PlanStep[];
};


// --------------------------------------------------------------------------------
// Setup, Feedback, and Catalog Types
// --------------------------------------------------------------------------------
// The automatic behaviors a setup switches on or off
export type AutoBehaviors = Record<typeof AUTO_BEHAVIORS[number], boolean>;

// One short sound a setup carries: raw 16-bit mono PCM in base64, and its sample rate
export type SetupSound = {audio: string; sample_rate: number};

// Session settings (a null `rest` keeps the avatar's own default resting face; `sounds` are what a plan's `sound` can
// name; `lights` are what each conversation state shows on an avatar drawn with lights)
export type AvatarSetup = {rest: string | null; auto: AutoBehaviors; sounds: Record<string, SetupSound>; lights: StateLights};

// One event sent back about a plan (or a rejected setup, with a null `id`)
export type PlanFeedbackEvent =
    | {event: "rejected"; reason: string}
    | {event: "started"}
    | {event: "step";    step: number; late_ms: number; reply_ms?: number}
    | {event: "dropped"; step: number; reason: "expired" | "no such sentence"}
    | {event: "ended";   how: "finished" | "cancelled"};
export type AvatarFeedback = PlanFeedbackEvent & {id: string | null; turn?: number};

// What an avatar can run: its names by category (matched ignoring case), its props, its gaze frames, and whether it
// is drawn with lights (one that isn't takes a `light` action and shows nothing)
export type PlanCatalog = {
    expressions : string[];
    movements   : string[];
    animations  : {name: string; kind: "held" | "timed"}[];
    props       : PropName[];
    gazeFrames  : GazeFrame[];
    lights      : boolean;
};


// The frame that carries one feedback event back to the backend
export function avatarFeedbackFrame(feedback: AvatarFeedback): {type: "avatar_feedback"; data: AvatarFeedback} {
    return {type: "avatar_feedback", data: feedback};
}
