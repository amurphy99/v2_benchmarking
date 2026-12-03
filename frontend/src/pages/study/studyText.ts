/* A study account's page in words: what it says around a session's steps.
--------------------------------------------------------------------------------
`@frontend/src/pages/study/studyText`

A session's questionnaires and text pages arrive in the session's language.
These are the words the page adds around them: what it says while the
participant waits, its buttons, and what it says around a speech task. A speech
task is named plainly for the participant ("Map task"), never by its research
name, and nothing here says which condition a task runs.

TODO: German and Greek tables, picked by the session's language. Every session
      gets the English one for now.

*/
// From this project
import type { EndChatText } from "@/components/modals/SaveChatModal";

// A screen that is only a message: its heading, and a sentence or two under it
export type StudyMessage = {title: string; body: string};

// Everything the page says, in one language
export type StudyText = {
    // The frame around every screen
    logOut   : string;                                 // The button that signs the account out
    progress : (part: number, of: number) => string;   // How far along the session is

    // Screens that are only a message
    loading     : string;         // Before the first answer to "what to show" arrives
    unreachable : string;         // The backend can't be reached (the page keeps trying)
    waiting     : StudyMessage;   // No session has started on the account yet
    gated       : StudyMessage;   // The step waits for the researcher's release
    finished    : StudyMessage;   // The participant reached the end of the session
    endedEarly  : StudyMessage;   // A researcher ended the session before its last step

    // Buttons
    goOn    : string;   // Continue from a text page, or from a speech task that is over
    back    : string;   // A questionnaire's page before this one
    next    : string;   // A questionnaire's page after this one
    submit  : string;   // Hand in a questionnaire's answers
    working : string;   // On a button while its request is on its way

    // What is said when something needs the participant's attention
    moveFailed    : string;                                 // Continue or Submit didn't go through
    answersNeeded : string;                                 // Some questions on the page are marked: unanswered, or refused
    answersFinal  : string;                                 // Beside Submit: answers can't be changed afterwards
    page          : (page: number, of: number) => string;   // Which page of a questionnaire this is

    // A speech task
    chatNames       : Record<string, string>;   // Each chat type's plain name, by its backend name
    chatName        : string;                   // A chat type with no name here
    chatInterrupted : string;                   // Before Start, when the last try didn't finish
    chatFinishing   : string;                   // The chat just closed, and the page is asking where the step stands
    chatEnded       : string;                   // The chat is over, and Continue is next
    chatStopped     : string;                   // The chat stopped before it was finished, and it can be tried again
    tryAgain        : string;                   // The button that starts the task over
    chatDone        : StudyMessage;             // The page was reloaded after the chat ended: only Continue is left
    endChat         : EndChatText;              // The question before the participant ends a chat
};

// English
const STUDY_TEXT_EN: StudyText = {
    logOut   : "Log out",
    progress : (part: number, of: number): string => `Part ${part} of ${of}`,

    loading     : "Getting things ready…",
    unreachable : "We can't reach the server right now. Trying again…",
    waiting     : {title: "Please wait",              body: "Your session will begin shortly. The researcher will start it for you."},
    gated       : {title: "Please wait",              body: "The researcher will let you know when to go on."},
    finished    : {title: "Thank you!",               body: "You have finished the session. Please let the researcher know."},
    endedEarly  : {title: "This session has ended",   body: "Thank you for taking part. Please let the researcher know."},

    goOn    : "Continue",
    back    : "Back",
    next    : "Next",
    submit  : "Submit",
    working : "One moment…",

    moveFailed    : "That didn't go through. Please try again.",
    answersNeeded : "Please check the highlighted questions.",
    answersFinal  : "You can't change your answers after you submit them.",
    page          : (page: number, of: number): string => `Page ${page} of ${of}`,

    chatNames       : {map_task: "Map task", cooperative_planning: "Planning together", speech_elicitation: "Conversation", unguided: "Conversation"},
    chatName        : "Conversation",
    chatInterrupted : "The last try didn't finish. Press Start when you're ready to try again.",
    chatFinishing   : "Finishing up…",
    chatEnded       : "This conversation is over.",
    chatStopped     : "This conversation stopped before it was finished.",
    tryAgain        : "Try again",
    chatDone        : {title: "This part is done", body: "Press Continue to go on."},
    endChat         : {title: "End this conversation?", body: "You won't be able to come back to it.", no: "No, go back", yes: "Yes, end it"},
};


// The page's words for a session (`language` is its BCP-47 tag, null when no session is running)
export function studyText(_language: string | null): StudyText {
    return STUDY_TEXT_EN;
}

// What a chat type is called for the participant
export function chatName(text: StudyText, chatType: string): string {
    return (chatType in text.chatNames) ? text.chatNames[chatType] : text.chatName;
}
