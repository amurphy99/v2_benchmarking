/* Demo controls for the avatar's lights: a color on some of them, by hand.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/components/LightsGroup`

Shown for avatars drawn with lights (the Robot). A color button sends a one-step
plan with a `light` action (`backend/.../consumers/HARNESS_PROTOCOL.md` §3.3)
through the same checks and scheduler a chat uses, so what shows here is what a
backend plan would show. The choices beside the colors (which zones take the
color, how strongly, for how long, and how fast it fades) go into that action.

Changing a choice shows the last color again with it, so two settings can be
compared with one click each. A light sits over whatever face is showing: hold
an expression from the action buttons first to see the two together.

*/
import type { ChangeEvent, ReactElement } from "react";
import      { useState                  } from "react";

// From this project
import type { LightZone                                     } from "@/hooks/live-chat/avatarPlanFrames";
import      { LIGHT_COLORS, LIGHT_ZONES                     } from "@/hooks/live-chat/avatarPlanFrames";
import      { DEMO_DIVIDER, DEMO_HEADING, DEMO_LABEL        } from "../utils/demoStyles";
import      { DEMO_PANEL, demoButton                        } from "../utils/demoStyles";
import type { PlanExample                                   } from "../utils/planExamples";
import      { DEMO_LIGHT_EXAMPLES                           } from "../utils/planExamples";
import        ChoiceButtons                                   from "./ChoiceButtons";
import        ExampleButtons                                  from "./ExampleButtons";

// What each zone's button says
const DEMO_ZONE_LABELS: Record<LightZone, string> = {antennas: "Antennas", face: "Face", glow: "Screen glow"};

// One choice of a time (null leaves it to the avatar, or holds the color)
type TimeOption = {label: string; ms: number | null};

// The choices: how strongly the color shows, how long it holds, and how long it takes to fade in and back
const DEMO_LIGHT_STRENGTHS: [number, string][] = [[0.25, "25%"], [0.5, "50%"], [0.75, "75%"], [1, "100%"]];
const DEMO_LIGHT_HOLDS: TimeOption[] = [{label: "Hold", ms: null}, {label: "1 s",     ms: 1_000}, {label: "3 s",  ms: 3_000}];
const DEMO_LIGHT_FADES: TimeOption[] = [{label: "Quick", ms: 100}, {label: "Its own", ms: null }, {label: "Slow", ms: 1_500}];

// The color the custom picker starts on
const DEMO_LIGHT_CUSTOM_HEX = "#33ddaa";

// Everything a `light` carries besides its color
type LightSettings = {
    zones    : LightZone[];     // Zones that take the color
    strength : number;          // How far from the avatar's own color, 0 to 1
    holdMs   : number | null;   // How long it holds once shown (null: until replaced or rested)
    fadeMs   : number | null;   // Time to fade in, and to fade back (null: the avatar's own times)
};

// The settings the group opens with: every zone, at full strength, held, at the avatar's own fades
const DEMO_LIGHT_SETTINGS: LightSettings = {zones: [...LIGHT_ZONES], strength: 1, holdMs: null, fadeMs: null};

// Back to the avatar's own color
const DEMO_LIGHT_REST: PlanExample = {name: "Light: back to its own color", blurb: "", reply: null, frames: [{atMs: 0, type: "avatar_plan", data: {id: "light-rest", feedback: "end", steps: [{light: "rest"}]}}]};


// A one-step plan that shows a color with the chosen settings (a color name, or "#rrggbb")
function lightExample(color: string, {zones, strength, holdMs, fadeMs}: LightSettings): PlanExample {
    const fades = (fadeMs === null) ? {} : {in_ms: fadeMs, out_ms: fadeMs};
    const where = (zones.length === LIGHT_ZONES.length) ? "every light" : zones.map((zone: LightZone) => DEMO_ZONE_LABELS[zone].toLowerCase()).join(" and ");
    return {
        name   : `Light: ${color} on ${where}`,
        blurb  : "",
        reply  : null,
        frames : [{atMs: 0, type: "avatar_plan", data: {id: "light", feedback: "end", steps: [{light: {color, zones, strength, hold_ms: holdMs, ...fades}}]}}],
    };
}


// ================================================================================
// Lights Group
// ================================================================================
// Color buttons, the settings each color is sent with, and the example plans that use lights
export default function LightsGroup({onRun}: {
    onRun : (example: PlanExample) => void;   // Run one example (each color is a one-step one)
}): ReactElement {
    // The settings a color is sent with, the custom color, and the color sent last (null before any, and after "rest")
    const [settings, setSettings] = useState<LightSettings>(DEMO_LIGHT_SETTINGS);
    const [custom,   setCustom  ] = useState<string>(DEMO_LIGHT_CUSTOM_HEX);
    const [shown,    setShown   ] = useState<string | null>(null);

    // Show a color with the current settings
    const show = (color: string): void => {
        setShown(color);
        onRun(lightExample(color, settings));
    };

    // Change the settings, showing the last color again with them
    const change = (next: LightSettings): void => {
        setSettings(next);
        if (shown !== null) onRun(lightExample(shown, next));
    };

    // Back to the avatar's own color
    const rest = (): void => {
        setShown(null);
        onRun(DEMO_LIGHT_REST);
    };

    // Turn one zone on or off, keeping the zones in their usual order
    const toggleZone = (zone: LightZone): void => {
        const on = settings.zones.includes(zone);
        change({...settings, zones: LIGHT_ZONES.filter((each: LightZone) => (each === zone) ? !on : settings.zones.includes(each))});
    };

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    return (
        <div className={DEMO_PANEL}>
            <div className="grid grid-cols-1 gap-x-[24px] gap-y-[14px] md:grid-cols-2">
                {/* -------------------------------------------------------------------------------- */}
                {/* Colors */}
                {/* -------------------------------------------------------------------------------- */}
                <div className="flex flex-col gap-[8px]">
                    <div className="flex flex-col gap-1">
                        <span className={DEMO_LABEL}>Color (each sends a light)</span>
                        <div className="grid grid-cols-3 gap-1">
                            {LIGHT_COLORS.map((color: string) => (
                                <button key={color} className={demoButton((color === shown) ? "on" : "plain", true)} aria-pressed={color === shown} onClick={() => show(color)}>
                                    <span className="mr-[6px] inline-block h-3 w-3 rounded-full border border-black/30 align-middle" style={{backgroundColor: color}} />
                                    {color}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* A color of the page's own choosing, and back to the avatar's own */}
                    <div className="flex items-center gap-[6px]">
                        <input type="color" className="h-8 w-10 shrink-0 cursor-pointer" aria-label="Custom light color" value={custom} onChange={(event: ChangeEvent<HTMLInputElement>) => setCustom(event.target.value)} />
                        <button className={demoButton((custom === shown) ? "on" : "plain", true)} aria-pressed={custom === shown} onClick={() => show(custom)}>Show {custom}</button>
                        <button className={demoButton("plain", true)} onClick={rest}>Its own color</button>
                    </div>
                </div>

                {/* -------------------------------------------------------------------------------- */}
                {/* Settings */}
                {/* -------------------------------------------------------------------------------- */}
                <div className="flex flex-col gap-[8px]">
                    {/* Zones that take the color (at least one) */}
                    <div className="flex flex-col gap-1">
                        <span className={DEMO_LABEL}>Zones</span>
                        <div className="flex flex-wrap gap-1">
                            {LIGHT_ZONES.map((zone: LightZone) => {
                                const on   = settings.zones.includes(zone);
                                const last = on && (settings.zones.length === 1);
                                return <button key={zone} className={demoButton(on ? "on" : "plain", true)} aria-pressed={on} disabled={last} onClick={() => toggleZone(zone)}>{DEMO_ZONE_LABELS[zone]}</button>;
                            })}
                        </div>
                    </div>

                    {/* How far from the avatar's own color */}
                    <ChoiceButtons label="Strength" value={settings.strength} options={DEMO_LIGHT_STRENGTHS} onChange={(strength: number) => change({...settings, strength})} />

                    {/* How long it holds, and how fast it fades in and back */}
                    <div className="flex flex-wrap gap-x-[18px] gap-y-[8px]">
                        <div className="flex flex-col gap-1">
                            <span className={DEMO_LABEL}>Hold</span>
                            <div className="flex flex-wrap gap-1">
                                {DEMO_LIGHT_HOLDS.map((option: TimeOption) => (
                                    <button key={option.label} className={demoButton((option.ms === settings.holdMs) ? "on" : "plain", true)} aria-pressed={option.ms === settings.holdMs} onClick={() => change({...settings, holdMs: option.ms})}>{option.label}</button>
                                ))}
                            </div>
                        </div>
                        <div className="flex flex-col gap-1">
                            <span className={DEMO_LABEL}>Fade</span>
                            <div className="flex flex-wrap gap-1">
                                {DEMO_LIGHT_FADES.map((option: TimeOption) => (
                                    <button key={option.label} className={demoButton((option.ms === settings.fadeMs) ? "on" : "plain", true)} aria-pressed={option.ms === settings.fadeMs} onClick={() => change({...settings, fadeMs: option.ms})}>{option.label}</button>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div className={DEMO_DIVIDER} />

            {/* -------------------------------------------------------------------------------- */}
            {/* Examples */}
            {/* -------------------------------------------------------------------------------- */}
            <div className={DEMO_HEADING}>Example plans</div>
            <ExampleButtons examples={DEMO_LIGHT_EXAMPLES} onRun={onRun} />
        </div>
    );
}
