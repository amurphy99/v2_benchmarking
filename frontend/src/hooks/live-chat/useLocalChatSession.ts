import { useState } from "react";

// From this project
import { toIsoTs  } from "../chat-listener/data_utils/transforms";
import { ChatRole } from "@/api";

// --------------------------------------------------------------------------------
// Models for frontend display use only
// --------------------------------------------------------------------------------
export interface LocalChatSession {
    id       : string;                // random UUID until backend assigns
    messages : LocalChatMessage[];
    started  : string; 
};
export interface LocalChatMessage {
    id           : string;
    role         : ChatRole;
    content      : string;
    ts           : string; // ISO string (?)
    start_ts   ? : string | null;
    end_ts     ? : string | null;
    message_id ? : number;   // The saved message's ID (a `reply_cut_off` frame names it)
    source     ? : string;   // "backchannel" for a sign of listening that got no reply
};

// TODO: Figure out what the backend is actually sending for this....
// What the backend sends in the "data" field
export type MessageInput = {
    role       : ChatRole;
    content    : string;
    ts         : unknown; // ISO string (?)
    start_ts ? : unknown; // optional ISO-ish
    end_ts   ? : unknown; // optional ISO-ish
    id       ? : number;  // The saved message's ID
    source   ? : string;  // "backchannel" for a sign of listening that got no reply
};

// ================================================================================
// Handle local storage of chat session data
// ================================================================================
// TODO: I mean we MIGHT want the `toIsoTs()` method from `adminChatTransforms`...?
export function useLocalChatSession () {
    // Initialize a ChatSession
    const makeEmpty = (): LocalChatSession => ({id: crypto.randomUUID(), messages: [], started: new Date().toISOString()});

    // State variable
    const [session, setSession] = useState<LocalChatSession>(makeEmpty());

    // Update the state (old, more "manual" method for doing it)
    const pushMessage = (role: "user" | "assistant", content: string, ts: string = new Date().toISOString()) =>
        setSession((s) => ({...s, messages: [...s.messages, { id: crypto.randomUUID(), ts, role, content }]
    }));

    // --------------------------------------------------------------------------------
    // Handling the ChatListener WebSocket data
    // --------------------------------------------------------------------------------
    const pushMessageObj = ({ role, content, ts, start_ts, end_ts, id, source }: MessageInput) => {
        setSession((s) => ({
            ...s, messages: [...s.messages, { 
                id         : crypto.randomUUID(), 
                role, 
                content, 
                ts         : toIsoTs(ts), 
                start_ts   : (start_ts !== undefined ? toIsoTs(start_ts) : undefined),
                end_ts     : (  end_ts !== undefined ? toIsoTs(  end_ts) : undefined),
                message_id : id,
                source,
            }],
        }));
    };

    // Replace all messages at once (for loading history)
    const setMessages = (messages: MessageInput[]) => {
        setSession((s) => ({
            ...s, messages: messages.map(({ role, content, ts, start_ts, end_ts, id, source }) => ({ 
                id         : crypto.randomUUID(), 
                role, 
                content, 
                ts         : toIsoTs(ts),  
                start_ts   : (start_ts !== undefined ? toIsoTs(start_ts) : undefined),
                end_ts     : (  end_ts !== undefined ? toIsoTs(  end_ts) : undefined),
                message_id : id,
                source,
            })),
        }));
    };

    // A reply whose audio was cut off keeps only the words the user heard (`reply_cut_off`)
    const cutOffMessage = (messageId: number, content: string) => {
        setSession((s) => ({...s, messages: s.messages.map((message: LocalChatMessage) => (message.message_id === messageId) ? {...message, content} : message)}));
    };

    // Clear session
    const reset = () => setSession(makeEmpty());

    return { session, pushMessage, pushMessageObj, setMessages, cutOffMessage, reset };
}
