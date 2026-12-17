/* Hide a chat's cues on the avatar in this browser, and bring them back as they were.
--------------------------------------------------------------------------------
`@frontend/src/pages/common/avatar/plans/useCueHiding`

Debug mode's cues switch acts in the browser only: the backend keeps running the
`cues` condition, and the page stops showing it. The backend's setups and plans
pass through here on their way to the plan runner (`useAvatarPlans`). While the
cues are hidden, the avatar looks as it does in the `no_cues` condition: the
setup's automatic motions are off, the plan running is dropped, and each of the
backend's plans (its signs of listening among them) is cut down to the part
that isn't a cue. That part is the conversation state the plan sets, so an
avatar's state lights keep following the chat, and what the avatar's prop does:
its map or card stays in its hands, as a chat without cues holds it, and goes
on being raised, read, and looked at while the backend has it in use (the
prop's own setting, `harnesses/features/props/`, whose debug pill sets its
level). The backend cuts a plan the same way for a chat without cues
(`prop_plan` in `harnesses/avatar.py`). Shown again, the latest setup applies as
sent.

NOTE: Cue-driven speech still plays. A reply the backend starts because of a cue
      (the planning chat's nudge after a long silence) is a reply, not a plan.

*/
import { useCallback, useEffect, useRef } from "react";

// From this project
import      { PLAN_DEFAULT_EXPIRE_MS                                     } from "@/hooks/live-chat/avatarPlanChecks";
import type { AvatarPlan, AvatarSetup, GazeAction, PlanStep, StepActions } from "@/hooks/live-chat/avatarPlanFrames";
import      { isPropFrame                                                } from "@/hooks/live-chat/avatarPlanFrames";
import type { AvatarPlans                                                } from "./useAvatarPlans";

// The setup's automatic motions with the cues hidden: all off, as the `no_cues` setups have them
const CUES_HIDDEN_AUTO: AvatarSetup["auto"] = {idle_glances: false, thinking_look: false, speech_gaze: false, listening_motions: false, state_eyes: false};

// Hiding the cues mid-chat: the face back to rest and the eyes free (the prop and the state stay)
const CUES_HIDDEN_PLAN: AvatarPlan = {
    id        : "cues-hidden",
    turn      : null,
    feedback  : "none",
    expire_ms : PLAN_DEFAULT_EXPIRE_MS,
    steps     : [{start_on: "previous", wait_ms: 0, hold_audio_ms: 0, response_id: null, ms: null, actions: {reset: true}}],
};

// What takes the backend's setups and plans in the plan runner's place
export type CueGate = {
    applySetup : (setup: AvatarSetup) => void;  // A setup arrived (applied without its motions while the cues are hidden)
    runPlan    : (plan: AvatarPlan) => void;    // A plan arrived (cut down to its state and its prop's part while the cues are hidden)
    clearSetup : () => void;                    // The session ended (its setup no longer applies)
};


// --------------------------------------------------------------------------------
// A Plan Without Its Cues
// --------------------------------------------------------------------------------
// Cut a plan down to what isn't a cue: each step's conversation state, and what its prop does
// (the prop's own action, and a look at it; null when no step has either)
function withoutCues(plan: AvatarPlan): AvatarPlan | null {
    const steps = plan.steps.flatMap((step: PlanStep): PlanStep[] => {
        const {state, prop, gaze} = step.actions;
        const actions: StepActions = {};
        if (state !== undefined) actions.state = state;
        if (prop  !== undefined) actions.prop  = prop;

        // A look at the prop stays, and any other look lets the eyes go
        // (so no earlier look at the prop is left holding them)
        if (gaze !== undefined) actions.gaze = looksAtProp(gaze) ? gaze : "release";

        // A step with nothing left is dropped, unless later steps are measured from the moment it waits for
        const waits = (step.start_on !== "previous") || (step.wait_ms !== 0) || (step.ms !== null);
        return ((Object.keys(actions).length === 0) && !waits) ? [] : [{...step, hold_audio_ms: 0, actions}];
    });

    // A plan that was all cues isn't run (letting the eyes go would still drop an older plan's waiting steps)
    const kept = steps.some(({actions}: PlanStep) => (actions.state !== undefined) || (actions.prop !== undefined) || ((actions.gaze !== undefined) && looksAtProp(actions.gaze)));
    return kept ? {...plan, steps} : null;
}

// Whether a gaze is a look at a prop (the map, the card, the laptop, a hologram screen)
function looksAtProp(gaze: GazeAction): boolean {
    return (gaze !== "release") && isPropFrame(gaze.on);
}


// ================================================================================
// Cue Hiding
// ================================================================================
// Pass the backend's setups and plans on to the avatar while the cues show, and hold them back while they are hidden
export function useCueHiding(plans: AvatarPlans, hidden: boolean): CueGate {
    const hiddenRef = useRef(hidden);
    const setupRef  = useRef<AvatarSetup | null>(null);   // The session's latest setup, as the backend sent it

    // The latest plan runner (its functions change along with the avatar)
    const plansRef = useRef(plans);
    useEffect(() => { plansRef.current = plans; }, [plans]);

    // A setup is kept as sent, and applied without its motions while the cues are hidden
    const applySetup = useCallback((setup: AvatarSetup): void => {
        setupRef.current = setup;
        plansRef.current.applySetup(hiddenRef.current ? {...setup, auto: CUES_HIDDEN_AUTO} : setup);
    }, []);

    // A plan runs whole only while the cues show, and otherwise without them
    const runPlan = useCallback((plan: AvatarPlan): void => {
        const shown = hiddenRef.current ? withoutCues(plan) : plan;
        if (shown !== null) plansRef.current.runPlan(shown);
    }, []);

    // The session ended: forget its setup along with the plan runner
    const clearSetup = useCallback((): void => {
        setupRef.current = null;
        plansRef.current.clearSetup();
    }, []);

    // The switch flipped: hide the cues showing now, or bring the setup back (the state and the prop stay)
    useEffect(() => {
        if (hiddenRef.current === hidden) return;
        hiddenRef.current = hidden;

        // Nothing shows before the session's setup, or on an avatar that can't take one
        const setup = setupRef.current;
        if ((setup === null) || (plansRef.current.setup === null)) return;

        const runner = plansRef.current;
        if (hidden) { runner.noteRobotAction(); runner.applySetup({...setup, auto: CUES_HIDDEN_AUTO}); runner.runPlan(CUES_HIDDEN_PLAN); }
        else        { runner.applySetup(setup); }
    }, [hidden]);

    return {applySetup, runPlan, clearSetup};
}
