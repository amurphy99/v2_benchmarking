/* Pick a prop, set the turn's state, run a turn, or move the prop by hand.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/components/PropTurnPanel`

The middle of the page's column of controls (how a prop looks is
`PropLookPanel`), as two groups under their headings:

  - Prop: which prop is on the page
  - Turn controls: the conversation state by hand (the one the avatar is in
    now is filled in, so the row follows a turn as it runs), a whole turn with
    a short think or a longer one, and what the avatar does before it turns to
    the prop (`utils/propTurns`)

What depends on the prop chosen sits in a box with a cyan outline at the end of
the turn controls: which hologram screens open, when the prop goes away once
the reply starts, and the prop's own moves by hand.

*/
import type { ReactElement } from "react";

// From this project
import type { LightState, PropName, PropScreens                    } from "@/hooks/live-chat/avatarPlanFrames";
import      { LIGHT_STATES                                         } from "@/hooks/live-chat/avatarPlanFrames";
import        ChoiceButtons                                          from "@/pages/avatar_demo/components/ChoiceButtons";
import      { DEMO_BUTTON_ROW, DEMO_DIVIDER, DEMO_HEADING          } from "@/pages/avatar_demo/utils/demoStyles";
import      { DEMO_HINT, DEMO_LABEL, DEMO_PROP_BOX, demoButton     } from "@/pages/avatar_demo/utils/demoStyles";
import type { PlanExample                                          } from "@/pages/avatar_demo/utils/planExamples";
import      { DEMO_STATE_LABELS                                    } from "@/pages/avatar_demo/utils/stateLightExamples";
import type { ConversationState                                    } from "@/pages/common/avatar/avatarRegistry";
import type { PropAway, TurnOptions                                } from "../utils/propTurns";
import      { PREVIEW_AWAY_LABELS, PREVIEW_AWAY_OPTIONS            } from "../utils/propTurns";
import      { PREVIEW_PROP_OPTIONS                                 } from "../utils/propTurns";

// The four conversation states, as the row that sets one
const PREVIEW_STATE_OPTIONS: [ConversationState, string][] = LIGHT_STATES.map((state: LightState): [ConversationState, string] => [state, DEMO_STATE_LABELS[state]]);

// Whether a turn starts with a moment of thought, and which hologram screens open
const PREVIEW_FIRST_OPTIONS: ["prop" | "ponder", string][] = [["prop", "Straight to the prop"], ["ponder", "Ponder first"]];
const PREVIEW_SCREEN_OPTIONS: [PropScreens, string][]      = [["both", "Both"], ["right", "Right"], ["left", "Left"]];


// ================================================================================
// Prop Turn Panel
// ================================================================================
// The prop picker, then the turn's states, the turns and their options, and the prop's own options and moves
export default function PropTurnPanel({prop, turn, state, moves, onProp, onTurn, onRun, onStop, onMove, onState}: {
    // What is on the page
    prop  : PropName;                   // The prop
    turn  : TurnOptions;                // The choices a turn is built from
    state : ConversationState | null;   // The conversation state the avatar is in now (null while an example plan sets it)
    moves : PlanExample[][];            // The prop's moves by hand, a row of buttons at a time

    // Choosing
    onProp : (prop: PropName) => void;      // Put another prop on the page
    onTurn : (turn: TurnOptions) => void;   // Change a turn's choices

    // Running
    onRun   : (long: boolean) => void;              // Run a turn (`long`: with a longer think)
    onStop  : () => void;                           // Stop whatever is running, and put the prop away
    onMove  : (move: PlanExample) => void;          // One move by hand
    onState : (state: ConversationState) => void;   // Show one conversation state by hand
}): ReactElement {
    return (
        <>
            {/* -------------------------------------------------------------------------------- */}
            {/* Prop */}
            {/* -------------------------------------------------------------------------------- */}
            <div className={DEMO_HEADING}>Prop</div>
            <ChoiceButtons label="" value={prop} options={PREVIEW_PROP_OPTIONS} onChange={onProp} />
            <div className={DEMO_DIVIDER} />

            {/* -------------------------------------------------------------------------------- */}
            {/* Turn Controls */}
            {/* -------------------------------------------------------------------------------- */}
            <div className={DEMO_HEADING}>Turn controls</div>
            <div className="flex flex-col gap-[8px]">
                {/* One state by hand (the state the avatar is in is the one filled in) */}
                <ChoiceButtons label="Set turn state" value={state} options={PREVIEW_STATE_OPTIONS} onChange={onState} />

                {/* A whole turn */}
                <p className={DEMO_HINT}>A full turn: Listening (while the user is talking), Thinking (prop interactions), and Speaking.</p>
                <div className={DEMO_BUTTON_ROW}>
                    <button className={demoButton("run")}   title="Idle, listening, thinking with the prop, then the sample reply." onClick={() => onRun(false)}>Run a turn</button>
                    <button className={demoButton("run")}   title="The same turn with a think nearly twice as long."              onClick={() => onRun(true )}>Longer turn</button>
                    <button className={demoButton("plain")} title="Stops whatever is running, and puts the prop away."            onClick={onStop            }>Stop</button>
                </div>
                <ChoiceButtons label="Action before using the prop" value={turn.thinkFirst ? "ponder" : "prop"} options={PREVIEW_FIRST_OPTIONS} onChange={(first: "prop" | "ponder") => onTurn({...turn, thinkFirst: first === "ponder"})} />

                {/* What depends on the prop chosen: a turn's choices only it has, and its moves by hand */}
                <div className={DEMO_PROP_BOX}>
                    {(prop === "hologram") ? <ChoiceButtons label="Screens that open" value={turn.screens} options={PREVIEW_SCREEN_OPTIONS} onChange={(screens: PropScreens) => onTurn({...turn, screens})} /> : null}
                    <ChoiceButtons label={PREVIEW_AWAY_LABELS[prop]} value={turn.away} options={PREVIEW_AWAY_OPTIONS[prop]} onChange={(away: PropAway) => onTurn({...turn, away})} />

                    <div className="flex flex-col gap-1">
                        <span className={DEMO_LABEL}>By hand</span>
                        {moves.map((row: PlanExample[]) => (
                            <div key={row[0].name} className="flex flex-wrap gap-1">
                                {row.map((move: PlanExample) => (
                                    <button key={move.name} className={demoButton("plain", true)} title={move.blurb} onClick={() => onMove(move)}>{move.name}</button>
                                ))}
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </>
    );
}
