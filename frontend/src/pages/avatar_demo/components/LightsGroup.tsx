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
import      { btnClass, buttonSectionHeader, groupDivStyle } from "@/hooks/chat-listener/chat-controls/styles";
import type { LightZone                                    } from "@/hooks/live-chat/avatarPlanFrames";
import      { LIGHT_COLORS, LIGHT_ZONES                    } from "@/hooks/live-chat/avatarPlanFrames";
import type { PlanExample                                  } from "../utils/planExamples";
import      { DEMO_LIGHT_EXAMPLES                          } from "../utils/planExamples";
import        ExampleButtons                                 from "./ExampleButtons";

// Each section's small label
const DEMO_SECTION_LABEL = "text-xs opacity-60";

// What each zone's button says
const DEMO_ZONE_LABELS: Record<LightZone, string> = {antennas: "Antennas", face: "Face", glow: "Screen glow"};

// One choice of a time (null leaves it to the avatar, or holds the color)
type TimeOption = {label: string; ms: number | null};

// The choices: how strongly the color shows, how long it holds, and how long it takes to fade in and back
const DEMO_LIGHT_STRENGTHS = [0.25, 0.5, 0.75, 1];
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
        <div className={groupDivStyle}>
            <div className={buttonSectionHeader}>Lights</div>

            <div className="mt-2 grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
                {/* -------------------------------------------------------------------------------- */}
                {/* Colors */}
                {/* -------------------------------------------------------------------------------- */}
                <div>
                    <div className={DEMO_SECTION_LABEL}>Color (each sends a light)</div>
                    <div className="mt-1 grid grid-cols-3 gap-2">
                        {LIGHT_COLORS.map((color: string) => (
                            <button key={color} className={btnClass(false, (color === shown) ? "primary" : "secondary")} onClick={() => show(color)}>
                                <span className="mr-1.5 inline-block h-3 w-3 rounded-full border border-black/30 align-middle" style={{backgroundColor: color}} />
                                {color}
                            </button>
                        ))}
                    </div>

                    {/* A color of the page's own choosing, and back to the avatar's own */}
                    <div className="mt-2 flex items-center gap-2">
                        <input type="color" className="h-8 w-10 shrink-0 cursor-pointer" aria-label="Custom light color" value={custom} onChange={(event: ChangeEvent<HTMLInputElement>) => setCustom(event.target.value)} />
                        <button className={btnClass(false, (custom === shown) ? "primary" : "secondary")} onClick={() => show(custom)}>Show {custom}</button>
                        <button className={btnClass(false, "secondary")} onClick={rest}>Its own color</button>
                    </div>
                </div>

                {/* -------------------------------------------------------------------------------- */}
                {/* Settings */}
                {/* -------------------------------------------------------------------------------- */}
                <div className="flex flex-col gap-3">
                    {/* Zones that take the color (at least one) */}
                    <div>
                        <div className={DEMO_SECTION_LABEL}>Zones</div>
                        <div className="mt-1 grid grid-cols-3 gap-2">
                            {LIGHT_ZONES.map((zone: LightZone) => {
                                const on   = settings.zones.includes(zone);
                                const last = on && (settings.zones.length === 1);
                                return <button key={zone} className={btnClass(last, on ? "primary" : "secondary")} disabled={last} onClick={() => toggleZone(zone)}>{DEMO_ZONE_LABELS[zone]}</button>;
                            })}
                        </div>
                    </div>

                    {/* How far from the avatar's own color */}
                    <div>
                        <div className={DEMO_SECTION_LABEL}>Strength</div>
                        <div className="mt-1 grid grid-cols-4 gap-2">
                            {DEMO_LIGHT_STRENGTHS.map((strength: number) => (
                                <button key={strength} className={btnClass(false, (strength === settings.strength) ? "primary" : "secondary")} onClick={() => change({...settings, strength})}>
                                    {Math.round(strength * 100)}%
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* How long it holds, and how fast it fades in and back */}
                    <div className="grid grid-cols-2 gap-x-4">
                        <div>
                            <div className={DEMO_SECTION_LABEL}>Hold</div>
                            <div className="mt-1 grid grid-cols-3 gap-2 whitespace-nowrap">
                                {DEMO_LIGHT_HOLDS.map((option: TimeOption) => (
                                    <button key={option.label} className={btnClass(false, (option.ms === settings.holdMs) ? "primary" : "secondary")} onClick={() => change({...settings, holdMs: option.ms})}>{option.label}</button>
                                ))}
                            </div>
                        </div>
                        <div>
                            <div className={DEMO_SECTION_LABEL}>Fade</div>
                            <div className="mt-1 grid grid-cols-3 gap-2 whitespace-nowrap">
                                {DEMO_LIGHT_FADES.map((option: TimeOption) => (
                                    <button key={option.label} className={btnClass(false, (option.ms === settings.fadeMs) ? "primary" : "secondary")} onClick={() => change({...settings, fadeMs: option.ms})}>{option.label}</button>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* -------------------------------------------------------------------------------- */}
            {/* Examples */}
            {/* -------------------------------------------------------------------------------- */}
            <div className="mt-4">
                <div className={DEMO_SECTION_LABEL}>Example plans</div>
                <ExampleButtons examples={DEMO_LIGHT_EXAMPLES} onRun={onRun} />
            </div>
        </div>
    );
}
