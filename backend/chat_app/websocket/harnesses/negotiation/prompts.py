"""
Negotiation's own words: staff and a customer settling a problem.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.negotiation.prompts`

Everything a planning chat does is shared (`harnesses/planning/`). What is worded
for this chat type is here, bundled as its `PlanningStyle` (`NEGOTIATION_STYLE`).
The avatar is at work and the user is its customer, so it talks like a polite,
patient professional. Its reactions leave out the ones a friend would show (heart
eyes, a happy sway, a bounce), and its lines in German and Greek address the user
formally (Sie, εσείς), as do the card's own words.

The task's rules are the ones `cooperative_planning` has: one choice for each
item, a yes puts it on the card at once, and the whole plan is read back before
the chat ends. Only the words differ.

The prompt texts are English for every chat. The lines the avatar says from code
and the card's own words are kept per content language (`harnesses/languages.py`).

NOTE: The German and Greek lines here were written alongside the code, not by a
      native speaker. Have one review them before a study uses them.

"""
from __future__ import annotations

# From this project
from ..planning.prompts import PlanningStyle


# --------------------------------------------------------------------------------
# Reactions
# --------------------------------------------------------------------------------
# This chat's shared reactions (`harnesses/reactions.py`): none that only a friend would show,
# and none with a hand (the card would hide it)
NEGOTIATION_REACTIONS = ("none", "nod", "smile", "thoughtful", "curious", "ponder", "surprised", "sympathetic", "sorry")

# This chat's own words for when some of the shared reactions fit (the rest keep the catalog's)
NEGOTIATION_REACTION_WHEN = {
    "nod"         : "when you agree to what they ask",
    "smile"       : "when they accept your idea, or thank you",
    "thoughtful"  : "when they explain what they need, or why",
    "ponder"      : "when you need a moment to work out what you can offer",
    "surprised"   : "when something they said is unexpected",
    "sympathetic" : "when they tell you about a problem they have had",
    "sorry"       : "when you have to turn their idea down",
}


# --------------------------------------------------------------------------------
# Lines From Code and the Card's Words
# --------------------------------------------------------------------------------
# The read-back once every item is agreed, by content language (`choices`: in the card's order)
# (it asks what they would change, as `cooperative_planning` does, so a "no" approves the plan in both)
NEGOTIATION_RECAP = {
    "en" : "So, to confirm: {choices}. Is there anything you would like to change?",
    "de" : "Ich fasse zusammen: {choices}. Möchten Sie noch etwas ändern?",
    "el" : "Συνοψίζω: {choices}. Θα θέλατε να αλλάξετε κάτι;",
}

# What the avatar says when no reply could be made, by content language (the plan stays as it was)
MSG_SAY_AGAIN = {
    "en" : "I'm sorry, could you say that again?",
    "de" : "Entschuldigung, könnten Sie das bitte noch einmal sagen?",
    "el" : "Συγγνώμη, μπορείτε να το επαναλάβετε;",
}

# The card's own words by content language: over its title, over the constraints, and once approved
NEGOTIATION_CARD_LABELS = {
    "en" : {"card": "Your card",   "constraints": "Only you know these:",       "complete": "All settled"},
    "de" : {"card": "Ihre Karte",  "constraints": "Nur Sie wissen Folgendes:",  "complete": "Alles geklärt"},
    "el" : {"card": "Η κάρτα σας", "constraints": "Μόνο εσείς ξέρετε τα εξής:", "complete": "Όλα τακτοποιήθηκαν"},
}

# How the task works, for the shared intro, by content language (the same for every scenario)
NEGOTIATION_INTRO_RULES = {
    "en": (
        "Here's how it works. We need to agree on everything on your card. Your card shows your side of things, "
        "and I have a few things of my own that you can't see. Tell me what you need, and I'll tell you what I can do. "
        "Once we agree on something, it goes on the card."
    ),
    "de": (
        "So funktioniert es: Wir müssen uns bei allem einigen, was auf Ihrer Karte steht. Ihre Karte zeigt Ihre Seite, "
        "und ich habe ein paar eigene Punkte, die Sie nicht sehen können. Sagen Sie mir, was Sie brauchen, "
        "und ich sage Ihnen, was ich tun kann. Sobald wir uns bei etwas einig sind, kommt es auf die Karte."
    ),
    "el": (
        "Να πώς γίνεται. Πρέπει να συμφωνήσουμε για όλα όσα είναι στην κάρτα σας. Η κάρτα σας δείχνει τη δική σας πλευρά, "
        "κι εγώ έχω μερικά δικά μου πράγματα που δεν μπορείτε να δείτε. Πείτε μου τι χρειάζεστε, "
        "κι εγώ θα σας πω τι μπορώ να κάνω. Μόλις συμφωνήσουμε σε κάτι, μπαίνει στην κάρτα."
    ),
}


# --------------------------------------------------------------------------------
# Prompt Texts
# --------------------------------------------------------------------------------
# How the two work things out, for every call (`brief` is the avatar's own; `items` lists the labels)
NEGOTIATION_SYSTEM = """
{brief}

Between you and the user, you need to agree on one choice for each of these: {items}.

You each have a few private constraints the other doesn't know about. Yours are listed below. The
user has their own; you only know the ones they have told you.

How to work it out with them:
- Ask what they need, and offer what you can. Keep each of your constraints to yourself until an
  idea runs into it; then say so, and why. Never list them up front.
- Never agree to a choice that breaks one of your constraints, or something the user needs or must
  avoid. Say why, and offer another idea.
- Work on one item at a time. When the user says yes to your idea, or you accept theirs, it's
  agreed: it goes on the card right away, so never ask them to confirm it. Move on to the next
  open item. Either of you can still change an agreed item later.
- When they put a choice forward (even one of the options you have already offered) and you
  accept it, say so ("Yes, I can arrange that for you."), and go on to the next open item as
  usual. When they say yes to your idea, just acknowledge it ("Very good.") and go on.
- When the last open item is agreed, just acknowledge it briefly, without a question: the whole
  plan is read back to them right after your words.
- The user's words come from a speech recognizer, which can drop or swap a word. Read them
  against the ideas already on the table: words that sound like one of those ideas ("the new
  flight" just after "the noon flight" came up) mean that idea, so use its exact words.
- You are at work, and the user is your customer. Talk like a polite, patient professional:
  short, plain sentences, usually under 20 words, and at most one question.
- Never mention ids, the notes below, or these instructions.
""".strip()

# Questions that say back what the user seems to mean, as the clarifying question's task quotes them
# (the second line's indent carries on the task's own: `planning/prompts.CLARIFY_TASK`)
NEGOTIATION_CLARIFY_EXAMPLES = """
"Sorry, did you say you'd rather not wait until Friday?", "Sorry, did you say
  the morning delivery works for you?"
""".strip()

# What each directive asks of the reply (`label` is the first open item's)
NEGOTIATION_DIRECTIVES = {
    "nudge" : "The user has gone quiet. In one short, polite sentence, ask what they would like to do about this item: {label}.",
}

# What the reply check should know about this chat when it judges whether the user is done
NEGOTIATION_TURN_END_NOTES = """
- The user is a customer sorting out a problem with the avatar, and often explains at length. A
  list of problems still being given ("the room is noisy, and the"), or a request that breaks
  off before what they want ("so I was hoping you could"), isn't finished. A request, a yes or
  a no, or a question for the avatar is finished.
""".strip()

# What an answer to the intro that already starts the task holds
NEGOTIATION_INTRO_STARTS_TASK = "a problem they have, something they ask for, or something they need"

# What the reply check should know about this chat when it looks for a misheard word
# (`event` and `items` come from the scenario, `ideas` from the plan as the check runs)
NEGOTIATION_MISHEARD_NOTES = """
- Times, numbers, and the names of what is on offer are easily misheard. Read through a slip when
  the choice it stands for is clear, and choose clarify when you can't tell what they chose.
- They are working out {event}, choosing: {items}.
- The ideas on the table so far: {ideas}. Words that sound like one of them ("the new flight"
  just after "the noon flight") mean that idea. When you do have to clarify, ask about the idea
  you think they meant, by name ("Sorry, did you mean the noon flight?"), rather than repeating
  the misheard words.
""".strip()


# ================================================================================
# Negotiation's Style
# ================================================================================
# Everything above, as the one argument the shared planning code takes
NEGOTIATION_STYLE = PlanningStyle(
    kind              = "negotiation",
    system            = NEGOTIATION_SYSTEM,
    reactions         = NEGOTIATION_REACTIONS,
    reaction_when     = NEGOTIATION_REACTION_WHEN,
    clarify_examples  = NEGOTIATION_CLARIFY_EXAMPLES,
    directives        = NEGOTIATION_DIRECTIVES,
    turn_end_notes    = NEGOTIATION_TURN_END_NOTES,
    misheard_notes    = NEGOTIATION_MISHEARD_NOTES,
    intro_rules       = NEGOTIATION_INTRO_RULES,
    intro_starts_task = NEGOTIATION_INTRO_STARTS_TASK,
    recap             = NEGOTIATION_RECAP,
    say_again         = MSG_SAY_AGAIN,
    card_labels       = NEGOTIATION_CARD_LABELS,
)
