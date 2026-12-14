/* Chat controls row on the live chat page: listening, responses, recording, features.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/components/AdminControlsPanel`

Every button sends a command through the page's `useCommandAcks` hook, which
tracks which buttons are waiting on a backend acknowledgement. The avatar's
action buttons live in the page's side column instead (`LiveSidePanel`). A chat
type with shared features gets their switches, and its prop's level, under the
recording toggle, so the row keeps its height. They only show what is set for a
chat that runs as a study step.

*/
import type { ReactElement } from "react";

// From this project
import type { ControlState   } from "@/hooks/chat-listener/chat-controls/types";
import type { useCommandAcks } from "@/hooks/chat-listener/chat-controls/useCommandAcks";
import      { propLevelsOf   } from "@/pages/chat/chatModes";

// Button Groups
import    DevSamplesGroup       from "./controlGroups/DevSamplesGroup";
import    ChatControlsGroup     from "./controlGroups/ChatControlsGroup";
import    FeatureControlGroup   from "./controlGroups/FeatureControlGroup";
import    ResponseControlGroup  from "./controlGroups/ResponseControlGroup";
import    RecordingControlGroup from "./controlGroups/RecordingControlGroup";

// Pending flags and button actions from the page's command hook
type CommandAcks = ReturnType<typeof useCommandAcks>;


// ================================================================================
// Control panel with commands the admin can send to the backend
// ================================================================================
export function AdminControlsPanel({connected, chatType, controlState, pending, actions, featuresLocked, onAddSampleMessage, onAddSampleBiomarker}: {
    // Command state
    connected      : boolean;                  // Connection with the backend
    chatType       : string;                   // The chat's type ("" until the page is told), for the levels its prop can be set to
    controlState   : ControlState;             // Listening, response mode, recording, features, and the prop's level, as the backend last confirmed
    pending        : CommandAcks["pending"];   // Buttons waiting on a backend acknowledgement
    actions        : CommandAcks["actions"];   // Commands the buttons send
    featuresLocked : boolean;                  // The chat runs as a study step, whose feature switches and prop level can't be changed

    // Development-only helpers (keeping these for now)
    onAddSampleMessage   : () => void;   // Add sample messages to the page
    onAddSampleBiomarker : () => void;   // Add sample biomarker data to the page
}): ReactElement {
    // --------------------------------------------------------------------------------
    // UI Components
    // --------------------------------------------------------------------------------
    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

            {/* Listening and automatic-response controls */}
            <ChatControlsGroup
                connected    = {connected}
                controlState = {controlState}
                pending      = {{
                    set_listening     : pending.set_listening,
                    set_response_mode : pending.set_response_mode,
                    reply_now         : pending.reply_now,
                }}
                onToggleListening = {actions.toggleListening}
                onToggleResponses = {actions.toggleResponses}
                onRespondNow      = {actions.respondNow     }
            />

            {/* Manually Control How the Robot Responds */}
            <ResponseControlGroup
                connected          = {connected}
                responseMode       = {controlState.response_mode}
                pending={{
                    pause_and_listen   : pending.pause_and_listen,
                    resume_and_respond : pending.resume_and_respond,
                    repeat_last        : pending.repeat_last,
                    send_custom        : pending.send_custom,
                }}
                onPauseAndListen   = {actions.pauseAndListen  }
                onResumeAndRespond = {actions.resumeAndRespond}
                onRepeatLast       = {actions.repeatLast      }
                onSendCustom       = {actions.sendCustom      }
                suggestedDraft     = {null                    }
            />

            {/* Recording Toggle, and the chat type's shared features (when it has any) */}
            <div className="flex flex-col gap-4">
                <RecordingControlGroup
                    connected        = {connected}
                    recordingEnabled = {controlState.recording_enabled}
                    pending          = {pending.set_recording}
                    onToggleRecording= {actions.toggleRecording}
                />
                {(Object.keys(controlState.features).length > 0) ? (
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
                ) : null}
            </div>

        </div>
    );
}
