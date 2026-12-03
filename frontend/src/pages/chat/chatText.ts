/* The chat stage's own words, in each language a study session can run in.
--------------------------------------------------------------------------------
`@frontend/src/pages/chat/chatText`

What the avatar says, and what is written on a task's card or map, comes from
the backend in the chat's language. These are the words the page adds around
them: the controls, the caption, and the headings and notes on each task's
panel. The pieces of the stage read them with `useChatText`.

The chat page itself is English: nothing hands it another language, so every
piece gets the English table. A study account's page hands the stage the
language the rest of that page is in (`ChatTextContext`, `chatText`), so
everything on the participant's screen is in one language.

German and Greek address the participant formally (Sie, εσείς), as the avatar
does when it speaks. The words for the map's start, finish, route, and
landmarks are the ones the avatar's own lines use
(`backend/chat_app/websocket/harnesses/map_task/prompts.py`).

NOTE: The German and Greek were written alongside the code, not by a native
      speaker. A native speaker should check them before participants see
      them.

*/
import { createContext, useContext } from "react";

// From this project
import type { ContentLanguage                } from "@/api";
import type { CombinedMapWords               } from "@/components/map_task/CombinedMap";
import      { COMBINED_MAP_PARTICIPANT_WORDS } from "@/components/map_task/CombinedMap";
import type { MapWords                       } from "@/components/map_task/MapTaskMap";
import      { MAP_WORDS_EN                   } from "@/components/map_task/MapTaskMap";

// Everything the chat stage says, in one language
export type ChatText = {
    // The controls: the status, the mark while the audio is kept, and the buttons
    ready     : string;   // The status before the chat starts
    listening : string;   // The status while the microphone is on
    paused    : string;   // The status while the chat is paused
    ending    : string;   // The status once the chat is ending
    recording : string;   // Beside the status while the chat's audio is being kept
    start     : string;   // The button that starts the chat
    resume    : string;   // The same button after a pause
    pause     : string;   // The button that pauses the chat
    end       : string;   // The button that asks to end it

    // The caption under the avatar
    youSaid  : (heard: string) => string;   // The participant's last words, quoted
    thinking : string;                      // For screen readers, while a reply is coming
    idle     : string;                      // Before the avatar's first reply
    quoted   : (words: string) => string;   // Someone's words in the language's quotation marks

    // A task's panel
    cardComing : string;   // Before a planning chat's card arrives
    mapComing  : string;   // Before a Map Task's map arrives
    notDecided : string;   // A card's line with nothing agreed yet (for screen readers)

    // The Map Task: the participant's map while the chat runs, and both maps as one once it is over
    map       : {kicker: string; title: string; help: string; label: string; shading: string; words: MapWords};
    mapReveal : {kicker: string; title: string; help: string; words: CombinedMapWords};

    // The avatar's planning card, once a planning chat is over
    planningReveal : {
        kicker       : string;                      // The small line over the heading
        title        : string;                      // The heading
        told         : (brief: string) => string;   // What the avatar was told, quoted
        only         : string;                      // Over the avatar's own constraints
        mentioned    : string;                      // Under a constraint it brought up
        notMentioned : string;                      // Under one it never brought up
    };

    // The threads a speech elicitation chat followed, once it is over
    threads : {kicker: string; title: string; help: string; followUps: (count: number) => string};
};


// --------------------------------------------------------------------------------
// English
// --------------------------------------------------------------------------------
const CHAT_TEXT_EN: ChatText = {
    ready     : "Ready to start",
    listening : "Listening",
    paused    : "Paused",
    ending    : "Ending the chat…",
    recording : "Recording",
    start     : "Start",
    resume    : "Resume",
    pause     : "Pause",
    end       : "End chat",

    youSaid  : (heard: string): string => `You said: “${heard}”`,
    thinking : "The avatar is thinking",
    idle     : "Press Start when you're ready.",
    quoted   : (words: string): string => `“${words}”`,

    cardComing : "Your card appears here when the chat starts.",
    mapComing  : "Your map appears here when the chat starts.",
    notDecided : "Not decided yet",

    map : {
        kicker  : "Your map",
        title   : "Describe the route",
        help    : "Guide the avatar along your red route, from the start to the finish. Its map is a little different from yours, so some landmarks may be missing or in another place.",
        label   : "Your map, with the route from the start to the finish",
        shading : "Shaded areas show how much space each landmark covers.",
        words   : MAP_WORDS_EN,
    },
    mapReveal : {
        kicker : "Both maps",
        title  : "Where the avatar went",
        help   : "Here is your map again, with the path the avatar took on its own map drawn over it. Rings mark the landmarks your two maps didn't share.",
        words  : COMBINED_MAP_PARTICIPANT_WORDS,
    },

    planningReveal : {
        kicker       : "The avatar's card",
        title        : "What the avatar knew",
        told         : (brief: string): string => `It was told: “${brief}”`,
        only         : "Only the avatar knew these:",
        mentioned    : "It told you this",
        notMentioned : "It never mentioned this",
    },

    threads : {
        kicker    : "The conversation",
        title     : "What you talked about",
        help      : "Each of these questions started something new to talk about.",
        followUps : (count: number): string => (count === 0) ? "No follow-up questions" : (count === 1) ? "1 follow-up question" : `${count} follow-up questions`,
    },
};


// --------------------------------------------------------------------------------
// German
// --------------------------------------------------------------------------------
// The words drawn on the map itself
const MAP_WORDS_DE: MapWords = {start: "Start", finish: "Ziel", extent: (name: string): string => `${name}: Die schattierte Fläche zeigt die Ausdehnung`};

const CHAT_TEXT_DE: ChatText = {
    ready     : "Bereit zum Start",
    listening : "Hört zu",
    paused    : "Pausiert",
    ending    : "Das Gespräch wird beendet …",
    recording : "Aufnahme läuft",
    start     : "Start",
    resume    : "Fortsetzen",
    pause     : "Pause",
    end       : "Gespräch beenden",

    youSaid  : (heard: string): string => `Sie sagten: „${heard}“`,
    thinking : "Der Avatar denkt nach",
    idle     : "Drücken Sie auf „Start“, wenn Sie bereit sind.",
    quoted   : (words: string): string => `„${words}“`,

    cardComing : "Ihre Karte erscheint hier, sobald das Gespräch beginnt.",
    mapComing  : "Ihre Karte erscheint hier, sobald das Gespräch beginnt.",
    notDecided : "Noch nicht entschieden",

    map : {
        kicker  : "Ihre Karte",
        title   : "Beschreiben Sie die Route",
        help    : "Führen Sie den Avatar entlang Ihrer roten Route, vom Start bis zum Ziel. Seine Karte unterscheidet sich ein wenig von Ihrer, deshalb können einige Orientierungspunkte fehlen oder an einer anderen Stelle liegen.",
        label   : "Ihre Karte mit der Route vom Start bis zum Ziel",
        shading : "Schattierte Flächen zeigen, wie viel Platz jeder Orientierungspunkt einnimmt.",
        words   : MAP_WORDS_DE,
    },
    mapReveal : {
        kicker : "Beide Karten",
        title  : "Wohin der Avatar gegangen ist",
        help   : "Hier ist noch einmal Ihre Karte. Darüber ist der Weg eingezeichnet, den der Avatar auf seiner eigenen Karte genommen hat. Ringe markieren die Orientierungspunkte, die auf Ihren beiden Karten nicht übereinstimmten.",
        words  : {
            label        : "Ihre Karte mit dem eingezeichneten Weg des Avatars",
            route        : "Ihre Route",
            path         : "Der Weg des Avatars",
            onlyGiver    : "Nur auf Ihrer Karte",
            onlyFollower : "Nur auf der Karte des Avatars",
            paired       : "Ein Orientierungspunkt mit Ringen in beiden Farben liegt auf den beiden Karten an verschiedenen Stellen oder heißt dort anders.",
            map          : MAP_WORDS_DE,
        },
    },

    planningReveal : {
        kicker       : "Die Karte des Avatars",
        title        : "Was der Avatar wusste",
        told         : (brief: string): string => `Ihm wurde gesagt: „${brief}“`,
        only         : "Nur der Avatar wusste Folgendes:",
        mentioned    : "Das hat er Ihnen gesagt",
        notMentioned : "Das hat er nie erwähnt",
    },

    threads : {
        kicker    : "Das Gespräch",
        title     : "Worüber Sie gesprochen haben",
        help      : "Mit jeder dieser Fragen begann ein neues Gesprächsthema.",
        followUps : (count: number): string => (count === 0) ? "Keine Nachfragen" : (count === 1) ? "1 Nachfrage" : `${count} Nachfragen`,
    },
};


// --------------------------------------------------------------------------------
// Greek
// --------------------------------------------------------------------------------
// The words drawn on the map itself
const MAP_WORDS_EL: MapWords = {start: "Αφετηρία", finish: "Τερματισμός", extent: (name: string): string => `${name}: η σκιασμένη περιοχή δείχνει πόσο χώρο καταλαμβάνει`};

const CHAT_TEXT_EL: ChatText = {
    ready     : "Έτοιμο για έναρξη",
    listening : "Ακούει",
    paused    : "Σε παύση",
    ending    : "Η συνομιλία τερματίζεται…",
    recording : "Γίνεται ηχογράφηση",
    start     : "Έναρξη",
    resume    : "Συνέχιση",
    pause     : "Παύση",
    end       : "Τερματισμός συνομιλίας",

    youSaid  : (heard: string): string => `Είπατε: «${heard}»`,
    thinking : "Το άβαταρ σκέφτεται",
    idle     : "Πατήστε «Έναρξη» όταν είστε έτοιμοι.",
    quoted   : (words: string): string => `«${words}»`,

    cardComing : "Η κάρτα σας θα εμφανιστεί εδώ όταν ξεκινήσει η συνομιλία.",
    mapComing  : "Ο χάρτης σας θα εμφανιστεί εδώ όταν ξεκινήσει η συνομιλία.",
    notDecided : "Δεν έχει αποφασιστεί ακόμη",

    map : {
        kicker  : "Ο χάρτης σας",
        title   : "Περιγράψτε τη διαδρομή",
        help    : "Καθοδηγήστε το άβαταρ κατά μήκος της κόκκινης διαδρομής σας, από την αφετηρία μέχρι τον τερματισμό. Ο χάρτης του διαφέρει λίγο από τον δικό σας, οπότε κάποια σημεία μπορεί να λείπουν ή να βρίσκονται αλλού.",
        label   : "Ο χάρτης σας, με τη διαδρομή από την αφετηρία μέχρι τον τερματισμό",
        shading : "Οι σκιασμένες περιοχές δείχνουν πόσο χώρο καταλαμβάνει κάθε σημείο.",
        words   : MAP_WORDS_EL,
    },
    mapReveal : {
        kicker : "Και οι δύο χάρτες",
        title  : "Από πού πέρασε το άβαταρ",
        help   : "Εδώ είναι ξανά ο χάρτης σας, και πάνω του η πορεία που ακολούθησε το άβαταρ στον δικό του χάρτη. Οι κύκλοι δείχνουν τα σημεία που δεν ήταν ίδια στους δύο χάρτες σας.",
        words  : {
            label        : "Ο χάρτης σας, με την πορεία του άβαταρ σχεδιασμένη από πάνω",
            route        : "Η διαδρομή σας",
            path         : "Η πορεία του άβαταρ",
            onlyGiver    : "Μόνο στον δικό σας χάρτη",
            onlyFollower : "Μόνο στον χάρτη του άβαταρ",
            paired       : "Ένα σημείο με κύκλους και στα δύο χρώματα βρίσκεται σε άλλη θέση, ή έχει άλλο όνομα, σε κάθε χάρτη.",
            map          : MAP_WORDS_EL,
        },
    },

    planningReveal : {
        kicker       : "Η κάρτα του άβαταρ",
        title        : "Τι γνώριζε το άβαταρ",
        told         : (brief: string): string => `Του είπαν: «${brief}»`,
        only         : "Μόνο το άβαταρ γνώριζε τα εξής:",
        mentioned    : "Σας το είπε",
        notMentioned : "Δεν το ανέφερε ποτέ",
    },

    threads : {
        kicker    : "Η συνομιλία",
        title     : "Για τι μιλήσατε",
        help      : "Καθεμία από αυτές τις ερωτήσεις άνοιξε ένα νέο θέμα συζήτησης.",
        followUps : (count: number): string => (count === 0) ? "Καμία συμπληρωματική ερώτηση" : (count === 1) ? "1 συμπληρωματική ερώτηση" : `${count} συμπληρωματικές ερωτήσεις`,
    },
};


// --------------------------------------------------------------------------------
// Reading the Words
// --------------------------------------------------------------------------------
// Each content language's table
const CHAT_TEXT: Record<ContentLanguage, ChatText> = {en: CHAT_TEXT_EN, de: CHAT_TEXT_DE, el: CHAT_TEXT_EL};

// The words the stage's pieces use: English, unless a page gives the stage another language's
export const ChatTextContext = createContext<ChatText>(CHAT_TEXT_EN);

// The stage's words where a piece of it is drawn
export function useChatText(): ChatText {
    return useContext(ChatTextContext);
}

// The stage's words in a content language
export function chatText(content: ContentLanguage): ChatText {
    return CHAT_TEXT[content];
}
