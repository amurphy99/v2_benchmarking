/* TypeScript copies of what the REST serializers return.
--------------------------------------------------------------------------------
`@frontend/src/api/models`

Field names match the DRF serializers exactly: most are snake_case, and a few
models pass camelCase field names straight through (`UserSettings.modelChoice`).
Nothing checks these against the backend, so a serializer change updates this
file in the same change.

*/
// From this project (a planning scenario's card is the one a chat's `task_card` frame carries)
import type { PlanningCard } from "@/hooks/live-chat/taskCardFrame";

// =======================================================================
// Misc. Models
// =======================================================================
export interface UserSettings {
  patientViewOverall: boolean;
  patientCanSchedule: boolean;
  taskType          : string;
  taskSubtype       : string;
  modelChoice       : string;
  debug_mode        : boolean;   // The chat page opens in debug mode (read-only here; staff and caregivers switch it on the admin page)
}

// Avatars a participant can be shown in the web app, in picker order (`UserSettings.MODEL_CHOICES` in `backend/chat_app/models/accounts.py`)
// Pickers list only the ones with an entry in `avatarRegistry.tsx` (`talkinghead` and `temp1`-`temp3` are reserved)
export const AVATAR_MODEL_CHOICES = ["smiley", "robot", "qt", "buddy", "talkinghead", "temp1", "temp2", "temp3"] as const;
export type  AvatarModelChoice    = (typeof AVATAR_MODEL_CHOICES)[number];

// Chat languages as BCP-47 tags (`Profile.LANGUAGE_CHOICES` in `backend/chat_app/models/accounts.py`)
export const LANGUAGE_CHOICES = [
    "en-US", "en-GB", "de-DE", "el-GR", "es-ES", "es-MX", "fr-FR", "it-IT", "nl-NL", "pl-PL",
    "pt-PT", "pt-BR", "tr-TR", "ru-RU", "ar-SA", "hi-IN", "ja-JP", "ko-KR", "zh-CN", "zh-TW",
] as const;
export type LanguageChoice = (typeof LANGUAGE_CHOICES)[number];

export interface Reminder {
  id         : number;
  title      : string;
  notes      : string | null;
  start      : string; 
  end        : string | null;
  startTime  : string; 
  endTime    : string; 
  daysOfWeek : number[]; // Sunday = 0 ... Saturday = 6 
}

export interface Goal {
  id         : number;
  target     : number;
  auto_renew : boolean;
  period     : "N" | "W" | "M";
  start_date : string;
  start_dow  : number; // Sunday = 0 ... Saturday = 6 
  current    : number;
  remaining  : number;
}
// =======================================================================
// RAG/Activity Instructions
// =======================================================================

export interface RAGInstructions {
    id               : number;
    name             : string;
    instructions     : string;
    description      : string;
    activity         : number; // PK of Activity
    instruction_order: number;
}

export interface CreateRAGInstructionsPayload {
    name             : string;
    instructions     : string;
    description      : string;
    instruction_order?: number;
}

export interface UpdateRAGInstructionsPayload {
    name?            : string;
    instructions     : string;
    description      : string;
    instruction_order?: number;
}

// =======================================================================
// Users & Profiles
// =======================================================================
export interface User {
  id         : number;
  username   : string;
  first_name : string;
  last_name  : string;
  is_staff   : boolean;
}

// What a login is for (`Account.ROLE_CHOICES` in `backend/chat_app/models/accounts.py`): a patient owns a profile and
// chats; a caregiver or a researcher monitors the participants linked to them, and a researcher also runs studies
export type AccountRole = "patient" | "caregiver" | "researcher" | "family" | "physician" | "other";
export interface Account {
    id            : number;
    user          : User;
    role          : AccountRole;
    study_account : boolean;   // Its login opens only its study session (false for a login without a profile of its own)
}

export interface Profile {
  id                    : number;
  account               : Account;
  zipcode               : string;
  birthDate             : string;
  locationStatus        : string;
  save_audio_by_default : boolean;
  settings              : UserSettings;
  goal                  : Goal;
}

// One participant on the admin settings page (`AdminProfileSerializer`)
export interface AdminProfile {
    id                     : number;
    user                   : User;
    save_audio_by_default  : boolean;             // Whether each new chat starts with its audio set to be saved
    run_biomarkers         : boolean;             // Whether their chats are scored for biomarkers (read as each chat starts)
    run_post_chat_analysis : boolean;             // Whether the LLM summarizes and rates each chat (read as each chat closes)
    debug_mode             : boolean;             // Their chat page opens in debug mode, and their chats are marked as debug sessions
    study_account          : boolean;             // Their login opens only its study session, and reads none of its chats (only staff and researchers change it)
    language               : LanguageChoice;      // Language their chats run in, where the chat type has it (US English otherwise)
    modelChoice            : AvatarModelChoice;   // Avatar their web chat page shows
    chat_count             : number;              // Chats so far (demo sessions left out)
    last_chat_at           : string | null;       // Start of the latest of those chats (null before the first)
    password_from_env      : boolean;             // Startup resets their password from the server's .env (staff can't change it here)
}

// Settings staff and caregivers can change for one participant (any of them may be sent alone; a password only by staff)
export type UpdateAdminProfilePayload = Partial<Pick<AdminProfile, "save_audio_by_default" | "run_biomarkers" | "run_post_chat_analysis" | "debug_mode" | "study_account" | "language" | "modelChoice">> & {password?: string};

// --------------------------------------------------------------------------------
// Admin Accounts
// --------------------------------------------------------------------------------
// One participant linked to a caregiver (`LinkedParticipantSerializer`; `id` is the profile ID)
export interface LinkedParticipant {
    id   : number;
    user : User;
}

// One caregiver or researcher on the admin accounts page (`AdminCaregiverSerializer`)
export interface AdminCaregiver {
    id           : number;                // Account ID
    user         : User;
    role         : AccountRole;           // Never "patient" (a participant has a card of its own)
    participants : LinkedParticipant[];   // Oldest link first (the first is what the caregiver pages show)
}

// A caregiver's whole new set of linked participants (profile IDs), and a new password when one was typed
export type UpdateCaregiverPayload = {participant_ids: number[]; password?: string};

// Kinds of login staff can create
export type NewAccountRole = "patient" | "caregiver" | "researcher";

// A new login created by staff (`AdminCreateAccountSerializer`)
export interface CreateAccountPayload {
    username   : string;
    password   : string;
    first_name : string;
    last_name  : string;
    role       : NewAccountRole;
}

export interface Access {
    id      : number;
    account : Account;
    profile : Profile;
}

// =======================================================================
// ChatSession Related Models
// =======================================================================
// Messages
export type ChatRole = "user" | "assistant";

export interface ChatWord {
  id         : number;
  word       : string;
  start_ts   : string;
  end_ts     : string;
  index      : number;
  confidence?: number | null;
}

// The levels an avatar's prop can be set to: no prop, shown and never used, or in use
// (copied from `PROP_LEVELS_WITH_PROP` in the backend's `harnesses/features/props/setting.py`)
export const PROP_LEVELS = ["none", "shown", "used"] as const;
export type PropLevel = (typeof PROP_LEVELS)[number];

// A chat's prop setting as the backend sends it: a level, or "" for a chat type without the setting
export type PropSetting = PropLevel | "";

// What a reply had to wait for once its words were ready ("": nothing), and what asked for it
// (copied from `HeldFor` in the backend's `websocket/services/chat_state.py`, with the "cut_off"
// that `reply_timing.py` adds, and from `ResponseTrigger` in `websocket/harnesses/base.py`)
export const REPLY_WAITS    = ["", "avatar", "paused", "manual", "cut_off"] as const;
export const REPLY_TRIGGERS = ["automatic", "reply_now", "harness"] as const;
export type ReplyWait    = (typeof REPLY_WAITS)[number];
export type ReplyTrigger = (typeof REPLY_TRIGGERS)[number];

// A sign of listening the avatar gave: at a pause in the user's speech, or while it held a reply back
// (copied from `VoiceSignKind` in the backend's `websocket/services/speech/voice_activity.py`)
export const VOICE_SIGN_KINDS = ["pause", "held"] as const;
export type VoiceSignKind = (typeof VOICE_SIGN_KINDS)[number];

// What the voice detector heard of the turn a reply answers, beside what Google heard
// Mirrors `VoiceDetector.heard_turn()` in backend/chat_app/websocket/services/speech/voice_activity.py
export interface VoiceTiming {
  heard_ms          : number | null;                                                    // Their first voice began -> the detector was sure of it (null: no voice under their words)
  words_ms          : number | null;                                                    // ...-> Google's first new words since then arrived (when the listening light comes on now)
  final_ms          : number | null;                                                    // Their last voice ended -> Google's final text arrived
  pauses            : {at_ms: number; ms: number; words: number}[];                     // Each pause between their voices: when it began (from their first voice), how long it was, and their words before it
  signs             : {kind: VoiceSignKind; at_ms: number; talk_ms: number | null}[];  // Each sign of listening given since then (`at_ms` from their first voice), and how soon after it they talked (negative: they already were; null: not by the reply)
  noise             : number;                                                           // Voices with no words since the last reply, while the avatar was quiet
  noise_over_avatar : number;                                                           // ...and over the avatar's voice
  no_voice          : number;                                                           // Their words with no voice under them
}

// One assistant reply's timing, stage by stage (`ChatMessage.timing`, and the `reply_timing` frame)
// Mirrors `ReplyTiming.record()` in backend/chat_app/websocket/services/reply_timing.py
// (a reply saved before version 2 lacks the fields marked `?`, and its times can be too short)
export interface ReplyTiming {
  version?         : number;                                        // Which records these are (2: words dated on the audio clock, and waiting told apart)
  stt_ms           : number | null;                                 // The user's last word ended -> the reply started: `final_ms` and `wait_ms` together (null without word times)
  final_ms?        : number | null;                                 // ...their last word ended -> Google's final text
  wait_ms?         : number | null;                                 // ...the final text -> the reply started
  wait_for?        : ReplyWait;                                     // What it waited for
  trigger?         : ReplyTrigger;                                  // What asked for the reply
  dropped?         : number;                                        // Replies to the same words dropped before it, because the user went on
  generate_ms      : number;                                        // The chat type worked the reply out (its whole `generate`, holds included)
  calls            : {label: string; at_ms: number; ms: number}[];  // Each model call: its label ("check" is the reply check), when it started in the reply, and how long it took
  hold_ms          : number | null;                                 // The reply gate held the reply this long (null when it didn't)
  save_ms?         : number | null;                                 // The exchange saved, and the reply's text sent (null until then)
  tts_ms           : number | null;                                 // The first sentence's speech synthesized (null until then, and when the backend doesn't speak)
  avatar_until_ms? : number | null;                                 // The user's last word ended -> the avatar stopped saying its last reply (null when it already had)
  delay_ms         : number | null;                                 // The user's last word ended -> the client reported the reply's audio started (null until then)
  voice?           : VoiceTiming | null;                            // What the voice detector heard of the turn (null while it was off; missing on a reply saved before it ran)
  features         : Record<string, boolean>;                       // The chat type's shared features, as switched for this reply
  prop?            : PropSetting;                                   // The level the avatar's prop was set to for this reply (missing on a reply saved before the setting existed)
}

// `ChatMessage.source` of words said over the avatar's voice only to show the user was listening
// (copied from `MESSAGE_SOURCE_BACKCHANNEL` in the backend's `consumers/processing/messages.py`)
export const MESSAGE_SOURCE_BACKCHANNEL = "backchannel";

export interface ChatMessage {
  id         : number;
  role       : ChatRole;
  content    : string;               // An assistant reply whose audio was cut off holds only the words heard, ending with "—"
  ts         : string;
  start_ts ? : string | null;
  end_ts   ? : string | null;
  timing   ? : ReplyTiming | null;   // Assistant replies only (null for supplied replies and before timing was saved)
  source   ? : string;               // "backchannel" for a sign of listening that got no reply ("" for an ordinary message)
  unsaid   ? : string;               // The rest of a reply whose audio was cut off ("" for one said in full)
  words    ? : ChatWord[];
}

// Biomarkers (string fallback for unknown score types)
export type BiomarkerType =
  | "AlteredGrammar"
  | "Anomia"
  | "Pragmatic"
  | "Pronunciation"
  | "Prosody"
  | "Turntaking"
  | "Perplexity"
  | string;
export interface ChatBiomarkerScore {
  id         : number;
  score_type : BiomarkerType;
  score      : number;
  ts         : string;
  message?   : number | null;
  start_ts?  : string | null;
  end_ts?    : string | null;
}

export interface AlbumImage {
    id              : number;
    topic           : string;
    url             : string;
    photographer    : string;
    photographer_url: string;
}

export interface SessionAudio {
  storage_backend  : "local" | "gcs";
  started_at       : string | null;
  sample_rate      : number | null;
  channels         : number | null;
  bits_per_sample  : number | null;
  duration_seconds : number | null;
  size_bytes       : number | null;
  sha256           : string | null;
  created_at       : string;
}

// One chat as the chat lists carry it: everything but its transcript, scores, and recording
// (`ChatSessionSummarySerializer`)
export interface ChatSessionSummary {
  id        : number;
  profile   : Profile;
  source    : string;
  date      : string;
  is_active : boolean;

  start_ts       : string;
  end_ts         : string | null;
  duration       : number;         // in seconds

  topics    : string[] | null;
  image     : AlbumImage;
  sentiment : "Very Positive" | "Positive" | "Neutral" | "Negative" | "Very Negative" | "N/A" | string;
  emotion   : string | null;
  notes     : string | null;
  summary   : string | null;

  // Null until the chat's analysis runs (and always, with the participant's analysis off)
  risk_level    : number   | null;
  risk_quotes   : string[] | null;
  risk_reason   : string   | null;

  taskType      : string;
  taskSubtype   : string | null;

  chat_type     : string;          // Harness that ran ("" on sessions from before chat types were recorded)
  condition     : string;          // Its cue set, from a task chat's run ("" for a chat without one)
  variant       : string;          // Its task content, from a task chat's run ("" for a chat without one)
  debug_mode    : boolean;         // Started in debug mode (its features may have been switched partway through)

  message_count   : number;                   // How many messages it has
  average_scores  : Record<string, number>;   // Its mean score for each biomarker it has scores for
}

// One chat in full: its summary, its starting setup, and its transcript, scores, and recording
// (`ChatSessionSerializer`)
export interface ChatSession extends ChatSessionSummary {
  avatar     : string;               // Avatar it started with (`ChatRun.AVATAR_CHOICES`; "" when not recorded)
  subtitles  : boolean | null;       // Subtitles on at the start (null when not recorded)
  language   : LanguageChoice | "";  // The language the chat ran in ("" when not recorded)
  audio      : SessionAudio | null;
  messages   : ChatMessage[];
  biomarkers : ChatBiomarkerScore[];
}

// =======================================================================
// Map Task maps (`backend/chat_app/websocket/harnesses/map_task/maps.py`:
// `giver_view` and `follower_view`)
// =======================================================================
// A point on a Map Task map: 0-1 across and down from its top-left, as the avatar reads it
export type MapPoint = [number, number];

// The paper a Map Task map is on: wide, or tall (the HCRC corpus's maps)
export type MapShape = "landscape" | "portrait";

// One landmark as a map draws it
export interface MapTaskLandmark {
    id     : string;     // The same on both maps
    label  : string;     // What this map calls it
    icon   : string;     // Picture name (`components/map_task/mapTaskIcons.ts`)
    at     : MapPoint;   // Its center
    radius : number;     // How far it reaches from its center, in map widths
}

// The participant's map: its paper, its landmarks, and the route from the start to the finish
export interface MapTaskGiverMap {
    shape     : MapShape;
    landmarks : MapTaskLandmark[];
    route     : MapPoint[];   // The first point is the start, the last the finish
}

// The avatar's map: its paper, its landmarks, and where it starts
export interface MapTaskFollowerMap {
    shape     : MapShape;
    landmarks : MapTaskLandmark[];
    start     : MapPoint;
}

// =======================================================================
// Auth
// =======================================================================
// User verification token
export type Tokens = { access: string; refresh: string, user: User };

export interface Download {
    fileName            : string;
    fileContents        : string;
}

// One saved Map Task reply: the kind of turn it answered, what it did, and the waypoints it added
// (copied from `MapTaskReply` in `backend/chat_app/websocket/harnesses/map_task/harness.py`)
export type MapTaskReplyRecord = {
    route     : "simple_question" | "instruction" | "mismatch" | "other";
    act       : "acknowledge" | "answer" | "clarify" | "report_missing" | "finish" | "other";
    waypoints : number;
};

// Private task history from /api/chatsession/<id>/task-history/ (staff, and linked caregivers and researchers)
export type MapTaskHistory = {
    kind     : "map_task";
    giver    : MapTaskGiverMap;
    follower : MapTaskFollowerMap;
    path     : MapPoint[] | null;
    position : MapPoint | null;
    replies? : MapTaskReplyRecord[] | null;  // Absent from snapshots saved before replies were recorded; null for an unsaved session
    intro?   : IntroRecord | null;           // Absent from snapshots saved before the intro; null for a chat without one
    ended?   : MapTaskEnd | null;            // Absent from snapshots saved before the task could end itself; null when it didn't
};

// How a Map Task ended itself (copied from `MapTaskEnd` in `harnesses/map_task/finish.py`)
export type MapTaskEnd = "reached_finish" | "giver_confirmed";

// How a task chat's intro went (copied from `intro_record` in `harnesses/features/intro/flow.py`)
export type IntroRecord = {
    knew_task : boolean | null;  // Whether they said they had done one before (null: they didn't say)
    explained : boolean;         // They heard how the task works
    questions : number;          // Their questions about the task that the avatar answered
    finished  : boolean;         // The intro reached the task
};

// The planning chat types: one task under two names, so each one's card, reveal, and task history has the
// same shape, and carries its own chat type as its `kind`
// (the `PlanningHarness` subclasses in `backend/chat_app/websocket/harnesses/`)
export const PLANNING_CHAT_TYPES = ["cooperative_planning", "negotiation"] as const;
export type  PlanningChatType    = (typeof PLANNING_CHAT_TYPES)[number];

// Whether a chat type's name is a planning chat type's
export function isPlanningChatType(name: unknown): name is PlanningChatType {
    return PLANNING_CHAT_TYPES.some((chatType: PlanningChatType) => chatType === name);
}

// Whether a card, a reveal, or a task history is a planning chat type's
export function isPlanningKind<Sent extends {kind: string}>(
    sent : Sent | null | undefined,  // What a task chat type sent (null or undefined until it has)
): sent is Extract<Sent, {kind: PlanningChatType}> {
    return (sent !== null) && (sent !== undefined) && isPlanningChatType(sent.kind);
}

// One side of the planning task: the participant, or the avatar
export type PlanningSide = "user" | "avatar";

// Planning choices retain pending proposals and refusals, separately from agreements
export type PlanningItemHistory = {
    id    : string;
    label : string;
    state : {
        agreed        : string | null;
        suggested_by? : PlanningSide | null;   // Who first put the agreed choice forward (absent from snapshots saved before it was kept)
        settling?     : {choice: string; by: PlanningSide} | null;  // A choice waiting for a yes (only in snapshots saved before a yes settled an item at once)
        suggestions   : {choice: string; by: PlanningSide}[];
        refused       : {choice: string; by: PlanningSide; reason: string; suggested_by?: PlanningSide | null}[];
        put_forward?  : {choice: string; by: PlanningSide}[];  // Every choice either side put forward, with the side that did first
    } | null;
};

// The scenario and both sides' constraints are private task materials
export type PlanningTaskHistory = {
    kind                    : PlanningChatType;
    title                   : string;
    event                   : string;
    participant_brief?      : string;    // Absent from snapshots saved before scenarios had briefs
    avatar_brief?           : string;
    participant_constraints : string[];
    avatar_constraints      : string[];
    stage                   : "planning" | "final_check" | "approved" | null;
    items                   : PlanningItemHistory[];
    user_wants              : string[];
    user_avoids             : string[];
    avatar_mentioned?       : string[];            // The avatar's constraints it mentioned, in order (absent from older snapshots)
    intro?                  : IntroRecord | null;  // Absent from snapshots saved before the intro; null for a chat without one
};

// What one reply on an elicitation thread did (copied from `ThreadReply` in `speech_elicitation/harness.py`)
export type ElicitationThreadReply = "follow_up" | "share" | "challenge" | "wind_down" | "fallback";

// One elicitation thread: the question that opened it, and each reply on it after that
export type ElicitationThread = {question: string; replies: ElicitationThreadReply[]};

// The topic and every thread (null fields for an unsaved older session)
export type ElicitationTaskHistory = {
    kind           : "speech_elicitation";
    opening        : string;
    angles         : string[];
    threads        : ElicitationThread[] | null;
    clarifications : number | null;
    wound_down     : boolean | null;
};

// Unsaved older sessions may show current variant materials, without historical outcomes
export type SessionTaskHistory = {recorded: boolean; view: MapTaskHistory | PlanningTaskHistory | ElicitationTaskHistory | null};

// =======================================================================
// Study Library (questionnaires and text pages)
// =======================================================================
// Mirrors what `backend/chat_app/services/study/library.py` sends: `questionnaire_view`, and a
// text page file as written (its folder's README describes the files)

// The content languages a study's files and the participant's pages are written in, English first
// (`STUDY_CONTENTS` in that file: the `content` of each language a chat can run in)
export type ContentLanguage = "en" | "de" | "el";

// One thing a choice item offers, or a scale's one answer apart from its points (saved by its id)
export type QuestionOption = {id: string; label: string};

// The scale a statement is rated on (an answer is a point's number, from `start`, or `apart`'s id)
export type RatingScale = {
    points : number;                  // How many points it has
    start  : 0 | 1;                   // The number of its first point
    low    : string;                  // The words at its first point
    high   : string;                  // The words at its last point
    labels : string[] | null;         // The words on every point (null when only the ends are named)
    apart  : QuestionOption | null;   // An answer that is not a point, such as "Didn't notice" (null: it has none)
};

// When a question is asked: only once an earlier choice question has one of these options picked
export type ShowIf = {item: string; any_of: string[]};

// What every question has
type QuestionBase = {
    id       : string;          // What its answer is saved under
    required : boolean;         // It needs an answer whenever it is asked
    show_if  : ShowIf | null;   // Asked only after a certain answer to an earlier question (null: always asked)
};

// One question, by its `type`
export type QuestionItem = QuestionBase & (
    | {type: "rating"; text: string; scale: RatingScale; shared: boolean}   // `text` is "" for a pair of opposite words; `shared`: the scale is its section's
    | {type: "choice" | "multi_choice"; text: string; options: QuestionOption[]}
    | {type: "text"; text: string; long: boolean}                           // `long`: a box of several lines
    | {type: "number"; text: string; min: number | null; max: number | null; whole: boolean}
);

// A group of items under one heading ("" for no heading or paragraph)
export type QuestionSection = {title: string; text: string; items: QuestionItem[]};

// When in a session a questionnaire is meant for
export type QuestionnaireKind = "pre_session" | "mid_session" | "post_session";

// One questionnaire file in one language (`description` is its note for researchers)
export type Questionnaire = {
    description : string;
    kind        : QuestionnaireKind;
    version     : number;              // Raised whenever its questions or options change
    title       : string;
    intro       : string;              // "" for none
    sections    : QuestionSection[];
};

// One block of a text page: a heading, a paragraph, or a list of points
export type TextPageBlock = {type: "heading" | "text"; text: string} | {type: "list"; items: string[]};

// What a text page is: a page of instructions, or a break
export type TextPageKind = "instructions" | "break";

// One text page file in one language: a page of text with a Continue button
export type StudyTextPage = {description: string; kind: TextPageKind; title: string; blocks: TextPageBlock[]};

// One answer: a point's number (rating) or the number typed, an option's id or the words typed,
// several option ids, or the id of a scale's answer apart from its points
export type QuestionnaireAnswer  = number | string | string[];
export type QuestionnaireAnswers = Record<string, QuestionnaireAnswer>;   // By item id (an item unanswered, or not asked, has no entry)

// Why the backend refused one answer (`AnswerError` in `library.py`)
export const ANSWER_ERRORS = ["required", "invalid", "unknown_item"] as const;
export type AnswerError = (typeof ANSWER_ERRORS)[number];

// The whole library, from `GET /api/study/library/` (staff and researchers): every file in each language it has
export type LibraryQuestionnaire = {id: string; kind: QuestionnaireKind; version: number; translations: Record<string, Questionnaire>};
export type LibraryTextPage      = {id: string; kind: TextPageKind; translations: Record<string, StudyTextPage>};
export type StudyLibrary         = {
    languages      : ContentLanguage[];        // Every content language a file can have, English first
    questionnaires : LibraryQuestionnaire[];
    text_pages     : LibraryTextPage[];
};

// =======================================================================
// Speech Task Materials (`backend/chat_app/services/study/task_materials.py`)
// =======================================================================
// The lines the avatar opens a task with: what it is, how it works, and the task's own first line
export type TaskOpeningLines = {about: string; rules: string; start: string};

// One Map Task map in one language
export type MapTaskMaterials = {
    description : string;               // Where the map comes from
    giver       : MapTaskGiverMap;      // The participant's map, with its route
    follower    : MapTaskFollowerMap;   // The avatar's map, with its start
    lines       : TaskOpeningLines;     // What the avatar opens the task with
};

// One planning scenario in one language
export type PlanningMaterials = {
    description : string;                                                 // Where the scenario comes from
    card        : PlanningCard;                                           // The participant's card as a chat first sends it (a `task_card` frame's data)
    avatar      : {brief: string; constraints: string[]};                 // The avatar's own side, which the participant never sees
    items       : {id: string; label: string; also_called: string[]}[];   // What the two agree on, each with the other names it is heard as
    lines       : TaskOpeningLines & {closing: string};                   // What the avatar opens the task with, and its last line
};

// One speech elicitation topic in one language (its angles are English in every language)
export type ElicitationMaterials = {opening: string; angles: string[]};

// One variant of a task chat type, in each content language its chat type runs in
export type StudyTaskVariant<Materials> = {id: string; translations: Record<string, Materials>};

// One task chat type's variants, in the order clients pick them (the planning chat types' scenarios have one shape)
export type StudyTask =
    | {chat_type: "map_task";           variants: StudyTaskVariant<MapTaskMaterials>[]    }
    | {chat_type: PlanningChatType;     variants: StudyTaskVariant<PlanningMaterials>[]   }
    | {chat_type: "speech_elicitation"; variants: StudyTaskVariant<ElicitationMaterials>[]};

// What every speech task variant holds, from `GET /api/study/tasks/` (staff and researchers)
export type StudyTaskMaterials = {tasks: StudyTask[]};

// =======================================================================
// Study Protocols
// =======================================================================
// Mirrors `StudyProtocolSerializer` (`backend/chat_app/api/study/serializers.py`), and the
// step shapes in `backend/chat_app/services/study/protocols.py`

// One chat, with everything it runs with
export type ChatStep = {
    kind        : "chat";
    chat_type   : string;                    // The chat type that runs (a `CHAT_TYPES` name in the backend's `harnesses/registry.py`)
    condition   : string;                    // Its cue set ("" only for a chat type without conditions)
    variant     : string;                    // Its task content ("" only for a chat type without variants)
    features    : Record<string, boolean>;   // Each of the chat type's shared features, on or off as the chat starts
    prop        : PropSetting;               // The level its avatar's prop starts at ("" only for a chat type without the setting)
    subtitles   : boolean;                   // The participant's page shows the caption
    avatar      : string;                    // The avatar shown (an `AVATARS` id; "" for the account's own)
    show_reveal : boolean;                   // After the chat, the participant is shown what the task kept from them
    gate        : boolean;                   // The participant waits before this step until the researcher releases it
};

// A questionnaire or a text page (instructions, or a break) from the library, by its id
export type QuestionnaireStep = {kind: "questionnaire"; questionnaire: string; gate: boolean};
export type TextPageStep      = {kind: "text_page";     text_page: string;     gate: boolean};

// Any step of a protocol, told apart by its `kind`
export type ProtocolStep = ChatStep | QuestionnaireStep | TextPageStep;

// One protocol: its steps, in order, and whether it is final
export interface StudyProtocol {
    id            : number;
    name          : string;           // What the study pages list it by (no two protocols share one)
    description   : string;           // The researcher's own notes on it ("" for none)
    steps         : ProtocolStep[];
    show_progress : boolean;          // The participant sees how far along they are ("Part 3 of 10")
    locked        : boolean;          // Final: the backend refuses every change but its lock, and won't delete it
    created_by    : string | null;    // Username of whoever made it (null once that login is gone)
    created_at    : string;
    updated_at    : string;
}

// What the designer page saves of a protocol (its lock is changed on its own)
export type StudyProtocolBody = Pick<StudyProtocol, "name" | "description" | "steps" | "show_progress">;

// =======================================================================
// Study Sessions
// =======================================================================
// Mirrors `StudySessionSerializer`, `StudySessionDetailSerializer`, and `StudyStepSerializer`
// (`backend/chat_app/api/study/serializers.py`). The backend's `services/study/README.md`
// ("Sessions") says what each state means and what each move does

// Whether a session is running, finished, or was ended early (`StudySession.STATUS_CHOICES`)
export type StudySessionStatus = "active" | "completed" | "ended_early";

// Whether a step is still to do, done, or was passed over (`StudyStep.STATUS_CHOICES`)
export type StudyStepStatus = "pending" | "completed" | "skipped";

// Where a step stands (`step_state` in `backend/chat_app/services/study/sessions.py`): the step a
// running session is on is one of the first five, and every other step one of the last three
export type StudyStepState = "gated" | "ready" | "running" | "ended" | "interrupted" | "waiting" | "completed" | "skipped";

// How a chat ended (`ChatSession.END_REASON_CHOICES`; "" while it runs, and where none was saved)
export type ChatEndReason = "client" | "task" | "listener" | "idle" | "disconnected" | "";

// One attempt at a chat step: one chat the participant opened for it
export type StudyAttempt = {
    number       : number;          // Its place among the step's attempts, from 1
    chat_session : number;          // The chat itself (the admin chat pages open it by this id)
    started_at   : string;
    ended_at     : string | null;   // When its session closed (null until then)
    end_reason   : ChatEndReason;
    running      : boolean;         // Still going on
    spoke        : boolean;         // The participant took a turn in it
    counts       : boolean;         // It began after the step's last restart, so the step's state follows it
};

// A questionnaire step's answers, with the file's version and the language it was shown in
export type StudyResponse = {questionnaire: string; version: number; language: LanguageChoice; answers: QuestionnaireAnswers; submitted_at: string};

// One step of a session: the session's own copy of the protocol's step, and how far it got
export type StudyStep = {
    id           : number;
    position     : number;                 // Its place in the session, from 0
    kind         : ProtocolStep["kind"];
    config       : ProtocolStep;           // The step as the protocol had it when the session started
    status       : StudyStepStatus;
    state        : StudyStepState;
    released_at  : string | null;          // The researcher released its gate
    opened_at    : string | null;          // The participant's page was first given it
    completed_at : string | null;          // It was completed, or skipped (`status` says which)
    restarted_at : string | null;          // The researcher last restarted it
    attempts     : StudyAttempt[];         // A chat step's chats, oldest first ([] for another kind)
    response     : StudyResponse | null;   // A questionnaire step's answers (null until submitted, and for another kind)
    untranslated : boolean;                // Its file has no copy in the session's language (the English one is shown)
};

// The step a running session is on, as every session carries it
export type StudyCurrentStep = Pick<StudyStep, "id" | "position" | "config" | "state">;

// One session as the Study Sessions page lists it
export interface StudySessionSummary {
    id               : number;
    profile          : number;                    // The study account it runs on (a profile id)
    username         : string;                    // That account's username
    protocol         : number;                    // The protocol it was started from
    protocol_name    : string;                    // That protocol's name as it is now
    participant_code : string;                    // The participant's ID, as the researcher typed it (it may repeat)
    is_pilot         : boolean;                   // A trial run, not study data
    notes            : string;                    // The researcher's own notes ("" for none)
    status           : StudySessionStatus;
    language         : LanguageChoice;            // The language its pages and chats run in, fixed when it started
    show_progress    : boolean;                   // The participant sees how far along they are
    started_by       : string | null;             // Username of whoever started it (null once that login is gone)
    started_at       : string;
    ended_at         : string | null;             // null while it runs
    steps_total      : number;                    // How many steps it has
    steps_done       : number;                    // How many of them are completed or skipped
    current_step     : StudyCurrentStep | null;   // The step it is on (null once it is over)
}

// One session whole: its summary, and every step in order
export interface StudySession extends StudySessionSummary {
    steps : StudyStep[];
}

// What starts a session, and what can be corrected afterwards
export type StudySessionStart = {profile: number; protocol: number; participant_code: string; is_pilot: boolean; notes: string};
export type StudySessionEdit  = Pick<StudySessionSummary, "participant_code" | "is_pilot" | "notes">;

// The researcher's moves on one step, as the endpoint names them
export type StudyStepMove = "release" | "skip" | "restart" | "end-chat";

// =======================================================================
// A Study Account's Own Session
// =======================================================================
// Mirrors `participant_view` (`backend/chat_app/services/study/participant_view.py`): what a study
// account's page shows now. It never carries a chat step's condition, variant, or feature switches,
// and a file comes without its `description`, which is written for researchers

// How a chat step's chat is shown (the step itself supplies what the chat runs)
export type StudyChatShown = {
    chat_type   : string;    // The chat type: its heading, and what goes beside the avatar
    avatar      : string;    // The avatar the step fixes (an `AVATARS` id; "" for the account's own)
    subtitles   : boolean;   // The caption shows under the avatar
    show_reveal : boolean;   // The task's reveal comes as the chat ends
};

// Where an open step stands: the current step's states, apart from waiting for its release
export type StudyOpenState = Exclude<StudyStepState, "gated" | "waiting" | "completed" | "skipped">;

// A running session's step: only its id while it waits for its release, else what the page draws
// (`untranslated`: a pilot's file with no copy in the session's language yet, sent in English)
export type StudyShownStep =
    | {id: number; state: "gated"}
    | {id: number; state: StudyOpenState; kind: "text_page";     untranslated: boolean; text_page     : Omit<StudyTextPage, "description">}
    | {id: number; state: StudyOpenState; kind: "questionnaire"; untranslated: boolean; questionnaire : Omit<Questionnaire, "description">}
    | {id: number; state: StudyOpenState; kind: "chat";          chat: StudyChatShown};

// How far along a session is, for its "Part 3 of 10" marker
export type StudyProgress = {part: number; of: number};

// A study account's latest session: a running one, with the step it is on, or one that is over
export type StudyShownSession =
    | {id: number; status: "active"; language: LanguageChoice; progress: StudyProgress | null; step: StudyShownStep}   // `progress` is null when the protocol hides it
    | {id: number; status: "completed" | "ended_early"; ended_at: string};

// What `GET /api/study/session/` and both of the participant's moves answer: the account's latest
// session (null until one has run on it), and the content language the page's own words are in
export type StudyParticipantView = {session: StudyShownSession | null; content_language: ContentLanguage};
