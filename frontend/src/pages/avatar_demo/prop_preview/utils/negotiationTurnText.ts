/* The prop preview page's words for the Negotiation turns, with each prop.
--------------------------------------------------------------------------------
`@frontend/src/pages/avatar_demo/prop_preview/utils/negotiationTurnText`

A Negotiation chat's turns are the same with either of the Robot's own props
(`negotiationTurns` builds their frames). What differs is what the prop does in
them, so the page's words for a turn depend on the prop: the heading and the
line above the turns, the caption while one runs, and what each turn shows,
under its button.

*/
// The Robot's own props a Negotiation chat can work at
export type NegotiationPropName = "laptop" | "hologram";


// --------------------------------------------------------------------------------
// Text Types
// --------------------------------------------------------------------------------
// What the caption says the avatar is doing, at the moments that differ from one prop to the other
export type NegotiationDoing = {
    think      : string;   // As it turns to the prop to work out a reply
    enter      : string;   // As the reply's text arrives for an item just agreed
    slow       : string;   // Partway through a slow reply's wait
    goesOn     : string;   // As the user goes on, which cancels the reply
    held       : string;   // While a reply is held
    heldOut    : string;   // ...and as it goes out after the hold
    none       : string;   // While the reply is checked, with no prop
    shown      : string;   // ...and with the prop only shown
    shownThink : string;   // As the check answers, with the prop only shown ("" when nothing changes then)
};

// What each turn shows with a prop, by the turn
export type NegotiationBlurbs = {lookUp: string; enter: string; limit: string; slow: string; goesOn: string; held: string; explain: string; none: string; shown: string};

// One prop's words
export type NegotiationTurnText = {
    heading : string;              // Above its turns
    about   : string;              // What the prop is to the avatar, under the heading
    doing   : NegotiationDoing;    // The captions
    blurbs  : NegotiationBlurbs;   // What each turn shows
};


// --------------------------------------------------------------------------------
// Each Prop's Words
// --------------------------------------------------------------------------------
// The heading and the line under it, the captions, and what each turn shows, for each prop
export const NEGOTIATION_TURN_TEXT: Record<NegotiationPropName, NegotiationTurnText> = {
    laptop : {
        heading : "Laptop: turns of a Negotiation chat",
        about   : "The laptop is the prop a Negotiation chat uses. It stays beside the avatar through the chat, with its lid half shut between turns.",
        doing   : {
            think      : "the lid opens as it turns to the laptop, and it types",
            enter      : "an item was agreed: it types it in as it speaks",
            slow       : "still waiting: it types on, with pauses to read",
            goesOn     : "the user goes on: the lid goes back to half at once",
            held       : "the reply is held: a nod, and the lid stays half shut",
            heldOut    : "they stayed quiet: now the lid opens",
            none       : "no laptop",
            shown      : "the laptop stays open, and it never turns to it",
            shownThink : "",
        },
        blurbs  : {
            lookUp  : "The turn most replies get. Its eyes stay on the user for 0.6 s while the reply is checked, then the lid opens as it turns to the laptop, and it types. The reply's text is ready 0.3 s later. As its voice starts it turns back to the user, and the lid goes back to half 1.6 s in.",
            enter   : "The exchange settled an item. The wait is the same as any reply's. As its voice starts it is still at the laptop, typing the choice in, and nods, then looks up with a smile 1.3 s in. The lid goes back to half 2 s in.",
            limit   : "The reply brings up one of the avatar's limits. It keeps reading the laptop for the first 0.9 s of the reply, then looks up with a sorry look. The lid goes back to half 1.6 s in, as before.",
            slow    : "The reply's text takes 6 s. It stays at the laptop the whole time, typing in bursts with pauses to read, and turns back to the user as its voice starts.",
            goesOn  : "The user starts talking again while the avatar is at its laptop, which cancels the reply: the lid goes back to half at once and its eyes are back on them. No reply comes.",
            held    : "The reply check finds the user mid-thought, so the reply is held: back to listening with a nod and two soft pulses, and the lid stays half shut. The user stays quiet, so after 2 s the reply goes out, and the lid opens for the wait that is left.",
            explain : "The intro's \"how it works\" line: the lid opens 0.7 s in, as it says it has things of its own that the user can't see, with one look at the laptop, and goes back to half as the line ends. (A real line is longer, and would time this to the sentence that says it.)",
            none    : "The prop set to None, in a chat without cues: there is no laptop, and only the avatar's conversation state changes.",
            shown   : "The prop set to Shown, in a chat without cues: the laptop is out and open through the whole chat, and nothing moves it or looks at it. Only the avatar's conversation state changes.",
        },
    },
    hologram : {
        heading : "Hologram screens: turns of a Negotiation chat",
        about   : "The right screen is what the avatar can offer, and the left one is the customer's booking. A Negotiation chat uses the laptop, and the screens are kept as the other choice.",
        doing   : {
            think      : "the right screen opens as it turns to it",
            enter      : "an item was agreed: it enters it as it speaks",
            slow       : "still waiting: the left screen opens too",
            goesOn     : "the user goes on: the screen closes at once",
            held       : "the reply is held: a nod, and no screen",
            heldOut    : "they stayed quiet: now the screen opens",
            none       : "no screen comes out",
            shown      : "eyes on the user while the reply is checked",
            shownThink : "the screen opens, and it doesn't turn to it",
        },
        blurbs  : {
            lookUp  : "The turn most replies get. Its eyes stay on the user for 0.6 s while the reply is checked, then the right screen opens as it turns to it. The reply's text is ready 0.3 s later. As its voice starts it turns back to the user, and the screen closes 1.6 s in.",
            enter   : "The exchange settled an item. The wait is the same as any reply's. As its voice starts, the left screen opens and it turns there and nods, as if entering the choice, then looks up with a smile 1.3 s in. The screens close 2 s in.",
            limit   : "The reply brings up one of the avatar's limits. It keeps reading the right screen for the first 0.9 s of the reply, then looks up with a sorry look. The screen closes 1.6 s in, as before.",
            slow    : "The reply's text takes 6 s. After 2.7 s on the right screen the left one opens too and it turns to it, then back to the right one. The reply's plan drops the turns still waiting.",
            goesOn  : "The user starts talking again while the avatar is at its screen, which cancels the reply: the screen closes at once and its eyes are back on them. No reply comes.",
            held    : "The reply check finds the user mid-thought, so the reply is held: back to listening with a nod and two soft pulses, and no screen opens. The user stays quiet, so after 2 s the reply goes out, and the screen opens for the wait that is left.",
            explain : "The intro's \"how it works\" line: both screens open 0.7 s in, as it says it has things of its own that the user can't see, with one look at them, and they close as the line ends. (A real line is longer, and would time this to the sentence that says it.)",
            none    : "The prop set to None, in a chat without cues: no screen comes out, and only the avatar's conversation state changes.",
            shown   : "The prop set to Shown, in a chat without cues: the right screen still opens while the avatar thinks and closes 1.6 s into its reply, as in every other turn, but the avatar never turns to it.",
        },
    },
};
