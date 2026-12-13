/* The demo's setup: its avatar, resting face, hold, strength, and reset button.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/components/DemoSetupGroup`

A tab of the page's side panel. Each control applies the moment it changes.

*/
import type { ChangeEvent, ReactElement } from "react";

// From this project
import type { AvatarEntry, RestingOption                      } from "@/pages/common/avatar/avatarRegistry";
import      { AVATARS                                         } from "@/pages/common/avatar/avatarRegistry";
import      { DEMO_BUTTON_ROW, DEMO_DIVIDER, DEMO_HEADING     } from "../utils/demoStyles";
import      { DEMO_LABEL, DEMO_PANEL, DEMO_SELECT, demoButton } from "../utils/demoStyles";
import type { DurationOption                                  } from "../utils/durationOptions";
import      { DEMO_DURATION_OPTIONS                           } from "../utils/durationOptions";
import        ChoiceButtons                                     from "./ChoiceButtons";

// Expression strengths the picker offers, strongest first (1 is the full face)
const DEMO_STRENGTH_OPTIONS: [number, string][] = [[1, "100%"], [0.75, "75%"], [0.5, "50%"], [0.25, "25%"]];


// --------------------------------------------------------------------------------
// Demo Setup
// --------------------------------------------------------------------------------
// Choose the avatar, the face it rests on, and the `duration_ms` and strength every action button sends
export default function DemoSetupGroup({avatarId, onAvatarChange, restingOptions, restingExpression, onRestingExpression, durationMs, onDurationChange, strength, onStrengthChange, onReset}: {
    // Avatar
    avatarId       : string;                 // Selected avatar's id
    onAvatarChange : (id: string) => void;   // Switch avatars

    // Resting face (the picker shows only for avatars that offer options)
    restingOptions      : RestingOption[];          // Faces the avatar can rest on
    restingExpression   : string;                   // Face it rests on now
    onRestingExpression : (value: string) => void;  // Pick another resting face

    // Hold time
    durationMs       : number | null;                         // Sent with each action (null sends none)
    onDurationChange : (durationMs: number | null) => void;   // Pick a new hold time

    // Expression strength
    strength         : number;                        // How far each expression is shown from the resting face, 0 to 1
    onStrengthChange : (strength: number) => void;    // Pick a new strength

    // Reset
    onReset : () => void;   // Send the avatar back to Neutral
}): ReactElement {
    return (
        <div className={DEMO_PANEL}>
            {/* -------------------------------------------------------------------------------- */}
            {/* Avatar and Resting Face */}
            {/* -------------------------------------------------------------------------------- */}
            <div className={DEMO_HEADING}>Avatar</div>
            <div className="flex flex-col gap-[8px]">
                {/* Avatar picker */}
                <div className="flex flex-col gap-1">
                    <label className={DEMO_LABEL} htmlFor="avatar-demo-picker">Avatar shown</label>
                    <select
                        id        = "avatar-demo-picker"
                        className = {`${DEMO_SELECT} w-full`}
                        value     = {avatarId}
                        onChange  = {(event: ChangeEvent<HTMLSelectElement>) => onAvatarChange(event.target.value)}
                    >
                        {AVATARS.map((entry: AvatarEntry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                    </select>
                </div>

                {/* Resting face: what "Neutral" (and every timed emotion's return) means */}
                {(restingOptions.length > 0) ? (
                    <div className="flex flex-col gap-1">
                        <label className={DEMO_LABEL} htmlFor="avatar-demo-resting">Resting face (Neutral)</label>
                        <select
                            id        = "avatar-demo-resting"
                            className = {`${DEMO_SELECT} w-full`}
                            value     = {restingExpression}
                            onChange  = {(event: ChangeEvent<HTMLSelectElement>) => onRestingExpression(event.target.value)}
                        >
                            {restingOptions.map((option: RestingOption) => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                    </div>
                ) : null}
            </div>
            <div className={DEMO_DIVIDER} />

            {/* -------------------------------------------------------------------------------- */}
            {/* What Each Action Button Sends */}
            {/* -------------------------------------------------------------------------------- */}
            <div className={DEMO_HEADING}>Every action button sends</div>
            <div className="flex flex-col gap-[8px]">
                {/* Hold time sent as `duration_ms` */}
                <div className="flex flex-col gap-1">
                    <span className={DEMO_LABEL}>Emotion duration (sent as duration_ms)</span>
                    <div className="flex flex-wrap gap-1">
                        {DEMO_DURATION_OPTIONS.map((option: DurationOption) => (
                            <button key={option.label} className={demoButton((option.ms === durationMs) ? "on" : "plain", true)} aria-pressed={option.ms === durationMs} onClick={() => onDurationChange(option.ms)}>{option.label}</button>
                        ))}
                    </div>
                </div>

                {/* Expression strength (passed beside each action; no backend frame carries it yet) */}
                <ChoiceButtons label="Expression strength (shown that far from the resting face)" value={strength} options={DEMO_STRENGTH_OPTIONS} onChange={onStrengthChange} />
            </div>
            <div className={DEMO_DIVIDER} />

            {/* -------------------------------------------------------------------------------- */}
            {/* Reset */}
            {/* -------------------------------------------------------------------------------- */}
            <div className={DEMO_BUTTON_ROW}>
                <button className={demoButton("plain")} onClick={onReset}>Reset to Neutral</button>
            </div>
        </div>
    );
}
