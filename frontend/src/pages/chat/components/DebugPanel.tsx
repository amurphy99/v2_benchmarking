/* Debug mode's panel under the controls: switches that change the chat as it runs.
--------------------------------------------------------------------------------
`@frontend/src/pages/chat/components/DebugPanel`

A strip of switches, each a pill with a light that shows whether it is on and an
icon beside its name (`debugLabels.ts`): the subtitles and the cues (both
handled in this browser), then the chat type's shared features (switched on the
backend with `set_feature`; a light pulses while a change waits for the
backend), then the avatar's prop, whose pill has its three levels to pick from
(`set_prop`). A task whose avatar has no prop shows that pill locked on None,
and a chat type without the setting shows none. The (i) button opens what each
switch and timing number means (`DebugHelpModal`). Only an account with debug
mode on sees this panel.

*/
import type { ReactElement } from "react";
import      { BsInfoCircle } from "react-icons/bs";

// From this project
import type { PropLevel                                          } from "@/api";
import      { PROP_LEVELS                                        } from "@/api";
import type { SwitchLabel                                        } from "@/pages/common/debug/debugLabels";
import      { CUES_LABEL, FEATURE_LABELS, PROP_LABEL             } from "@/pages/common/debug/debugLabels";
import      { PROP_LEVEL_LABELS, PROP_NONE_NOTE, SUBTITLES_LABEL } from "@/pages/common/debug/debugLabels";
import type { FeatureSwitch                                      } from "../useFeatureSwitches";
import type { PropChoice                                         } from "../usePropLevel";

// A level on the prop's pill: the one picked filled in, the others plain (`!` outranks Bootstrap)
const DEBUG_LEVEL_CLASS  = "rounded-full! border-0! px-3! py-1 text-sm font-semibold enabled:cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chat-accent";
const DEBUG_LEVEL_PICKED = "bg-chat-accent text-white";
const DEBUG_LEVEL_PLAIN  = "bg-transparent text-chat-subtext enabled:hover:text-chat-accent disabled:opacity-50";


// --------------------------------------------------------------------------------
// Debug Switch
// --------------------------------------------------------------------------------
// One switch: a pill with its light, icon, and name (`!`: Bootstrap's classes outrank Tailwind's)
function DebugSwitch({name, on, pending = false, disabled = false, note, onFlip}: {
    name      : SwitchLabel;           // What the switch is called, and its icon
    on        : boolean;               // Its state
    pending?  : boolean;               // A change is waiting for the backend
    disabled? : boolean;               // It can't be switched in this chat
    note?     : string;                // Shown on hover (why it can't be switched)
    onFlip    : () => void;            // Flip it
}): ReactElement {
    const Icon  = name.icon;
    const light = pending ? "animate-pulse bg-chat-pending" : on ? "bg-chat-accent" : "bg-chat-border";
    return (
        <button
            aria-checked = {on}
            className    = {`flex min-h-11 items-center gap-2! rounded-full! border! px-4! text-base font-medium ${on ? "border-chat-accent! bg-chat-accentSoft text-chat-text" : "border-chat-border! bg-chat-panel text-chat-subtext"} enabled:hover:border-chat-accent! disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chat-accent`}
            disabled     = {disabled}
            onClick      = {onFlip}
            role         = "switch"
            title        = {note}
            type         = "button"
        >
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${light}`} />
            <Icon aria-hidden="true" className={on ? "text-chat-accent" : "text-chat-subtext"} />
            {name.label}
        </button>
    );
}


// --------------------------------------------------------------------------------
// Debug Levels
// --------------------------------------------------------------------------------
// One setting with a few levels: a pill with its light, icon, and name, then each level to pick
// (lit while its level is anything but the first, which is none)
function DebugLevels({name, all, offered, level, pending, note, onPick}: {
    name    : SwitchLabel;             // What the setting is called, and its icon
    all     : readonly PropLevel[];    // Every level, in the order they show
    offered : readonly PropLevel[];    // The levels this chat can be set to (one alone locks the pill)
    level   : string;                  // The level it is at
    pending : boolean;                 // A change is waiting for the backend
    note    : string | undefined;      // Shown on hover (why nothing can be picked)
    onPick  : (level: PropLevel) => void;   // Pick a level
}): ReactElement {
    const Icon   = name.icon;
    const lit    = (level !== all[0]);
    const locked = (offered.length < 2);
    const light  = pending ? "animate-pulse bg-chat-pending" : lit ? "bg-chat-accent" : "bg-chat-border";
    return (
        <div
            aria-label = {name.label}
            className  = {`flex min-h-11 items-center gap-2! rounded-full! border! py-1 pl-4! pr-1.5! text-base font-medium ${lit ? "border-chat-accent! bg-chat-accentSoft text-chat-text" : "border-chat-border! bg-chat-panel text-chat-subtext"} ${locked ? "opacity-50" : ""}`}
            role       = "radiogroup"
            title      = {note}
        >
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${light}`} />
            <Icon aria-hidden="true" className={lit ? "text-chat-accent" : "text-chat-subtext"} />
            {name.label}

            {/* Each level (one this chat can't be set to can't be picked) */}
            <span className="ml-1 flex items-center gap-0.5 rounded-full bg-chat-panel p-0.5">
                {all.map((option: PropLevel) => (
                    <button
                        aria-checked = {option === level}
                        className    = {`${DEBUG_LEVEL_CLASS} ${(option === level) ? DEBUG_LEVEL_PICKED : DEBUG_LEVEL_PLAIN}`}
                        disabled     = {locked || !offered.includes(option)}
                        key          = {option}
                        onClick      = {() => onPick(option)}
                        role         = "radio"
                        title        = {PROP_LEVEL_LABELS[option].help}
                        type         = "button"
                    >
                        {PROP_LEVEL_LABELS[option].short}
                    </button>
                ))}
            </span>
        </div>
    );
}


// ================================================================================
// Debug Panel
// ================================================================================
// The switches, and the button that explains them
export default function DebugPanel({subtitles, cuesShown, hasCues, switches, prop, propLevels, onSubtitles, onCues, onFeature, onProp, onHelp}: {
    // What each switch shows
    subtitles  : boolean;                // The caption shows under the avatar
    cuesShown  : boolean;                // The cues show on the avatar (this browser only)
    hasCues    : boolean;                // The chat type has cues (without them, the cues switch can't be flipped)
    switches   : FeatureSwitch[];        // The chat type's shared features (none for a chat type without them)
    prop       : PropChoice;             // The level the avatar's prop is set to
    propLevels : readonly PropLevel[];   // The levels this chat type's prop can be set to (none without the setting)

    // What flipping each one does
    onSubtitles : (on: boolean) => void;        // Show or hide the caption
    onCues      : (on: boolean) => void;        // Show or hide the cues
    onFeature   : (name: string) => void;       // Flip one shared feature
    onProp      : (level: PropLevel) => void;   // Set the prop's level
    onHelp      : () => void;                   // Open what each switch and number means
}): ReactElement {
    return (
        <section aria-label="Debug panel" className="flex flex-col gap-3! rounded-2xl border! border-dashed border-chat-border! bg-chat-panel/70 px-5! py-4!">
            {/* Title, and what each switch does */}
            <div className="flex items-center justify-between gap-3!">
                <div className="text-xs font-semibold uppercase tracking-widest text-chat-subtext">Debug panel</div>
                <button
                    aria-label = "What the debug panel's switches and timing numbers mean"
                    className  = "flex h-9 w-9 items-center justify-center rounded-full! border-0! bg-transparent text-xl text-chat-subtext hover:text-chat-accent focus-visible:outline-2 focus-visible:outline-chat-accent"
                    onClick    = {onHelp}
                    title      = "What these switches and numbers mean"
                    type       = "button"
                >
                    <BsInfoCircle aria-hidden="true" />
                </button>
            </div>

            {/* The page's own switches, then the chat type's shared features, then its avatar's prop */}
            <div className="flex flex-wrap gap-2!">
                <DebugSwitch name={SUBTITLES_LABEL} on={subtitles} onFlip={() => onSubtitles(!subtitles)} />
                <DebugSwitch disabled={!hasCues} name={CUES_LABEL} note={hasCues ? undefined : "This chat type has no cues"} on={hasCues && cuesShown} onFlip={() => onCues(!cuesShown)} />
                {switches.map((feature: FeatureSwitch) => (
                    <DebugSwitch key={feature.name} name={FEATURE_LABELS[feature.name]} on={feature.on} onFlip={() => onFeature(feature.name)} pending={feature.pending} />
                ))}
                {(propLevels.length > 0) ? (
                    <DebugLevels
                        all     = {PROP_LEVELS}
                        level   = {prop.level}
                        name    = {PROP_LABEL}
                        note    = {(propLevels.length < 2) ? PROP_NONE_NOTE : undefined}
                        offered = {propLevels}
                        onPick  = {onProp}
                        pending = {prop.pending}
                    />
                ) : null}
            </div>
        </section>
    );
}
