/* Participant chat page: the avatar, its reply, the task beside it, controls.
--------------------------------------------------------------------------------
`@frontend/src/pages/chat/Chat`

The page picks what the chat is, and `useChatStage` runs it while
`components/ChatStage` draws it: the avatar in the center, with its latest
reply in large type under it, and for the tasks, the panel beside it with what
the participant works from (their planning card, filled in live, or their Map
Task map with its route). A study session's chat step uses the same two pieces
with its own heading and end bar (`pages/study/`).

Before the chat starts, the configure-chat modal picks the chat type, its cues
and task version (`chatModes.ts`), subtitles (off unless picked), and the
avatar; starting the chat locks them. The title row names the chat type, with
the button that opens the modal (locked once the chat starts) beside it, and
the task version and cues at the row's end (the avatar shows itself, and the
debug panel has the subtitles' switch).

The page stays put when the chat ends, however it ends. The controls give way
to an end bar with the chat's length and numbers and a button that reloads the
page for a new chat, and the backend's `task_reveal` fills in the task's end
view on the stage.

The settings are re-read every time the page opens, so an avatar picked on the
admin or caregiver page shows on the next visit, unless the participant picked
another one for this chat.

An account with debug mode on (its settings' `debug_mode`, switched on the
admin Participants page) also gets the debug panel under the controls and the
timing pills under the title. The panel switches the subtitles, the cues (in
this browser only, so its chats always run `condition=cues`), and the chat
type's shared features (`useFeatureSwitches`). The pills show the round trip to
the backend and each reply's stages (`useChatTimings`), and the voice detector's
light while it hears a voice (out whenever the microphone is). The panel's
subtitles switch never changes what the socket sent as the chat started.

*/
import type { ReactElement, ReactNode } from "react";
import      { useEffect, useState     } from "react";
import        toast                     from "react-hot-toast";
import type { IconType                } from "react-icons";
import      { BsLockFill, BsSliders   } from "react-icons/bs";

// From this project
import        SaveChatModal               from "@/components/modals/SaveChatModal";
import type { CommandAck                } from "@/hooks/chat-listener/chat-controls/types";
import      { useUserSettings           } from "@/hooks/queries/useUserSettings";
import      { getAvatarEntry            } from "@/pages/common/avatar/avatarRegistry";
import      { CUES_LABEL                } from "@/pages/common/debug/debugLabels";
import      { useChatTimings            } from "@/pages/common/debug/useChatTimings";
import type { ChatStartSetup            } from "./chatModes";
import      { CHAT_MODES, chatModeQuery } from "./chatModes";
import      { startingPropLevel         } from "./chatModes";
import      { useChatStage              } from "./useChatStage";
import      { useFeatureSwitches        } from "./useFeatureSwitches";
import      { usePropLevel              } from "./usePropLevel";

// Components
import type { ChatConfig      } from "./components/ChatConfigModal";
import        ChatConfigModal   from "./components/ChatConfigModal";
import        ChatEndBar        from "./components/ChatEndBar";
import        ChatStage         from "./components/ChatStage";
import        DebugHelpModal    from "./components/DebugHelpModal";
import        DebugPanel        from "./components/DebugPanel";
import        TimingPills       from "./components/TimingPills";

// How often debug mode times the round trip to the backend (the admin live chat page pings as often)
const CHAT_PING_MS = 3_000;

// The button that opens the configure-chat modal (`!` outranks Bootstrap's button reset)
const CHAT_CONFIG_BUTTON_CLASS = "flex items-center gap-2 rounded-full! border-2! border-chat-accent! bg-chat-panel px-5! py-2.5 text-lg font-semibold text-chat-accent shadow-sm hover:bg-chat-accentSoft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chat-accent disabled:border-chat-border! disabled:text-chat-subtext disabled:shadow-none disabled:hover:bg-chat-panel";

// The page's choices before the participant changes any (the avatar comes from their settings)
const CHAT_DEFAULT_CONFIG: Omit<ChatConfig, "avatar"> = {mode: CHAT_MODES[0], variant: CHAT_MODES[0].variants[0]?.value ?? null, cues: true, subtitles: false};

// One choice the chat runs with, at the title row's end (colored like the "Plan complete" banner)
function ChoiceChip({icon: Icon, children}: {icon: IconType; children: ReactNode}): ReactElement {
    return (
        <span className="flex items-center gap-1.5 rounded-full border border-chat-accent/20! bg-chat-accentSoft px-3! py-1 text-sm font-medium text-chat-accent">
            <Icon aria-hidden="true" /> {children}
        </span>
    );
}


// ================================================================================
// Chat Page
// ================================================================================
// The participant's live chat with the avatar
export function Chat(): ReactElement {
    const { data: settings, isFetchedAfterMount } = useUserSettings();

    // The configure-chat choices (fixed once the chat starts), and an avatar picked for this chat only (null for the settings' avatar)
    const [config,     setConfig    ] = useState<Omit<ChatConfig, "avatar">>(CHAT_DEFAULT_CONFIG);
    const [avatarPick, setAvatarPick] = useState<string | null>(null);
    const [showConfig, setShowConfig] = useState(false);
    const { mode, variant, cues, subtitles } = config;

    // Debug mode (from this visit's settings): the cues shown in this browser, the help modal, and the timing
    const debugMode = isFetchedAfterMount && settings.debug_mode;
    const [cuesShown,     setCuesShown    ] = useState(true);
    const [showDebugHelp, setShowDebugHelp] = useState(false);
    const { timings, voiceHeard, noteReplyTiming, noteLatency, noteVoice } = useChatTimings();

    // --------------------------------------------------------------------------------
    // The Chat
    // --------------------------------------------------------------------------------
    // Avatar picked for this chat, else the participant's settings (`UserSettings.modelChoice`); null until this visit's settings arrive
    const model = isFetchedAfterMount ? (avatarPick ?? settings.modelChoice) : null;

    // A shared feature that couldn't be switched, or a prop level that couldn't be set, says why
    const onCommandAck = (ack: CommandAck): void => {
        if ((ack.name === "set_feature") && !ack.ok) toast.error(`Couldn't switch that feature: ${ack.message}`);
        if ((ack.name === "set_prop")    && !ack.ok) toast.error(`Couldn't set the prop: ${ack.message}`);
    };

    // The chat itself: what shows, where it is, and its buttons (its socket names the picked chat)
    const stage = useChatStage({
        model,
        subtitles,
        query           : (setup: ChatStartSetup | null): string => chatModeQuery(mode, variant, debugMode || cues, setup),
        onCommandAck,
        onReplyTiming   : noteReplyTiming,
        onVoiceActivity : noteVoice,
        onLatency       : noteLatency,
        pingMs          : debugMode ? CHAT_PING_MS : null,
        hideCues        : debugMode && !cuesShown,
    });
    const { started, chatOver } = stage;

    // The voice detector's light goes out with the microphone (a pause or the chat's end)
    useEffect(() => { if (!stage.recording) noteVoice(false); }, [stage.recording, noteVoice]);

    // Debug mode's switches for the chat type's shared features, and its choice of the avatar's prop level
    // (debug mode's chats always run with cues, so the prop starts where cues start it)
    const { switches, toggle } = useFeatureSwitches(debugMode ? mode.features : [], stage.controlState, stage.sendCommand);
    const { prop, pickProp   } = usePropLevel(startingPropLevel(mode, true), stage.controlState, stage.sendCommand);

    // Apply the modal's choices (another chat type starts its task view fresh)
    const saveConfig = ({avatar, ...rest}: ChatConfig): void => {
        if (rest.mode !== mode) stage.clearTaskCard();
        setConfig(rest);
        setAvatarPick(avatar);
        setShowConfig(false);
    };

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    // Wait for this visit's settings (a cached copy could still name an avatar changed since)
    if (model === null) {
        return (
            <div className="flex min-h-dvh items-center justify-center gap-3 bg-chat-surface text-lg text-chat-subtext">
                <span aria-hidden="true" className="h-6 w-6 animate-spin rounded-full border-2 border-chat-accent border-t-transparent" />
                Getting your chat ready…
            </div>
        );
    }

    // The chat's choices, for the chips in the title row and for the modal to start from
    const avatarEntry  = getAvatarEntry(model);
    const variantLabel = mode.variants.find((option) => option.value === variant)?.label;
    const modalConfig  = {...config, avatar: avatarEntry.id};

    // The title row: the chat type, the modal's button, and the choices this chat runs with
    const header = (
        <header className="flex flex-col gap-3! pl-14">
            {/* Title row: the chips sit at its end, or on a line of their own */}
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3!">
                <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2!">
                    {/* Chat type, raised to sit level with the pills */}
                    <h1 className="m-0! -translate-y-0.5 text-2xl! font-semibold! leading-tight! text-chat-text md:-translate-y-1 md:text-4xl!">{mode.label}</h1>

                    {/* Opens the setup modal, until the chat starts */}
                    <button className={CHAT_CONFIG_BUTTON_CLASS} disabled={started} onClick={() => setShowConfig(true)} title={started ? "Settings are fixed once the chat starts" : undefined} type="button">
                        {started ? <><BsLockFill aria-hidden="true" /> Locked in</> : <><BsSliders aria-hidden="true" /> Set up chat</>}
                    </button>
                </div>

                {/* The choices this chat runs with that can't be seen on the page */}
                <div className="flex flex-wrap gap-2">
                    {(variantLabel !== undefined) ? <ChoiceChip icon={mode.icon}>{variantLabel}</ChoiceChip> : null}
                    {mode.hasCues ? <ChoiceChip icon={CUES_LABEL.icon}>Cues {(debugMode ? cuesShown : cues) ? "on" : "off"}</ChoiceChip> : null}
                </div>
            </div>

            {/* Debug mode: each reply's total delay and its stages, and the round trip */}
            {debugMode ? <TimingPills features={mode.features} timings={timings} voiceHeard={voiceHeard} /> : null}
        </header>
    );

    // What takes the controls' place once the chat is over: its length and numbers, and a new chat
    const endBar = <ChatEndBar disconnected={!stage.chatEnding} showWords={mode.panel === "none"} stats={stage.stats} />;

    return (
        <>
            {/* -------------------------------------------------------------------------------- */}
            {/* The Chat, With the Debug Panel Under Its Controls */}
            {/* -------------------------------------------------------------------------------- */}
            <ChatStage endBar={endBar} header={header} mode={mode} model={model} stage={stage} subtitles={subtitles}>
                {(debugMode && !chatOver) ? (
                    <DebugPanel
                        cuesShown   = {cuesShown}
                        hasCues     = {mode.hasCues}
                        onCues      = {setCuesShown}
                        onFeature   = {toggle}
                        onHelp      = {() => setShowDebugHelp(true)}
                        onProp      = {pickProp}
                        onSubtitles = {(on: boolean) => setConfig({...config, subtitles: on})}
                        prop        = {prop}
                        propLevels  = {mode.propLevels}
                        subtitles   = {subtitles}
                        switches    = {switches}
                    />
                ) : null}
            </ChatStage>

            {/* -------------------------------------------------------------------------------- */}
            {/* Modals */}
            {/* -------------------------------------------------------------------------------- */}
            {/* Chat choices, before the chat starts, and what the debug panel's switches and numbers mean */}
            <ChatConfigModal show={showConfig} config={modalConfig} debugMode={debugMode} onClose={() => setShowConfig(false)} onSave={saveConfig} />
            <DebugHelpModal  show={showDebugHelp} onClose={() => setShowDebugHelp(false)} />

            {/* Asks before ending the chat */}
            <SaveChatModal show={stage.askingToEnd} onClose={stage.cancelEnd} saveChat={stage.confirmEnd} />
        </>
    );
}
