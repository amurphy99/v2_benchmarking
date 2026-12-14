/* The robot page's Chat tab: every chat control in one panel.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/robot_view/components/ChatControlsTab`

Experimental (see `backend/chat_app/websocket/experimental/buddy/README.md`).
The monitor page lays its control groups out as a row of cards
(`AdminControlsPanel`). Here the same groups, unchanged, are stacked as the
sections of one panel, since the tab column is narrow: listening and automatic
responses, manual responses, the recording toggle, and the chat type's shared
features and its prop's level when it has any. Each group's own card border is
turned off from the outside, so the groups themselves stay untouched.

*/
import type { ReactElement } from "react";

// From this project
import type { ControlState          } from "@/hooks/chat-listener/chat-controls/types";
import type { useCommandAcks        } from "@/hooks/chat-listener/chat-controls/useCommandAcks";
import        ChatControlsGroup       from "@/pages/admin/components/controlGroups/ChatControlsGroup";
import        FeatureControlGroup     from "@/pages/admin/components/controlGroups/FeatureControlGroup";
import        RecordingControlGroup   from "@/pages/admin/components/controlGroups/RecordingControlGroup";
import        ResponseControlGroup    from "@/pages/admin/components/controlGroups/ResponseControlGroup";
import      { propLevelsOf          } from "@/pages/chat/chatModes";

// Pending flags and button actions from the page's command hook
type CommandAcks = ReturnType<typeof useCommandAcks>;

// Turn a group's own card into a plain section of this panel
const SECTION_CLASS = "[&>div]:rounded-none [&>div]:border-0 [&>div]:shadow-none";


// ================================================================================
// Chat Controls Tab
// ================================================================================
// Chat, manual response, recording, and feature controls, stacked in one panel
export default function ChatControlsTab({connected, chatType, controlState, pending, actions, featuresLocked}: {
    connected      : boolean;                  // Connection with the backend
    chatType       : string;                   // The chat's type ("" until the page is told), for the levels its prop can be set to
    controlState   : ControlState;             // Listening, response mode, recording, features, and the prop's level, as the backend last confirmed
    pending        : CommandAcks["pending"];   // Buttons waiting on a backend acknowledgement
    actions        : CommandAcks["actions"];   // Commands the buttons send
    featuresLocked : boolean;                  // The chat runs as a study step, whose feature switches and prop level can't be changed
}): ReactElement {
    return (
        <div className="rounded-xl border border-admin-border bg-admin-panel shadow-sm overflow-hidden divide-y divide-admin-border">
            {/* Listening and automatic-response controls */}
            <div className={SECTION_CLASS}>
                <ChatControlsGroup
                    connected         = {connected}
                    controlState      = {controlState}
                    pending           = {{set_listening: pending.set_listening, set_response_mode: pending.set_response_mode, reply_now: pending.reply_now}}
                    onToggleListening = {actions.toggleListening}
                    onToggleResponses = {actions.toggleResponses}
                    onRespondNow      = {actions.respondNow}
                />
            </div>

            {/* Manual responses */}
            <div className={SECTION_CLASS}>
                <ResponseControlGroup
                    connected          = {connected}
                    responseMode       = {controlState.response_mode}
                    pending            = {{pause_and_listen: pending.pause_and_listen, resume_and_respond: pending.resume_and_respond, repeat_last: pending.repeat_last, send_custom: pending.send_custom}}
                    onPauseAndListen   = {actions.pauseAndListen}
                    onResumeAndRespond = {actions.resumeAndRespond}
                    onRepeatLast       = {actions.repeatLast}
                    onSendCustom       = {actions.sendCustom}
                    suggestedDraft     = {null}
                />
            </div>

            {/* Recording toggle */}
            <div className={SECTION_CLASS}>
                <RecordingControlGroup
                    connected         = {connected}
                    recordingEnabled  = {controlState.recording_enabled}
                    pending           = {pending.set_recording}
                    onToggleRecording = {actions.toggleRecording}
                />
            </div>

            {/* The chat type's shared features (when it has any) */}
            {(Object.keys(controlState.features).length > 0) ? (
                <div className={SECTION_CLASS}>
                    <FeatureControlGroup
                        connected    = {connected}
                        features     = {controlState.features}
                        locked       = {featuresLocked}
                        pending      = {pending.set_feature || pending.set_prop}
                        prop         = {controlState.prop}
                        propLevels   = {propLevelsOf(chatType)}
                        onSetFeature = {actions.setFeature}
                        onSetProp    = {actions.setProp}
                    />
                </div>
            ) : null}
        </div>
    );
}
