/* The avatar's lights: a plan's color on some of them, fading in and back out.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/smiley/behavior/lights`

Avatars drawn with lights (the Robot) have three zones of them: the antenna
tips, the face on the screen, and the glow that face throws on the glass. A
plan's `light` action (`HARNESS_PROTOCOL.md` §3.3) puts a color on some of the
zones for a hold, and the rest go back to the avatar's own color. Each `light`
replaces the one before it whole.

Every change is a timed fade from whatever each zone shows now, so a new color
partway through a fade never jumps. A light with a hold fades back on its own;
one without stays until it is replaced, rested, or reset. The face controller
steps this every frame and writes the result into the face (`lights`), so the
renderer stays a pure function of the face it is given.

A color name means the shade in the avatar's own palette, which it hands in. An
avatar with no lights hands in none: it shows nothing, and a `light` still takes
its time, so a plan runs on it at the same pace.

*/
import type { LightAction, LightColor, LightZone } from "@/hooks/live-chat/avatarPlanFrames";
import      { LIGHT_ZONES                        } from "@/hooks/live-chat/avatarPlanFrames";
import      { clampRange, smoothstep             } from "../actions/faceMotions";
import type { FaceLights, RGB, ZoneLight         } from "../state/faceState";
import      { SMILEY_OWN_LIGHTS                  } from "../state/faceState";

// How long a color takes to show and to fade back when a plan leaves the times out
const SMILEY_LIGHT_IN_MS  = 300;
const SMILEY_LIGHT_OUT_MS = 600;


// --------------------------------------------------------------------------------
// Light Types
// --------------------------------------------------------------------------------
// An avatar's shade of each color name
export type LightPalette = Record<LightColor, RGB>;

// One zone's fade: from the light showing when it started to its target, over a set time
type ZoneFade = {from: ZoneLight; to: ZoneLight; startMs: number; lengthMs: number};

// What the face controller drives
export type Lights = {
    command : (action: LightAction, nowMs: number) => number;   // Show a color on its zones, or go back to the avatar's own (returns how long that takes, ms)
    rest    : (nowMs: number) => void;                          // Fade every zone back to the avatar's own color
    step    : (nowMs: number) => FaceLights;                    // This frame's lights
};


// ================================================================================
// Lights
// ================================================================================
// Start with every zone showing the avatar's own color (`palette` is null for an avatar with no lights)
export function createLights(palette: LightPalette | null): Lights {
    // Each zone's fade, and when (and how quickly) a light with a hold fades back
    const fades: Record<LightZone, ZoneFade> = {antennas: ownFade("antennas"), face: ownFade("face"), glow: ownFade("glow")};
    let releaseAt : number | null = null;
    let releaseMs : number        = SMILEY_LIGHT_OUT_MS;

    // Start every zone fading from what it shows now to its target
    const fadeTo = (target: (zone: LightZone) => ZoneLight, lengthMs: number, nowMs: number): void => {
        for (const zone of LIGHT_ZONES) fades[zone] = {from: zoneAt(fades[zone], nowMs), to: target(zone), startMs: nowMs, lengthMs};
    };

    // Fade every zone back to the avatar's own color
    const rest = (nowMs: number, outMs: number = SMILEY_LIGHT_OUT_MS): void => {
        releaseAt = null;
        fadeTo((zone: LightZone): ZoneLight => SMILEY_OWN_LIGHTS[zone], outMs, nowMs);
    };

    return {
        rest: (nowMs: number): void => rest(nowMs),

        // The color on the zones it names and the avatar's own on the rest, held for its time once fully shown
        command: (action: LightAction, nowMs: number): number => {
            if (action === "rest") {
                rest(nowMs);
                return 0;
            }
            const inMs = action.in_ms ?? SMILEY_LIGHT_IN_MS;
            if (palette === null) return inMs + (action.hold_ms ?? 0);

            // The color at its strength (a name is the avatar's shade of it)
            const [r, g, b] = (typeof action.color === "string") ? palette[action.color] : action.color;
            const shown: ZoneLight = {rgb: [r * action.strength, g * action.strength, b * action.strength], amount: action.strength};
            fadeTo((zone: LightZone): ZoneLight => action.zones.includes(zone) ? shown : SMILEY_OWN_LIGHTS[zone], inMs, nowMs);

            releaseAt = (action.hold_ms === null) ? null : (nowMs + inMs + action.hold_ms);
            releaseMs = action.out_ms ?? SMILEY_LIGHT_OUT_MS;
            return inMs + (action.hold_ms ?? 0);
        },

        // Fade back once a hold is up, then read each zone
        step: (nowMs: number): FaceLights => {
            if (palette === null) return SMILEY_OWN_LIGHTS;
            if ((releaseAt !== null) && (nowMs >= releaseAt)) rest(nowMs, releaseMs);
            return {antennas: zoneAt(fades.antennas, nowMs), face: zoneAt(fades.face, nowMs), glow: zoneAt(fades.glow, nowMs)};
        },
    };
}


// --------------------------------------------------------------------------------
// Zone Fades
// --------------------------------------------------------------------------------
// A zone resting on the avatar's own color
function ownFade(zone: LightZone): ZoneFade {
    return {from: SMILEY_OWN_LIGHTS[zone], to: SMILEY_OWN_LIGHTS[zone], startMs: 0, lengthMs: 0};
}

// Where a zone's fade is now (one with no length is already there)
function zoneAt(fade: ZoneFade, nowMs: number): ZoneLight {
    if (fade.lengthMs <= 0) return fade.to;
    const t   = smoothstep(clampRange((nowMs - fade.startMs) / fade.lengthMs, 0, 1));
    const mix = (from: number, to: number): number => from + ((to - from) * t);
    return {rgb: [mix(fade.from.rgb[0], fade.to.rgb[0]), mix(fade.from.rgb[1], fade.to.rgb[1]), mix(fade.from.rgb[2], fade.to.rgb[2])], amount: mix(fade.from.amount, fade.to.amount)};
}
