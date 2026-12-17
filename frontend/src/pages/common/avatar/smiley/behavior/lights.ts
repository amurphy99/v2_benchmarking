/* The avatar's lights: each state's light, and a plan's color over it.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/smiley/behavior/lights`

Avatars drawn with lights (the Robot) have three zones of them: the antenna
tips, the face on the screen, and the glow that face throws on the glass. Two
layers decide what each zone shows, over the color underneath them:

  0) the color underneath: the avatar's own, or the color a chat's setup puts
     in its place (`lights.own`, `HARNESS_PROTOCOL.md` §2). It fades when a new
     setup changes it, so a setup without one fades back to the avatar's own
  1) the state's light: the setup also gives each conversation state a light.
     When the shown state changes, the light that was showing fades out, and
     the new state's comes in over it from nothing, at its own pace: a light
     with a long fade in rises slowly whatever showed before it. A state with
     none shows the color underneath, and so does a sleeping avatar
  2) a plan's light over it: a `light` action (§3.3) puts a color on some of
     the zones for a hold, then fades back to whatever the state shows. Each
     `light` replaces the one before it whole

A setup's own color covers the avatar's own completely, so an emotion's tint on
the lights (`robotColors.ts`) shows only while the setup has none.

Every change is a timed fade from whatever a zone shows now, so a new color
partway through a fade never jumps. Either layer's light can pulse: a smooth
dim and swell on top of its fade. The face controller steps this every frame
and writes the result into the face (`lights`), so the renderer stays a pure
function of the face it is given.

An avatar's lights can also swell a little with each breath (the Robot's halos
and the glow on its glass). While a pulsing light shows, they follow its pulse
instead: `swell` says where that pulse is, which conversation state it pulses
in, and how much of it stands in for the breath, easing in and out so nothing
jumps (`pulseSwell` in the face). How big and how bright each end of the pulse
is belongs to the avatar's renderer.

A color name means the shade in the avatar's own palette, which it hands in. An
avatar with no lights hands in none: it shows nothing, and a `light` still takes
its time, so a plan runs on it at the same pace.

*/
import type { LightAction, LightColor, LightLook, LightZone, PlanRgb, StateLights } from "@/hooks/live-chat/avatarPlanFrames";
import type { ConversationState                                                   } from "../../avatarRegistry";
import      { clampRange, smoothstep                                              } from "../actions/faceMotions";
import type { FaceLights, PulseSwell, RGB, ZoneLight                              } from "../state/faceState";
import      { SMILEY_NO_PULSE_SWELL, SMILEY_OWN_LIGHTS                            } from "../state/faceState";

// How long a color takes to show and to fade back when a frame leaves the times out
const SMILEY_LIGHT_IN_MS  = 300;
const SMILEY_LIGHT_OUT_MS = 600;

// How quickly a pulsing light's pulse takes over the lights' swell from the breath, and hands it back
// (ms to cover most of the way)
const SMILEY_PULSE_SWELL_EASE_MS = 250;


// --------------------------------------------------------------------------------
// Light Types
// --------------------------------------------------------------------------------
// An avatar's shade of each color name
export type LightPalette = Record<LightColor, RGB>;

// One zone's fade: from the light showing when it started to its target, over a set time
type ZoneFade = {from: ZoneLight; to: ZoneLight; startMs: number; lengthMs: number};

// A pulse as a layer runs it: one swell's length, the share of the light it takes away at its
// dimmest, and how many swells (null keeps going)
type LayerPulse = {ms: number; depth: number; count: number | null};

// One layer: each zone's fade, and the pulse on top of them (null for a steady light) with when it began
type LightLayer = {fades: Record<LightZone, ZoneFade>; pulse: LayerPulse | null; pulseAtMs: number};

// What the face controller drives
export type Lights = {
    setStateLights : (lights: StateLights) => void;                                             // The light each conversation state shows (a setup's)
    command        : (action: LightAction, nowMs: number) => number;                            // A plan's color over the state's, or back to it (returns how long that takes, ms)
    rest           : (nowMs: number) => void;                                                   // A plan's color fades back to the state's light
    step           : (nowMs: number, state: ConversationState, awake: boolean) => FaceLights;   // This frame's lights
    swell          : (nowMs: number) => PulseSwell;                                             // Where a pulsing light's pulse is this frame (after `step`)
};


// ================================================================================
// Lights
// ================================================================================
// Start with every zone showing the avatar's own color (`palette` is null for an avatar with no lights)
export function createLights(palette: LightPalette | null): Lights {
    // The color under both layers, and the setup's color it shows (null for the avatar's own)
    let baseLayer : LightLayer                 = ownLayer();
    let baseColor : LightColor | PlanRgb | null = null;

    // The shown state's light coming in, and the light it took over from going out underneath it
    let stateLayer   : LightLayer = ownLayer();
    let leavingLayer : LightLayer = ownLayer();

    // The plan's layer, and when (and how quickly) a plan's light with a hold fades back
    let planLayer : LightLayer    = ownLayer();
    let releaseAt : number | null = null;
    let releaseMs : number        = SMILEY_LIGHT_OUT_MS;

    // The setup's light for each state, and the one the state's layer shows now (null for the avatar's own color)
    let stateLights : StateLights      = {};
    let showing     : LightLook | null = null;

    // The state the avatar shows, where a pulsing light's pulse is, when that was last worked out (null before the
    // first frame), and when the pulse it follows began (null while none runs)
    let shownState   : ConversationState = "idle";
    let pulseSwell   : PulseSwell        = SMILEY_NO_PULSE_SWELL;
    let pulseSwellAt : number | null     = null;
    let pulseBeganAt : number | null     = null;

    // A plan's color fades back to the state's light
    const rest = (nowMs: number, outMs: number = SMILEY_LIGHT_OUT_MS): void => {
        releaseAt = null;
        planLayer = fadeFrom(layerAt(planLayer, nowMs), ownZone, outMs, null, nowMs);
    };

    // What the state's two layers show together now
    const stateAt = (nowMs: number): FaceLights => overEach(layerAt(leavingLayer, nowMs), layerAt(stateLayer, nowMs));

    return {
        rest           : (nowMs: number): void => rest(nowMs),
        setStateLights : (lights: StateLights): void => { stateLights = lights; },

        // The color on the zones it names and nothing on the rest, held for its time once fully shown
        command: (action: LightAction, nowMs: number): number => {
            if (action === "rest") {
                rest(nowMs);
                return 0;
            }
            const inMs = action.in_ms ?? SMILEY_LIGHT_IN_MS;
            if (palette === null) return inMs + (action.hold_ms ?? 0);

            planLayer = fadeFrom(layerAt(planLayer, nowMs), lookZones(action, palette), inMs, layerPulse(action), nowMs);
            releaseAt = (action.hold_ms === null) ? null : (nowMs + inMs + action.hold_ms);
            releaseMs = action.out_ms ?? SMILEY_LIGHT_OUT_MS;
            return inMs + (action.hold_ms ?? 0);
        },

        // Move to the shown state's light when it changes, fade a plan's color back once its hold is up, then read each zone
        step: (nowMs: number, state: ConversationState, awake: boolean): FaceLights => {
            if (palette === null) return SMILEY_OWN_LIGHTS;
            shownState = state;

            // 0) The color underneath, when a setup changes it (`own` is optional on the wire)
            const own = stateLights.own ?? null;
            if (own !== baseColor) {
                baseLayer = fadeFrom(layerAt(baseLayer, nowMs), baseZones(own, palette), SMILEY_LIGHT_OUT_MS, null, nowMs);
                baseColor = own;
            }

            // 1) The state's light (a state with none, and a sleeping avatar, show the color underneath): what shows
            //    now goes out, no slower than the new light comes in, and the new one comes in over it from nothing
            const wanted = awake ? (stateLights[state] ?? null) : null;
            if (wanted !== showing) {
                const inMs   = (wanted === null) ? SMILEY_LIGHT_OUT_MS : (wanted.in_ms ?? SMILEY_LIGHT_IN_MS);
                leavingLayer = fadeFrom(stateAt(nowMs), ownZone, Math.min(SMILEY_LIGHT_OUT_MS, inMs), null, nowMs);
                stateLayer   = (wanted === null) ? ownLayer() : fadeFrom(SMILEY_OWN_LIGHTS, lookZones(wanted, palette), inMs, layerPulse(wanted), nowMs);
                showing      = wanted;
            }

            // 2) A plan's color whose hold is up
            if ((releaseAt !== null) && (nowMs >= releaseAt)) rest(nowMs, releaseMs);

            // 3) The plan's color over the state's light, both over the color underneath, zone by zone
            return overEach(layerAt(baseLayer, nowMs), overEach(stateAt(nowMs), layerAt(planLayer, nowMs)));
        },

        // Follow the pulse of the plan's light, or else the state's, taking over from the breath's swell while one
        // pulses and handing back once none does (the pulse holds where it was, in its own state, as it hands back)
        swell: (nowMs: number): PulseSwell => {
            if (palette === null) return SMILEY_NO_PULSE_SWELL;

            // 1) The pulse to follow, and how far this frame eases toward it
            const planWave = pulseWave(planLayer, nowMs);
            const wave     = planWave ?? pulseWave(stateLayer, nowMs);
            const beganAt  = (wave === null) ? null : ((planWave === null) ? stateLayer : planLayer).pulseAtMs;
            const ease     = (pulseSwellAt === null) ? 0 : (1 - Math.exp(-(nowMs - pulseSwellAt) / SMILEY_PULSE_SWELL_EASE_MS));
            const share    = pulseSwell.share + ((((wave === null) ? 0 : 1) - pulseSwell.share) * ease);

            // 2) One pulse taking over from another (a new state's, or a plan's) starts a move from where that one was
            const tookOver = (beganAt !== null) && (pulseBeganAt !== null) && (beganAt !== pulseBeganAt);
            const from     = tookOver ? {level: pulseSwell.level, state: pulseSwell.state} : pulseSwell.from;
            const mix      = tookOver ? 0 : (pulseSwell.mix + ((1 - pulseSwell.mix) * ease));

            pulseSwell   = (wave === null) ? {...pulseSwell, share} : {level: 1 - wave, state: shownState, share, from, mix};
            pulseSwellAt = nowMs;
            pulseBeganAt = beganAt;
            return pulseSwell;
        },
    };
}


// --------------------------------------------------------------------------------
// Looks and Layers
// --------------------------------------------------------------------------------
// A zone showing the avatar's own color
function ownZone(zone: LightZone): ZoneLight {
    return SMILEY_OWN_LIGHTS[zone];
}

// A layer resting on the avatar's own color, with no pulse
function ownLayer(): LightLayer {
    const resting = (zone: LightZone): ZoneFade => ({from: ownZone(zone), to: ownZone(zone), startMs: 0, lengthMs: 0});
    return {fades: {antennas: resting("antennas"), face: resting("face"), glow: resting("glow")}, pulse: null, pulseAtMs: 0};
}

// A color as the avatar shows it (a name is the avatar's shade of it)
function paletteRgb(color: LightColor | PlanRgb, palette: LightPalette): RGB {
    return (typeof color === "string") ? palette[color] : color;
}

// Each zone's target for a look: its color at its strength on the zones it names, the avatar's own on the rest
function lookZones(look: LightLook, palette: LightPalette): (zone: LightZone) => ZoneLight {
    const [r, g, b] = paletteRgb(look.color, palette);
    const shown: ZoneLight = {rgb: [r * look.strength, g * look.strength, b * look.strength], amount: look.strength};
    return (zone: LightZone): ZoneLight => look.zones.includes(zone) ? shown : ownZone(zone);
}

// A look's pulse as its layer runs it: dimming to `low` takes away 1 - low / strength of the light
// (a light at no strength has nothing to take away)
function layerPulse(look: LightLook): LayerPulse | null {
    if (look.pulse === null) return null;
    const depth = (look.strength === 0) ? 0 : (1 - (look.pulse.low / look.strength));
    return {ms: look.pulse.ms, depth, count: look.pulse.count};
}

// Every zone fully in a setup's own color, or the avatar's own color for null
function baseZones(color: LightColor | PlanRgb | null, palette: LightPalette): (zone: LightZone) => ZoneLight {
    if (color === null) return ownZone;
    const shown: ZoneLight = {rgb: paletteRgb(color, palette), amount: 1};
    return (): ZoneLight => shown;
}

// A layer moving from the lights given to a new target for each zone, with the target's pulse starting over
function fadeFrom(
    from     : FaceLights,                        // What each zone shows as the move starts
    target   : (zone: LightZone) => ZoneLight,    // Where each zone is headed
    lengthMs : number,                            // How long getting there takes
    pulse    : LayerPulse | null,                 // The pulse on top once it starts (null for a steady light)
    nowMs    : number,                            // When the move starts
): LightLayer {
    const fade = (zone: LightZone): ZoneFade => ({from: from[zone], to: target(zone), startMs: nowMs, lengthMs});
    return {fades: {antennas: fade("antennas"), face: fade("face"), glow: fade("glow")}, pulse, pulseAtMs: nowMs};
}

// What a layer shows now: each zone along its fade, dimmed by the layer's pulse
function layerAt(layer: LightLayer, nowMs: number): FaceLights {
    const swell = pulseAt(layer, nowMs);
    const zone  = (fade: ZoneFade): ZoneLight => {
        const {rgb, amount} = zoneAt(fade, nowMs);
        return {rgb: [rgb[0] * swell, rgb[1] * swell, rgb[2] * swell], amount: amount * swell};
    };
    return {antennas: zone(layer.fades.antennas), face: zone(layer.fades.face), glow: zone(layer.fades.glow)};
}

// Where a layer's pulse is in its swell now, from 0 at its fullest to 1 at its dimmest (null with no pulse, and
// once its swells are done)
function pulseWave(layer: LightLayer, nowMs: number): number | null {
    const pulse = layer.pulse;
    if (pulse === null) return null;

    const swells = (nowMs - layer.pulseAtMs) / pulse.ms;
    if ((pulse.count !== null) && (swells >= pulse.count)) return null;
    return 0.5 - (0.5 * Math.cos(2 * Math.PI * swells));
}

// How much of a layer's light its pulse leaves now: all of it at the top of each swell, and with no pulse running
function pulseAt(layer: LightLayer, nowMs: number): number {
    const wave = pulseWave(layer, nowMs);
    return ((wave === null) || (layer.pulse === null)) ? 1 : (1 - (layer.pulse.depth * wave));
}

// Where a zone's fade is now (one with no length is already there)
function zoneAt(fade: ZoneFade, nowMs: number): ZoneLight {
    if (fade.lengthMs <= 0) return fade.to;
    const t   = smoothstep(clampRange((nowMs - fade.startMs) / fade.lengthMs, 0, 1));
    const mix = (from: number, to: number): number => from + ((to - from) * t);
    return {rgb: [mix(fade.from.rgb[0], fade.to.rgb[0]), mix(fade.from.rgb[1], fade.to.rgb[1]), mix(fade.from.rgb[2], fade.to.rgb[2])], amount: mix(fade.from.amount, fade.to.amount)};
}

// One zone with one light over another (each is its color by its amount, so the two add up)
function over(under: ZoneLight, top: ZoneLight): ZoneLight {
    const left = 1 - top.amount;
    return {rgb: [(under.rgb[0] * left) + top.rgb[0], (under.rgb[1] * left) + top.rgb[1], (under.rgb[2] * left) + top.rgb[2]], amount: (under.amount * left) + top.amount};
}

// Every zone of one set of lights over another
function overEach(under: FaceLights, top: FaceLights): FaceLights {
    return {antennas: over(under.antennas, top.antennas), face: over(under.face, top.face), glow: over(under.glow, top.glow)};
}
