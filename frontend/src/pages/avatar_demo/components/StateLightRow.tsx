/* One state's light on the demo page: a row of the State Lights group's table.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/components/StateLightRow`

The row's cells, for the group's grid to line up with the rows above and below
(`DEMO_LIGHT_COLUMNS` names them). The button shows the state on the avatar, and
each control changes one part of that state's light: its color, the zones that
take it, its strength, how long it takes to come in (its onset), and whether it
is steady or pulses. A pulse adds the strength each swell dims to (never above
the light's own) and how long a swell takes. A state can also show the color the
lights rest on, and then its other controls have nothing to change.

*/
import type { ChangeEvent, ReactElement } from "react";

// From this project
import      { btnClass              } from "@/hooks/chat-listener/chat-controls/styles";
import type { LightState, LightZone } from "@/hooks/live-chat/avatarPlanFrames";
import      { LIGHT_ZONES           } from "@/hooks/live-chat/avatarPlanFrames";
import type { StateLook             } from "../utils/stateLightExamples";
import      { DEMO_STATE_LABELS     } from "../utils/stateLightExamples";
import      { DEMO_ROW_SELECT       } from "./LightColorSelect";
import        LightColorSelect        from "./LightColorSelect";

// The table's columns, in the order a row fills them (the swatch has no name)
export const DEMO_LIGHT_COLUMNS = ["State", "Color", "", "Zones", "Strength", "Onset", "Pattern", "Dims to", "Every"];

// What each zone's button says
const DEMO_ROW_ZONES: Record<LightZone, string> = {antennas: "Antennas", face: "Face", glow: "Glow"};

// The strengths on offer, and how long a light can take to come in (ms)
const DEMO_ROW_STRENGTHS = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const DEMO_ROW_ONSETS_MS = [0, 120, 250, 400, 600, 1_000, 1_500, 2_500, 4_000];

// The two patterns, as the picker's values
const DEMO_ROW_STEADY = "steady";
const DEMO_ROW_PULSE  = "pulse";

// The strengths a pulse can dim to (every 5%, up to the light's own), and the lengths of one swell (ms)
const DEMO_ROW_PULSE_LOWS = Array.from({length: 21}, (_: unknown, i: number): number => i / 20);
const DEMO_ROW_PULSE_MS   = [700, 1_000, 1_400, 2_000, 2_500, 3_000, 3_500, 4_000, 4_500, 5_000];


// ================================================================================
// State Light Row
// ================================================================================
// One state's button and the controls for its light, a cell per column
export default function StateLightRow({state, look, showing, onShow, onChange}: {
    state    : LightState;                  // The state this row is for
    look     : StateLook;                   // Its light
    showing  : boolean;                     // The avatar is showing this state
    onShow   : () => void;                  // Show the state on the avatar
    onChange : (look: StateLook) => void;   // Replace its light with one part changed
}): ReactElement {
    const own   = (look.color === null);
    const label = DEMO_STATE_LABELS[state];

    // Turn one zone on or off, keeping the zones in their usual order
    const toggleZone = (zone: LightZone): void => {
        const on = look.zones.includes(zone);
        onChange({...look, zones: LIGHT_ZONES.filter((each: LightZone) => (each === zone) ? !on : look.zones.includes(each))});
    };

    // A new strength keeps the pulse's low point at or under it
    const changeStrength = (strength: number): void => onChange({...look, strength, pulseLow: Math.min(look.pulseLow, strength)});

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <>
            {/* -------------------------------------------------------------------------------- */}
            {/* State and Color */}
            {/* -------------------------------------------------------------------------------- */}
            <button className={`${btnClass(false, showing ? "primary" : "secondary")} w-24`} onClick={onShow}>{label}</button>

            {/* Color and its swatch (no light shows the color the lights rest on) */}
            <LightColorSelect color={look.color} label={`${label} color`} ownLabel="none" ownSwatch={null} onChange={(color: string | null) => onChange({...look, color})} />

            {/* -------------------------------------------------------------------------------- */}
            {/* Zones, Strength, Onset, and Pattern */}
            {/* -------------------------------------------------------------------------------- */}
            {/* Zones that take the color (at least one) */}
            <div className="flex gap-1">
                {LIGHT_ZONES.map((zone: LightZone) => {
                    const on   = look.zones.includes(zone);
                    const last = on && (look.zones.length === 1);
                    return <button key={zone} className={btnClass(own || last, on ? "primary" : "secondary")} disabled={own || last} onClick={() => toggleZone(zone)}>{DEMO_ROW_ZONES[zone]}</button>;
                })}
            </div>

            <select className={DEMO_ROW_SELECT} aria-label={`${label} strength`} disabled={own} value={look.strength} onChange={(event: ChangeEvent<HTMLSelectElement>) => changeStrength(Number(event.target.value))}>
                {DEMO_ROW_STRENGTHS.map((strength: number) => <option key={strength} value={strength}>{Math.round(strength * 100)}%</option>)}
            </select>

            <select className={DEMO_ROW_SELECT} aria-label={`${label} onset`} disabled={own} value={look.onsetMs} onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange({...look, onsetMs: Number(event.target.value)})}>
                {DEMO_ROW_ONSETS_MS.map((ms: number) => <option key={ms} value={ms}>{ms / 1_000} s</option>)}
            </select>

            <select className={DEMO_ROW_SELECT} aria-label={`${label} pattern`} disabled={own} value={look.pulses ? DEMO_ROW_PULSE : DEMO_ROW_STEADY} onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange({...look, pulses: event.target.value === DEMO_ROW_PULSE})}>
                <option value={DEMO_ROW_STEADY}>Steady</option>
                <option value={DEMO_ROW_PULSE}>Pulse</option>
            </select>

            {/* -------------------------------------------------------------------------------- */}
            {/* A Pulse's Low Point and Swell Length */}
            {/* -------------------------------------------------------------------------------- */}
            {/* Both cells stay empty for a steady light */}
            {look.pulses ? (
                <select className={DEMO_ROW_SELECT} aria-label={`${label} pulse low`} disabled={own} value={look.pulseLow} onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange({...look, pulseLow: Number(event.target.value)})}>
                    {DEMO_ROW_PULSE_LOWS.filter((low: number) => low <= look.strength).map((low: number) => <option key={low} value={low}>{Math.round(low * 100)}%</option>)}
                </select>
            ) : <span />}
            {look.pulses ? (
                <select className={DEMO_ROW_SELECT} aria-label={`${label} pulse length`} disabled={own} value={look.pulseMs} onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange({...look, pulseMs: Number(event.target.value)})}>
                    {DEMO_ROW_PULSE_MS.map((ms: number) => <option key={ms} value={ms}>{ms / 1_000} s</option>)}
                </select>
            ) : <span />}
        </>
    );
}
