/* Demo controls for the state lights: a light for each conversation state.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/components/StateLightsGroup`

Shown for avatars drawn with lights (the Robot). A chat's setup gives each
conversation state a light (`backend/.../consumers/HARNESS_PROTOCOL.md` §2), and
the avatar shows the light of the state it is in, over the color the lights rest
on (the avatar's own, or the table's in its place). This group edits such a
table (a grid: a row per state, a column per part of its light) and plays the
backend's part with it: every change sends the setup that carries the table and
a plan that sets the state being edited, through the same checks and scheduler a
chat uses. The runs walk the table through a whole turn,
and "Copy table" gives it in the setup's form (the backend's config holds its
`own` apart, in `harnesses/features/state_lights/config.py`).

Only the page can show "speaking" (it hears the reply), so that row's button
asks the page for it. While a setup is on, plans set the conversation state and
the face controls' state buttons have no effect: "Lights off" forgets the setup.

*/
import type { ReactElement } from "react";
import      { useState     } from "react";
import        toast          from "react-hot-toast";

// From this project
import type { LightState                                             } from "@/hooks/live-chat/avatarPlanFrames";
import      { LIGHT_STATES                                           } from "@/hooks/live-chat/avatarPlanFrames";
import      { DEMO_BUTTON_ROW, DEMO_DIVIDER, DEMO_HEADING            } from "../utils/demoStyles";
import      { DEMO_HINT, DEMO_LABEL, DEMO_PANEL, demoButton          } from "../utils/demoStyles";
import type { PlanExample                                            } from "../utils/planExamples";
import type { StateLightPreset, StateLook, StateLookTable            } from "../utils/stateLightExamples";
import      { DEMO_STATE_LIGHT_PRESETS, stateExample, stateLightRuns } from "../utils/stateLightExamples";
import      { stateLightsFrame                                       } from "../utils/stateLightExamples";
import        ExampleButtons                                           from "./ExampleButtons";
import        LightColorSelect                                         from "./LightColorSelect";
import      { DEMO_LIGHT_COLUMNS                                     } from "./StateLightRow";
import        StateLightRow                                            from "./StateLightRow";

// The avatar's own color, for the swatch beside "its own" (the Robot's lilac)
const DEMO_OWN_COLOR = "lilac";


// ================================================================================
// State Lights Group
// ================================================================================
// A light for each conversation state, the presets to start from, and runs through a turn
export default function StateLightsGroup({onRun, onSpeaking, onClearSetup}: {
    onRun        : (example: PlanExample) => void;   // Run one example (showing a state is a one-step one)
    onSpeaking   : (on: boolean) => void;            // Show the page's "speaking", or leave it
    onClearSetup : () => void;                       // Forget the setup: no state has a light, and the page's own state counts again
}): ReactElement {
    // Every state's light, and the state the avatar was last asked to show (null before any, and after "Lights off")
    const [table, setTable] = useState<StateLookTable>(DEMO_STATE_LIGHT_PRESETS[0].table);
    const [shown, setShown] = useState<LightState | null>(null);

    // Show one state with a table's lights (the run stops any "speaking" first, so the page is asked after it)
    const show = (state: LightState, lights: StateLookTable): void => {
        setShown(state);
        onRun(stateExample(lights, state));
        onSpeaking(state === "speaking");
    };

    // Change one state's light, and show that state with it
    const change = (state: LightState, look: StateLook): void => {
        const next = {...table, [state]: look};
        setTable(next);
        show(state, next);
    };

    // Change the color the lights rest on, showing the state that was showing (idle before any)
    const changeOwn = (own: string | null): void => {
        const next = {...table, own};
        setTable(next);
        show(shown ?? "idle", next);
    };

    // Start over from a preset, showing the state that was showing (idle before any)
    const startFrom = (preset: StateLightPreset): void => {
        setTable(preset.table);
        show(shown ?? "idle", preset.table);
    };

    // A run through a turn leaves "speaking" to the reply it plays
    const runTurn = (example: PlanExample): void => {
        setShown(null);
        onSpeaking(false);
        onRun(example);
    };

    // No state has a light any more, and the page's own conversation state counts again
    const lightsOff = (): void => {
        setShown(null);
        onSpeaking(false);
        onClearSetup();
    };

    // Copy the table as the backend's config holds it (a browser that refuses says why)
    const copyTable = (): void => {
        navigator.clipboard.writeText(JSON.stringify(stateLightsFrame(table), null, 4))
            .then((): string => toast.success("State lights table copied"))
            .catch((error: Error): string => toast.error(error.message));
    };

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <div className={DEMO_PANEL}>
            {/* -------------------------------------------------------------------------------- */}
            {/* The Table: One Row per State */}
            {/* -------------------------------------------------------------------------------- */}
            <div className="flex flex-wrap items-baseline gap-x-[10px]">
                <div className={DEMO_HEADING}>Each state's light</div>
                <p className={DEMO_HINT}>A state's button shows the state, and a change shows it too.</p>
            </div>
            <div className="overflow-x-auto">
                <div className="grid w-max grid-cols-[repeat(9,auto)] items-center gap-x-[8px] gap-y-[6px]">
                    {DEMO_LIGHT_COLUMNS.map((name: string, i: number) => <div key={i} className={DEMO_LABEL}>{name}</div>)}

                    {LIGHT_STATES.map((state: LightState) => (
                        <StateLightRow
                            key      = {state}
                            state    = {state}
                            look     = {table[state]}
                            showing  = {state === shown}
                            onShow   = {() => show(state, table)}
                            onChange = {(look: StateLook) => change(state, look)}
                        />
                    ))}

                    {/* Last, the color under every light, in place of the avatar's own */}
                    <div className="text-[13px]">Rests on</div>
                    <LightColorSelect color={table.own} label="Color the lights rest on" ownLabel="its own" ownSwatch={DEMO_OWN_COLOR} onChange={changeOwn} />
                    <div className="col-span-6" />
                </div>
            </div>

            <div className={DEMO_DIVIDER} />

            {/* -------------------------------------------------------------------------------- */}
            {/* Presets */}
            {/* -------------------------------------------------------------------------------- */}
            <div className="flex flex-wrap items-start justify-between gap-x-[18px]">
                <div className={DEMO_HEADING}>Start from</div>
                <div className={DEMO_BUTTON_ROW}>
                    <button className={demoButton("plain", true)} onClick={copyTable}>Copy table</button>
                    <button className={demoButton("plain", true)} onClick={lightsOff}>Lights off</button>
                </div>
            </div>
            <div className={DEMO_BUTTON_ROW}>
                {DEMO_STATE_LIGHT_PRESETS.map((preset: StateLightPreset) => (
                    <button key={preset.name} className={demoButton("plain")} title={preset.blurb} onClick={() => startFrom(preset)}>{preset.name}</button>
                ))}
            </div>
            <div className={DEMO_DIVIDER} />

            {/* -------------------------------------------------------------------------------- */}
            {/* Runs */}
            {/* -------------------------------------------------------------------------------- */}
            <div className={DEMO_HEADING}>A turn with these lights</div>
            <ExampleButtons examples={stateLightRuns(table)} onRun={runTurn} />
        </div>
    );
}
