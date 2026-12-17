/* Demo controls for the avatars' optional handle methods.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/components/FaceControlsGroup`

Conversation state, gaze, the mouth (simulated talking, a manual level, and
the sample spoken reply: on its own or after a simulated "user just finished"
think, with an extra sentence-break pause and its current speech phase), and
sleep. Each section shows only when the selected avatar lists that feature, so
the clip-based robots never show controls they would ignore. Under the avatar
the panel is wide, so the sections sit side by side (sleep under the
conversation state).

*/
import type { ChangeEvent, ReactElement } from "react";

// From this project
import type { AvatarFeature, ConversationState, SpeechPhase } from "@/pages/common/avatar/avatarRegistry";
import      { DEMO_BUTTON_ROW, DEMO_HINT, DEMO_LABEL        } from "../utils/demoStyles";
import      { DEMO_PANEL, DEMO_SLIDER, demoButton           } from "../utils/demoStyles";
import      { DEMO_STATE_LABELS                             } from "../utils/stateLightExamples";
import        ChoiceButtons                                   from "./ChoiceButtons";
import type { GazePoint                                     } from "./GazePad";
import        GazePad                                         from "./GazePad";

// Conversation states in button order
const DEMO_CONVERSATION_STATES: [ConversationState, string][] = [["idle", DEMO_STATE_LABELS.idle], ["listening", DEMO_STATE_LABELS.listening], ["thinking", DEMO_STATE_LABELS.thinking], ["speaking", DEMO_STATE_LABELS.speaking]];

// Asleep or awake, as the pair of buttons that sends one
const DEMO_SLEEP_OPTIONS: ["asleep" | "awake", string][] = [["asleep", "Sleep"], ["awake", "Wake up"]];

// Seconds of silence the picker can add to the sample reply's sentence break
const DEMO_EXTRA_PAUSE_OPTIONS_SEC: [number, string][] = [[0, "+0 s"], [0.25, "+0.25 s"], [0.50, "+0.5 s"], [1, "+1 s"]];


// ================================================================================
// Face Controls
// ================================================================================
// Buttons, a gaze pad, mouth controls, and sleep buttons for the features the avatar supports
export default function FaceControlsGroup({features, conversationState, onConversationState, gazePoint, onGaze, onClearGaze, talking, onTalkingChange, mouthLevel, onMouthLevel, replyPlaying, onPlayReply, onPlayTurn, extraPauseSec, onExtraPause, speechPhase, asleep, onAsleepChange}: {
    // Which sections to show
    features : AvatarFeature[];   // Optional handle methods the avatar implements

    // Conversation state
    conversationState   : ConversationState;                    // State sent last
    onConversationState : (state: ConversationState) => void;   // Send a new state

    // Gaze
    gazePoint   : GazePoint | null;                 // Point sent last (null while gaze is automatic)
    onGaze      : (x: number, y: number) => void;   // Point the eyes somewhere
    onClearGaze : () => void;                       // Go back to automatic gaze

    // Mouth
    talking         : boolean;                      // Simulated speech is running
    onTalkingChange : (talking: boolean) => void;   // Start or stop simulated speech
    mouthLevel      : number;                       // Manual voice level, 0 to 1
    onMouthLevel    : (level: number) => void;      // Set the manual voice level

    // Sample spoken reply
    replyPlaying  : boolean;                   // The sample reply's audio is playing
    onPlayReply   : () => void;                // Play it from the start
    onPlayTurn    : () => void;                // Think for a moment as if the user just finished, then play it
    extraPauseSec : number;                    // Silence added to its sentence break
    onExtraPause  : (sec: number) => void;     // Choose that silence
    speechPhase   : SpeechPhase;               // Where the avatar is in it ("none" when not speaking)

    // Sleep
    asleep         : boolean;                     // The avatar was last sent to sleep
    onAsleepChange : (asleep: boolean) => void;   // Send it to sleep, or wake it up
}): ReactElement {
    return (
        <div className={DEMO_PANEL}>
            <div className="grid grid-cols-1 gap-x-[24px] gap-y-[14px] sm:grid-cols-2 xl:grid-cols-[minmax(11rem,1fr)_auto_minmax(0,1.3fr)]">
                {/* Conversation state with sleep under it */}
                <div className="flex flex-col gap-[14px]">
                    {/* -------------------------------------------------------------------------------- */}
                    {/* Conversation State */}
                    {/* -------------------------------------------------------------------------------- */}
                    {features.includes("conversationState") ? (
                        <ChoiceButtons label="Conversation state" value={conversationState} options={DEMO_CONVERSATION_STATES} onChange={onConversationState} />
                    ) : null}

                    {/* -------------------------------------------------------------------------------- */}
                    {/* Sleep */}
                    {/* -------------------------------------------------------------------------------- */}
                    {features.includes("sleep") ? (
                        <ChoiceButtons label="Sleep (while a chat is stopped)" value={asleep ? "asleep" : "awake"} options={DEMO_SLEEP_OPTIONS} onChange={(choice: "asleep" | "awake") => onAsleepChange(choice === "asleep")} />
                    ) : null}
                </div>

                {/* -------------------------------------------------------------------------------- */}
                {/* Gaze */}
                {/* -------------------------------------------------------------------------------- */}
                {features.includes("gaze") ? (
                    <div className="flex flex-col gap-1">
                        <span className={DEMO_LABEL}>Gaze (click or drag)</span>
                        <div className="flex items-start gap-[10px]">
                            <GazePad point={gazePoint} onGaze={onGaze} />
                            <div className="flex flex-col gap-1">
                                <button className={demoButton("plain", true)} onClick={() => onGaze(0, 0)}>Center</button>
                                <button className={demoButton((gazePoint === null) ? "on" : "plain", true)} aria-pressed={gazePoint === null} onClick={onClearGaze}>Auto</button>
                            </div>
                        </div>
                    </div>
                ) : null}

                {/* -------------------------------------------------------------------------------- */}
                {/* Mouth */}
                {/* -------------------------------------------------------------------------------- */}
                {features.includes("speechLevel") ? (
                    <div className="flex flex-col gap-[8px]">
                        {/* The sample reply runs the real audio path (mouth and speech gaze) */}
                        <div className="flex flex-col gap-1">
                            <span className={DEMO_LABEL}>Mouth: the sample reply</span>
                            <div className={DEMO_BUTTON_ROW}>
                                <button className={demoButton("run")} onClick={onPlayReply}>{replyPlaying ? "Playing sample reply..." : "Play sample reply"}</button>
                                <button className={demoButton("run")} onClick={onPlayTurn}>Think, then reply</button>
                            </div>
                        </div>

                        {/* Extra silence in the reply's sentence break, and where the avatar is in the reply */}
                        <ChoiceButtons label="Extra pause at the sentence break" value={extraPauseSec} options={DEMO_EXTRA_PAUSE_OPTIONS_SEC} onChange={onExtraPause} />
                        {features.includes("speechGaze") ? (
                            <p className={DEMO_HINT}>Speech phase: <b className="text-admin-text">{speechPhase}</b></p>
                        ) : null}

                        {/* Simulated syllables, or a fixed level */}
                        <div className="flex flex-col gap-1">
                            <span className={DEMO_LABEL}>Mouth: by hand</span>
                            <div className="flex items-center gap-[10px]">
                                <button className={demoButton(talking ? "on" : "plain", true)} aria-pressed={talking} onClick={() => onTalkingChange(!talking)}>{talking ? "Stop talking" : "Simulate talking"}</button>
                                <input
                                    type       = "range"
                                    className  = {`${DEMO_SLIDER} flex-1`}
                                    aria-label = "Voice level"
                                    min        = {0}
                                    max        = {1}
                                    step       = {0.05}
                                    value      = {mouthLevel}
                                    disabled   = {talking}
                                    onChange   = {(event: ChangeEvent<HTMLInputElement>) => onMouthLevel(Number(event.target.value))}
                                />
                            </div>
                        </div>
                    </div>
                ) : null}
            </div>
        </div>
    );
}
