/* Hide a chat's cues on the avatar in this browser, and bring them back as they were.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/plans/useCueHiding`

Debug mode's cues switch acts in the browser only: the backend keeps running the
`cues` condition, and the page stops showing it. The backend's setups and plans
pass through here on their way to the plan runner (`useAvatarPlans`). While the
cues are hidden, the avatar looks as it does in the `no_cues` condition: the
setup's automatic motions are off, the plan running is dropped, the held map or
card is put away, and each of the backend's plans (its signs of listening among
them) is cut down to the conversation state it sets. That is what a chat without
cues is sent, so an avatar's state lights keep following the chat. Shown again,
the latest setup applies as sent, and the session's first plan runs again, which
picks the map or card back up.

NOTE: Cue-driven speech still plays. A reply the backend starts because of a cue
      (the planning chat's nudge after a long silence) is a reply, not a plan.

*/
import { useCallback, useEffect, useRef } from "react";

// From this project
import      { PLAN_DEFAULT_EXPIRE_MS                         } from "@/hooks/live-chat/avatarPlanChecks";
import type { AvatarPlan, AvatarSetup, PlanStep, StepActions } from "@/hooks/live-chat/avatarPlanFrames";
import type { AvatarPlans                                    } from "./useAvatarPlans";

// The setup's automatic motions with the cues hidden: all off, as the `no_cues` setups have them
const CUES_HIDDEN_AUTO: AvatarSetup["auto"] = {idle_glances: false, thinking_look: false, speech_gaze: false, listening_motions: false, state_eyes: false};

// Hiding the cues mid-chat: back to rest and the map or card put away (the defaults a plan frame leaves out;
// the conversation state stays as the chat has it)
const CUES_HIDDEN_PLAN: AvatarPlan = {
    id        : "cues-hidden",
    turn      : null,
    feedback  : "none",
    expire_ms : PLAN_DEFAULT_EXPIRE_MS,
    steps     : [{start_on: "previous", wait_ms: 0, hold_audio_ms: 0, response_id: null, ms: null, actions: {reset: true, prop: {hold: null, raise: null, move_ms: null, screens: null}}}],
};

// What takes the backend's setups and plans in the plan runner's place
export type CueGate = {
    applySetup : (setup: AvatarSetup) => void;  // A setup arrived (applied without its motions while the cues are hidden)
    runPlan    : (plan: AvatarPlan) => void;    // A plan arrived (cut down to the state it sets while the cues are hidden)
    clearSetup : () => void;                    // The session ended (its setup and first plan no longer apply)
};


// --------------------------------------------------------------------------------
// Plans and the Conversation State
// --------------------------------------------------------------------------------
// A plan cut down to the steps that set the conversation state, with nothing else in them (null when none does)
function stateOnly(plan: AvatarPlan): AvatarPlan | null {
    const steps = plan.steps.flatMap((step: PlanStep): PlanStep[] => {
        const state = step.actions.state;
        return (state === undefined) ? [] : [{start_on: step.start_on, wait_ms: step.wait_ms, hold_audio_ms: 0, response_id: step.response_id, ms: null, actions: {state}}];
    });
    return (steps.length === 0) ? null : {...plan, steps};
}

// A plan with no step setting the conversation state (the state the chat is in now stays)
function withoutState(plan: AvatarPlan): AvatarPlan {
    const steps = plan.steps.map((step: PlanStep): PlanStep => {
        const actions: StepActions = {...step.actions};
        delete actions.state;
        return {...step, actions};
    });
    return {...plan, steps};
}


// ================================================================================
// Cue Hiding
// ================================================================================
// Pass the backend's setups and plans on to the avatar while the cues show, and hold them back while they are hidden
export function useCueHiding(plans: AvatarPlans, hidden: boolean): CueGate {
    const hiddenRef  = useRef(hidden);
    const setupRef   = useRef<AvatarSetup | null>(null);   // The session's latest setup, as the backend sent it
    const openingRef = useRef<AvatarPlan  | null>(null);   // The session's first plan (it picks up the map or card)

    // The latest plan runner (its functions change along with the avatar)
    const plansRef = useRef(plans);
    useEffect(() => { plansRef.current = plans; }, [plans]);

    // A setup is kept as sent, and applied without its motions while the cues are hidden
    const applySetup = useCallback((setup: AvatarSetup): void => {
        setupRef.current = setup;
        plansRef.current.applySetup(hiddenRef.current ? {...setup, auto: CUES_HIDDEN_AUTO} : setup);
    }, []);

    // A plan runs whole only while the cues show, and otherwise just sets the state it would have
    // (the session's first one is kept, to run again when they come back)
    const runPlan = useCallback((plan: AvatarPlan): void => {
        if (openingRef.current === null) openingRef.current = plan;
        const shown = hiddenRef.current ? stateOnly(plan) : plan;
        if (shown !== null) plansRef.current.runPlan(shown);
    }, []);

    // The session ended: forget its setup and first plan along with the plan runner
    const clearSetup = useCallback((): void => {
        setupRef.current   = null;
        openingRef.current = null;
        plansRef.current.clearSetup();
    }, []);

    // The switch flipped: hide what shows now, or bring back the setup and the first plan (leaving the state where the chat has it)
    useEffect(() => {
        if (hiddenRef.current === hidden) return;
        hiddenRef.current = hidden;

        // Nothing shows before the session's setup, or on an avatar that can't take one
        const setup = setupRef.current;
        if ((setup === null) || (plansRef.current.setup === null)) return;

        const runner = plansRef.current;
        if (hidden) { runner.noteRobotAction(); runner.applySetup({...setup, auto: CUES_HIDDEN_AUTO}); runner.runPlan(CUES_HIDDEN_PLAN); }
        else        { runner.applySetup(setup); if (openingRef.current !== null) runner.runPlan(withoutState(openingRef.current)); }
    }, [hidden]);

    return {applySetup, runPlan, clearSetup};
}
