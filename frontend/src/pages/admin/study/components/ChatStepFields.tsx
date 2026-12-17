/* A speech task's settings on the protocol designer.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/ChatStepFields`

Everything one chat of a session runs with. On the left, what runs: the task,
its version (a map, a scenario, or a topic), its cues, its avatar's prop, and
each shared feature. On the right, how the participant's page shows it:
subtitles, the avatar, and whether the task's reveal shows once the chat ends.

Picking another task starts its settings over (its first version, cues and
features on, its prop in use). Switching the cues switches every feature with
them and moves the prop between Used and Shown, and each can then be set on its
own, so a step can run any mix the study needs. A task whose avatar has no prop
shows the prop's dropdown locked on None. The tasks, versions, and prop levels
offered are the chat page's own (`pages/chat/chatModes.ts`).

*/
import type { ChangeEvent, ReactElement } from "react";

// From this project
import type { ChatStep, PropLevel                                  } from "@/api";
import type { ChatMode, ChatVariant                                } from "@/pages/chat/chatModes";
import      { CHAT_MODES                                           } from "@/pages/chat/chatModes";
import type { AvatarEntry                                          } from "@/pages/common/avatar/avatarRegistry";
import      { AVATARS                                              } from "@/pages/common/avatar/avatarRegistry";
import      { PROP_LABEL, PROP_LEVEL_LABELS, PROP_NONE_NOTE        } from "@/pages/common/debug/debugLabels";
import      { featureLabel                                         } from "@/pages/common/debug/debugLabels";
import      { AdminSwitch                                          } from "../../components/ui/AdminSwitch";
import      { chatModeOf, chatStepFor, cuesOn, hasReveal, withCues } from "../protocolSteps";
import      { STEP_FIELD_CLASS, StepSetting                        } from "./StepSetting";

// What each shared feature does, in a line (their names are in `pages/common/debug/debugLabels.ts`)
const CHAT_FEATURE_HINTS: Record<string, string> = {
    backchannels : "A nod, a tilt of the head, or a short sound (\"mm-hm\") when the participant pauses partway through what they're saying.",
    turn_end     : "The avatar holds its reply for a moment when the participant seems to be mid-thought.",
    misheard     : "The avatar asks about a word that was probably misheard, instead of replying.",
    overlap      : "When the participant talks over the avatar, it pauses, goes on, or gives up its turn, by how much they say.",
    state_lights : "The Robot avatar's lights show whether it is listening, working out a reply, speaking, or idle.",
};

// What the cues switch does, and what it also does for a task whose avatar has a prop
const CHAT_CUES_HINT      = "The avatar's gestures, glances, and expressions. Switching this switches every feature below with it";
const CHAT_CUES_PROP_HINT = ", and moves the prop between Used and Shown";

// A column of settings under its heading
const CHAT_FIELDS_COLUMN  = "flex flex-col gap-4";
const CHAT_FIELDS_HEADING = "text-xs font-semibold uppercase tracking-wide text-admin-subtext";


// ================================================================================
// Chat Step Fields
// ================================================================================
// What runs, and how the participant's page shows it
export function ChatStepFields({step, disabled, onChange}: {
    step     : ChatStep;                     // The speech task being set up
    disabled : boolean;                      // The protocol can't be changed right now
    onChange : (step: ChatStep) => void;     // Replace the step with one setting changed
}): ReactElement {
    // The chat page's mode for the step's chat type (undefined for a chat type that page doesn't offer)
    const mode = chatModeOf(step.chat_type);

    // Another task starts over on its own first version, with its cues and features on
    const pickTask = (event: ChangeEvent<HTMLSelectElement>): void => {
        onChange(chatStepFor(CHAT_MODES[Number(event.target.value)], step));
    };

    // The prop's level, by its place in the dropdown (whose options are the task's own levels, in order)
    const pickProp = (levels: readonly PropLevel[], event: ChangeEvent<HTMLSelectElement>): void => {
        onChange({...step, prop: levels[event.target.selectedIndex]});
    };

    return (
        <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
            {/* -------------------------------------------------------------------------------- */}
            {/* What Runs */}
            {/* -------------------------------------------------------------------------------- */}
            <div className={CHAT_FIELDS_COLUMN}>
                <div className={CHAT_FIELDS_HEADING}>What runs</div>

                <StepSetting hint={(mode === undefined) ? "The chat page doesn't offer this step's chat type. Pick a task to replace it." : mode.description} label="Task" layout="below">
                    <select className={STEP_FIELD_CLASS} disabled={disabled} onChange={pickTask} value={(mode === undefined) ? "" : CHAT_MODES.indexOf(mode)}>
                        {(mode === undefined) ? <option disabled value="">{step.chat_type}</option> : null}
                        {CHAT_MODES.map((option: ChatMode, index: number) => <option key={option.chatType} value={index}>{option.label}</option>)}
                    </select>
                </StepSetting>

                {/* Its task version, cues, and features (for a chat type the chat page offers) */}
                {(mode !== undefined) ? (
                    <>
                        {(mode.variants.length > 0) ? (
                            <StepSetting hint="Which map, scenario, or topic it uses." label="Version" layout="below">
                                <select className={STEP_FIELD_CLASS} disabled={disabled} onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange({...step, variant: event.target.value})} value={step.variant}>
                                    {mode.variants.map((variant: ChatVariant) => <option key={variant.value} value={variant.value}>{variant.label}</option>)}
                                </select>
                            </StepSetting>
                        ) : null}

                        {mode.hasCues ? (
                            <StepSetting hint={`${CHAT_CUES_HINT}${(mode.propLevels.length > 1) ? CHAT_CUES_PROP_HINT : ""}.`} label="Behavioral cues">
                                <AdminSwitch checked={cuesOn(step)} disabled={disabled} label="Behavioral cues" onChange={(on: boolean) => onChange(withCues(step, mode, on))} />
                            </StepSetting>
                        ) : null}

                        {/* The avatar's prop: one of the task's levels (a task whose avatar has none is locked on None) */}
                        {(step.prop !== "") ? (
                            <StepSetting hint={(mode.propLevels.length < 2) ? `${PROP_NONE_NOTE}.` : PROP_LEVEL_LABELS[step.prop].help} label={PROP_LABEL.label} layout="below">
                                <select className={STEP_FIELD_CLASS} disabled={disabled || (mode.propLevels.length < 2)} onChange={(event: ChangeEvent<HTMLSelectElement>) => pickProp(mode.propLevels, event)} value={step.prop}>
                                    {mode.propLevels.map((level: PropLevel) => <option key={level} value={level}>{PROP_LEVEL_LABELS[level].label}</option>)}
                                </select>
                            </StepSetting>
                        ) : null}

                        {mode.features.map((name: string) => (
                            <StepSetting hint={CHAT_FEATURE_HINTS[name]} key={name} label={featureLabel(name)}>
                                <AdminSwitch checked={step.features[name]} disabled={disabled} label={featureLabel(name)} onChange={(on: boolean) => onChange({...step, features: {...step.features, [name]: on}})} />
                            </StepSetting>
                        ))}
                    </>
                ) : null}
            </div>

            {/* -------------------------------------------------------------------------------- */}
            {/* How the Page Shows It */}
            {/* -------------------------------------------------------------------------------- */}
            <div className={CHAT_FIELDS_COLUMN}>
                <div className={CHAT_FIELDS_HEADING}>How the participant's page shows it</div>

                <StepSetting hint="What the participant said and the avatar's reply, as text under the avatar." label="Subtitles">
                    <AdminSwitch checked={step.subtitles} disabled={disabled} label="Subtitles" onChange={(on: boolean) => onChange({...step, subtitles: on})} />
                </StepSetting>

                <StepSetting hint="Leave it to the account, or fix one avatar for this step." label="Avatar" layout="below">
                    <select className={STEP_FIELD_CLASS} disabled={disabled} onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange({...step, avatar: event.target.value})} value={step.avatar}>
                        <option value="">The account's own avatar</option>
                        {AVATARS.map((avatar: AvatarEntry) => <option key={avatar.id} value={avatar.id}>{avatar.label}</option>)}
                    </select>
                </StepSetting>

                {hasReveal(step.chat_type) ? (
                    <StepSetting hint="Once the chat ends, show what the task kept from them: the avatar's map and path, its card, or the threads they talked about." label="Show the task's reveal afterwards">
                        <AdminSwitch checked={step.show_reveal} disabled={disabled} label="Show the task's reveal afterwards" onChange={(on: boolean) => onChange({...step, show_reveal: on})} />
                    </StepSetting>
                ) : null}
            </div>
        </div>
    );
}
