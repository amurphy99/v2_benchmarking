/* A study account's page in words: what it says around a session's steps.
--------------------------------------------------------------------------------
`@frontend/src/pages/study/studyText`

A session's questionnaires and text pages arrive in the session's language.
These are the words the page adds around them: what it says while the
participant waits, its buttons, and what it says around a speech task. A speech
task is named plainly for the participant ("Map task"), never by its research
name, and nothing here says which condition a task runs.

There is one table per content language, and the backend says which one the
page speaks (`content_language`): the account's while no session has run on
it, and then its latest session's.

German and Greek address the participant formally (Sie, εσείς). They call the
researcher, and name the buttons, the way the sample text pages do
("Versuchsleitung", „Weiter“, «Συνέχεια»), and a line that names a button uses
that button's own word (Start is the chat stage's, in `pages/chat/chatText`).

NOTE: The German and Greek were written alongside the code, not by a native
      speaker. A native speaker should check them before participants see
      them.

*/
// From this project
import type { ContentLanguage } from "@/api";
import type { EndChatText     } from "@/components/modals/SaveChatModal";

// A screen that is only a message: its heading, and a sentence or two under it
export type StudyMessage = {title: string; body: string};

// Everything the page says, in one language
export type StudyText = {
    // The frame around every screen
    logOut       : string;                                 // The button that signs the account out
    progress     : (part: number, of: number) => string;   // How far along the session is
    untranslated : string;                                 // Over a pilot's page that isn't translated yet, shown in English

    // Screens that are only a message
    loading     : string;         // While the page gets something it needs before it can show a step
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


// --------------------------------------------------------------------------------
// English
// --------------------------------------------------------------------------------
const STUDY_TEXT_EN: StudyText = {
    logOut       : "Log out",
    progress     : (part: number, of: number): string => `Part ${part} of ${of}`,
    untranslated : "This page hasn't been translated yet, so it is shown in English.",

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

    chatNames       : {map_task: "Map task", cooperative_planning: "Planning together", negotiation: "Sorting out a problem", speech_elicitation: "Conversation", unguided: "Conversation"},
    chatName        : "Conversation",
    chatInterrupted : "The last try didn't finish. Press Start when you're ready to try again.",
    chatFinishing   : "Finishing up…",
    chatEnded       : "This conversation is over.",
    chatStopped     : "This conversation stopped before it was finished.",
    tryAgain        : "Try again",
    chatDone        : {title: "This part is done", body: "Press Continue to go on."},
    endChat         : {title: "End this conversation?", body: "You won't be able to come back to it.", no: "No, go back", yes: "Yes, end it", close: "Close"},
};


// --------------------------------------------------------------------------------
// German
// --------------------------------------------------------------------------------
const STUDY_TEXT_DE: StudyText = {
    logOut       : "Abmelden",
    progress     : (part: number, of: number): string => `Teil ${part} von ${of}`,
    untranslated : "Diese Seite ist noch nicht übersetzt und wird deshalb auf Englisch angezeigt.",

    loading     : "Einen Moment bitte …",
    unreachable : "Der Server ist gerade nicht erreichbar. Neuer Versuch …",
    waiting     : {title: "Bitte warten",                  body: "Ihre Sitzung beginnt in Kürze. Die Versuchsleitung startet sie für Sie."},
    gated       : {title: "Bitte warten",                  body: "Die Versuchsleitung gibt Ihnen Bescheid, sobald es weitergeht."},
    finished    : {title: "Vielen Dank!",                  body: "Sie haben die Sitzung abgeschlossen. Bitte geben Sie der Versuchsleitung Bescheid."},
    endedEarly  : {title: "Diese Sitzung wurde beendet",   body: "Vielen Dank für Ihre Teilnahme. Bitte geben Sie der Versuchsleitung Bescheid."},

    goOn    : "Weiter",
    back    : "Zurück",
    next    : "Weiter",
    submit  : "Absenden",
    working : "Einen Moment …",

    moveFailed    : "Das hat nicht funktioniert. Bitte versuchen Sie es noch einmal.",
    answersNeeded : "Bitte prüfen Sie die markierten Fragen.",
    answersFinal  : "Nach dem Absenden können Sie Ihre Antworten nicht mehr ändern.",
    page          : (page: number, of: number): string => `Seite ${page} von ${of}`,

    chatNames       : {map_task: "Kartenaufgabe", cooperative_planning: "Gemeinsam planen", negotiation: "Ein Problem klären", speech_elicitation: "Gespräch", unguided: "Gespräch"},
    chatName        : "Gespräch",
    chatInterrupted : "Der letzte Versuch wurde nicht beendet. Drücken Sie auf „Start“, wenn Sie es noch einmal versuchen möchten.",
    chatFinishing   : "Wird abgeschlossen …",
    chatEnded       : "Dieses Gespräch ist beendet.",
    chatStopped     : "Dieses Gespräch wurde vorzeitig abgebrochen.",
    tryAgain        : "Noch einmal versuchen",
    chatDone        : {title: "Dieser Teil ist abgeschlossen", body: "Drücken Sie auf „Weiter“, um fortzufahren."},
    endChat         : {title: "Dieses Gespräch beenden?", body: "Sie können danach nicht mehr zu diesem Gespräch zurückkehren.", no: "Nein, zurück", yes: "Ja, beenden", close: "Schließen"},
};


// --------------------------------------------------------------------------------
// Greek
// --------------------------------------------------------------------------------
const STUDY_TEXT_EL: StudyText = {
    logOut       : "Αποσύνδεση",
    progress     : (part: number, of: number): string => `Μέρος ${part} από ${of}`,
    untranslated : "Αυτή η σελίδα δεν έχει μεταφραστεί ακόμη, γι' αυτό εμφανίζεται στα αγγλικά.",

    loading     : "Μια στιγμή, παρακαλώ…",
    unreachable : "Δεν υπάρχει σύνδεση με τον διακομιστή αυτή τη στιγμή. Γίνεται νέα προσπάθεια…",
    waiting     : {title: "Παρακαλούμε περιμένετε",   body: "Η συνεδρία σας θα ξεκινήσει σύντομα. Θα την ξεκινήσει ο ερευνητής ή η ερευνήτρια."},
    gated       : {title: "Παρακαλούμε περιμένετε",   body: "Ο ερευνητής ή η ερευνήτρια θα σας ενημερώσει πότε να συνεχίσετε."},
    finished    : {title: "Σας ευχαριστούμε!",        body: "Ολοκληρώσατε τη συνεδρία. Παρακαλούμε ενημερώστε τον ερευνητή ή την ερευνήτρια."},
    endedEarly  : {title: "Η συνεδρία αυτή έληξε",    body: "Σας ευχαριστούμε για τη συμμετοχή σας. Παρακαλούμε ενημερώστε τον ερευνητή ή την ερευνήτρια."},

    goOn    : "Συνέχεια",
    back    : "Πίσω",
    next    : "Επόμενο",
    submit  : "Υποβολή",
    working : "Μια στιγμή…",

    moveFailed    : "Η ενέργεια δεν ολοκληρώθηκε. Παρακαλούμε δοκιμάστε ξανά.",
    answersNeeded : "Παρακαλούμε ελέγξτε τις επισημασμένες ερωτήσεις.",
    answersFinal  : "Μετά την υποβολή δεν μπορείτε να αλλάξετε τις απαντήσεις σας.",
    page          : (page: number, of: number): string => `Σελίδα ${page} από ${of}`,

    chatNames       : {map_task: "Άσκηση με χάρτες", cooperative_planning: "Σχεδιάζουμε μαζί", negotiation: "Λύνουμε ένα πρόβλημα", speech_elicitation: "Συνομιλία", unguided: "Συνομιλία"},
    chatName        : "Συνομιλία",
    chatInterrupted : "Η προηγούμενη προσπάθεια δεν ολοκληρώθηκε. Πατήστε «Έναρξη» όταν είστε έτοιμοι να δοκιμάσετε ξανά.",
    chatFinishing   : "Ολοκληρώνεται…",
    chatEnded       : "Η συνομιλία αυτή ολοκληρώθηκε.",
    chatStopped     : "Η συνομιλία αυτή διακόπηκε πριν ολοκληρωθεί.",
    tryAgain        : "Δοκιμάστε ξανά",
    chatDone        : {title: "Αυτό το μέρος ολοκληρώθηκε", body: "Πατήστε «Συνέχεια» για να προχωρήσετε."},
    endChat         : {title: "Να τερματιστεί η συνομιλία;", body: "Δεν θα μπορείτε να επιστρέψετε σε αυτήν.", no: "Όχι, πίσω", yes: "Ναι, τερματισμός", close: "Κλείσιμο"},
};


// --------------------------------------------------------------------------------
// Reading the Words
// --------------------------------------------------------------------------------
// Each content language's table
const STUDY_TEXT: Record<ContentLanguage, StudyText> = {en: STUDY_TEXT_EN, de: STUDY_TEXT_DE, el: STUDY_TEXT_EL};

// The page's words in a content language
export function studyText(content: ContentLanguage): StudyText {
    return STUDY_TEXT[content];
}

// What a chat type is called for the participant
export function chatName(text: StudyText, chatType: string): string {
    return (chatType in text.chatNames) ? text.chatNames[chatType] : text.chatName;
}
