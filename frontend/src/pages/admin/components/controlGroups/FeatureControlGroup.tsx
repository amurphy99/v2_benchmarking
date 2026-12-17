/* The chat type's shared features on the live chat page, and its avatar's prop.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/controlGroups/FeatureControlGroup`

Each switch sends `set_feature`, which holds for the rest of the chat: the signs
of listening, and the reply gate's two checks
(`backend/chat_app/websocket/harnesses/features/`). A switch shows the state the
backend last confirmed, and every switch waits while one change is out. Hovering
a name says what the feature does. A chat switched partway through no longer
matches its condition, so each reply's saved timing records which features were
on for it.

Under the switches, a dropdown sets the level of the avatar's prop the same way
(`set_prop`): none, shown and never used, or used. A task whose avatar has no
prop shows it locked on None.

A chat that runs as a study session's step keeps the switches and the prop level
its step set (the backend refuses both commands for it), so here they only show
what is on, with a Locked tag beside the group's name.

*/
import type { ChangeEvent, ReactElement } from "react";
import      { LuLock                    } from "react-icons/lu";

// From this project
import type { PropLevel, PropSetting                                        } from "@/api";
import      { buttonSectionHeader, groupDivStyle                            } from "@/hooks/chat-listener/chat-controls/styles";
import      { FEATURE_LABELS, PROP_LABEL, PROP_LEVEL_LABELS, PROP_NONE_NOTE } from "@/pages/common/debug/debugLabels";
import      { featureLabel                                                  } from "@/pages/common/debug/debugLabels";
import      { AdminSwitch                                                   } from "../ui/AdminSwitch";

// The prop's dropdown, sized to sit at a row's end like a switch
// (`!`: Bootstrap's own font size and disabled opacity for a dropdown outrank Tailwind's classes)
const FEATURE_PROP_SELECT_CLASS = "rounded-lg border border-admin-border bg-admin-panel px-2 py-1 text-sm! text-admin-text disabled:opacity-60!";


// ================================================================================
// Feature Control Group
// ================================================================================
// One switch per shared feature the chat type uses, and its prop's level
export default function FeatureControlGroup({connected, features, prop, propLevels, pending, locked, onSetFeature, onSetProp}: {
    // What the backend last confirmed
    connected  : boolean;                   // Connection with the backend
    features   : Record<string, boolean>;   // The chat type's features
    prop       : PropSetting;               // The level its avatar's prop is set to ("" without the setting)
    propLevels : readonly PropLevel[];      // The levels its chat type's prop can be set to (one alone: its avatar has no prop)

    // What can be changed
    pending : boolean;   // A change is waiting on its acknowledgement
    locked  : boolean;   // The chat runs as a study step, whose switches and prop level can't be changed

    // Changes
    onSetFeature : (feature: string, on: boolean) => void;   // Switch one feature
    onSetProp    : (level: PropLevel) => void;               // Set the prop's level
}): ReactElement {
    // A task whose avatar has no prop has nothing to pick
    const noProp = (propLevels.length < 2);
    return (
        <div className={groupDivStyle}>
            {/* The group's name, and a lock while a study step holds the switches */}
            <div className="flex items-center justify-between gap-2">
                <div className={buttonSectionHeader}>Shared Features</div>
                {locked ? <span className="inline-flex items-center gap-1 rounded-full bg-admin-muted px-2 py-0.5 text-[11px] font-semibold text-admin-subtext"><LuLock aria-hidden="true" size={12} /> Locked</span> : null}
            </div>

            {/* One row per feature: its name (hover for what it does) and its switch */}
            <div className="mt-2 flex flex-col gap-2">
                {Object.entries(features).map(([name, on]: [string, boolean]) => (
                    <div key={name} className="flex items-center justify-between gap-3">
                        <span className="text-sm text-admin-text" title={(name in FEATURE_LABELS) ? FEATURE_LABELS[name].help : undefined}>{featureLabel(name)}</span>
                        <AdminSwitch checked={on} disabled={!connected || pending || locked} label={featureLabel(name)} onChange={(next: boolean) => onSetFeature(name, next)} />
                    </div>
                ))}

                {/* The avatar's prop: its level, by its place in the dropdown (the chat type's own levels) */}
                {((prop !== "") && (propLevels.length > 0)) ? (
                    <div className="flex items-center justify-between gap-3">
                        <span className="text-sm text-admin-text" title={PROP_LABEL.help}>{PROP_LABEL.label}</span>
                        <select
                            aria-label = {PROP_LABEL.label}
                            className  = {FEATURE_PROP_SELECT_CLASS}
                            disabled   = {!connected || pending || locked || noProp}
                            onChange   = {(event: ChangeEvent<HTMLSelectElement>) => onSetProp(propLevels[event.target.selectedIndex])}
                            title      = {noProp ? PROP_NONE_NOTE : PROP_LEVEL_LABELS[prop].help}
                            value      = {prop}
                        >
                            {propLevels.map((level: PropLevel) => <option key={level} value={level}>{PROP_LEVEL_LABELS[level].label}</option>)}
                        </select>
                    </div>
                ) : null}
            </div>

            {/* What a change does, or why none can be made */}
            <p className="mt-2 text-[11px] text-admin-subtext leading-snug">
                {locked ? "Set by the study step this chat runs as. A study session's chat keeps its switches and its prop's level." : "A change holds for the rest of this chat. Each reply's timing records which features were on, and the prop's level."}
            </p>
        </div>
    );
}
