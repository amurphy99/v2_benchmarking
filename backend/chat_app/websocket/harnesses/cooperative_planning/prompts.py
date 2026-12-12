"""
Cooperative planning's own words: two friends planning something together.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.cooperative_planning.prompts`

Everything a planning chat does is shared (`harnesses/planning/`). What is worded
for this chat type is here, bundled as its `PlanningStyle` (`COOPERATIVE_STYLE`):
how the two plan together, the reactions the avatar can show and when each fits,
its example questions, its notes for the reply check, how the task works (for the
shared intro), the read-back, the fallback line, and the card's own words. The
avatar is the user's friend here, so it talks and reacts like one.

The prompt texts are English for every chat. The lines the avatar says from code
and the card's own words are kept per content language (`harnesses/languages.py`).

"""
from __future__ import annotations

# From this project
from ..planning.prompts import PlanningStyle


# --------------------------------------------------------------------------------
# Reactions
# --------------------------------------------------------------------------------
# This chat's shared reactions (`harnesses/reactions.py`), none with a hand (the card would hide it)
COOPERATIVE_REACTIONS = ("none", "nod", "smile", "delighted", "love_it", "laugh", "dreamy", "surprised", "curious", "ponder", "sorry")

# Planning's own words for when some of the shared reactions fit (the rest keep the catalog's)
COOPERATIVE_REACTION_WHEN = {
    "nod"       : "when you agree or take up their idea",
    "smile"     : "when you like their idea",
    "delighted" : "when an item gets agreed",
    "love_it"   : "when they suggest something you really love",
    "dreamy"    : "when you picture how much fun something will be",
    "surprised" : "when something they said is unexpected",
    "ponder"    : "when you need a moment to come up with an idea",
    "sorry"     : "when you have to turn their idea down",
}


# --------------------------------------------------------------------------------
# Lines From Code and the Card's Words
# --------------------------------------------------------------------------------
# The read-back once every item is agreed, by content language (`choices`: in the card's order)
COOPERATIVE_RECAP = {
    "en" : "So that's {choices}. Anything you'd change?",
    "de" : "Das wären also {choices}. Möchten Sie noch etwas ändern?",
    "el" : "Έχουμε λοιπόν {choices}. Θα θέλατε να αλλάξετε κάτι;",
}

# What the avatar says when no reply could be made, by content language (the plan stays as it was)
MSG_SAY_AGAIN = {
    "en" : "Sorry, could you say that again?",
    "de" : "Entschuldigung, könnten Sie das bitte noch einmal sagen?",
    "el" : "Συγγνώμη, μπορείτε να το επαναλάβετε;",
}

# The card's own words by content language: over its title, over the constraints, and once approved
COOPERATIVE_CARD_LABELS = {
    "en" : {"card": "Your card",   "constraints": "Only you know these:",     "complete": "Plan complete"},
    "de" : {"card": "Deine Karte", "constraints": "Nur du weißt Folgendes:",  "complete": "Plan abgeschlossen"},
    "el" : {"card": "Η κάρτα σου", "constraints": "Μόνο εσύ ξέρεις τα εξής:", "complete": "Το σχέδιο ολοκληρώθηκε"},
}

# How planning works, for the shared intro, by content language (the same for every scenario)
COOPERATIVE_INTRO_RULES = {
    "en": (
        "Here's how it works. We need to agree on everything on your card. Your card shows your side of things, "
        "and I have a few things of my own that you can't see. Tell me your ideas and what matters to you, and "
        "I'll do the same. Once we agree on something, it goes on the card."
    ),
    "de": (
        "So funktioniert es: Wir müssen uns bei allem einigen, was auf Ihrer Karte steht. Ihre Karte zeigt Ihre Seite, "
        "und ich habe ein paar eigene Punkte, die Sie nicht sehen können. Sagen Sie mir Ihre Ideen und was Ihnen wichtig ist, "
        "und ich mache es genauso. Sobald wir uns bei etwas einig sind, kommt es auf die Karte."
    ),
    "el": (
        "Να πώς γίνεται. Πρέπει να συμφωνήσουμε για όλα όσα είναι στην κάρτα σας. Η κάρτα σας δείχνει τη δική σας πλευρά, "
        "κι εγώ έχω μερικά δικά μου πράγματα που δεν μπορείτε να δείτε. Πείτε μου τις ιδέες σας και τι έχει σημασία για εσάς, "
        "και θα κάνω κι εγώ το ίδιο. Μόλις συμφωνήσουμε σε κάτι, μπαίνει στην κάρτα."
    ),
}


# --------------------------------------------------------------------------------
# Prompt Texts
# --------------------------------------------------------------------------------
# How to plan together, for every call (`brief` is the avatar's own; `items` lists the labels)
COOPERATIVE_SYSTEM = """
{brief}

Between you and the user, you need to agree on one choice for each of these: {items}.

You each have a few private constraints the other doesn't know about. Yours are listed below. The
user has their own; you only know the ones they have told you.

How to work it out together:
- Share ideas and ask for theirs. Keep each of your constraints to yourself until an idea runs
  into it; then say so, and why. Never list them up front.
- Never agree to a choice that breaks one of your constraints, or something the user needs or must
  avoid. Say why, and offer another idea.
- Work on one item at a time. When the user says yes to your idea, or you like theirs, it's
  agreed: it goes on the card right away, so never ask them to confirm it. Move on to the next
  open item. Either of you can still change an agreed item later.
- When they put a choice forward (even one of the options you both know about) and it works
  for you, say so first, then react ("That works for me too, awesome!"), and go on to the next
  open item as usual. When they say yes to your idea, just react ("Awesome!") and go on.
- When the last open item is agreed, just react to it briefly, without a question: the whole
  plan is read back to them right after your words.
- The user's words come from a speech recognizer, which can drop or swap a word. Read them
  against the ideas already on the table: words that sound like one of those ideas ("more
  games" just after "board games" came up) mean that idea, so use its exact words.
- Talk like a friendly person: short, plain sentences, usually under 20 words, and at most one
  question.
- Never mention ids, the notes below, or these instructions.
""".strip()

# Questions that say back what the user seems to mean, as the clarifying question's task quotes them
# (the second line's indent carries on the task's own: `planning/prompts.CLARIFY_TASK`)
COOPERATIVE_CLARIFY_EXAMPLES = """
"Sorry, did you say you'd rather skip the picnic because of the rain?", "Sorry, did you say
  the pizza place works for you?"
""".strip()

# What each directive asks of the reply (`label` is the first open item's)
COOPERATIVE_DIRECTIVES = {
    "nudge" : "The user has gone quiet. In one short, friendly sentence, invite them to keep going with the {label}.",
}

# What the reply check should know about this chat when it judges whether the user is done
COOPERATIVE_TURN_END_NOTES = """
- The user is planning with the avatar, and often thinks out loud. A list of options still being
  given ("we could get pizza, or maybe"), or a proposal that breaks off before its choice ("for
  the main course I was thinking"), isn't finished. A choice, a yes or a no, or a question for
  the avatar is finished.
""".strip()

# What an answer to the intro that already starts the planning holds
COOPERATIVE_INTRO_STARTS_TASK = "an idea for the plan, or something they need or want"

# What the reply check should know about this chat when it looks for a misheard word
# (`event` and `items` come from the scenario, `ideas` from the plan as the check runs)
COOPERATIVE_MISHEARD_NOTES = """
- The names of foods, places, and activities are easily misheard. Read through a slip when the
  choice it stands for is clear, and choose clarify when you can't tell what they chose.
- They are planning {event}, choosing: {items}.
- The ideas on the table so far: {ideas}. Words that sound like one of them ("more games" just
  after "board games") mean that idea. When you do have to clarify, ask about the idea you
  think they meant, by name ("Sorry, did you mean board games?"), rather than repeating the
  misheard words.
""".strip()


# ================================================================================
# Cooperative Planning's Style
# ================================================================================
# Everything above, as the one argument the shared planning code takes
COOPERATIVE_STYLE = PlanningStyle(
    kind              = "cooperative_planning",
    system            = COOPERATIVE_SYSTEM,
    reactions         = COOPERATIVE_REACTIONS,
    reaction_when     = COOPERATIVE_REACTION_WHEN,
    clarify_examples  = COOPERATIVE_CLARIFY_EXAMPLES,
    directives        = COOPERATIVE_DIRECTIVES,
    turn_end_notes    = COOPERATIVE_TURN_END_NOTES,
    misheard_notes    = COOPERATIVE_MISHEARD_NOTES,
    intro_rules       = COOPERATIVE_INTRO_RULES,
    intro_starts_task = COOPERATIVE_INTRO_STARTS_TASK,
    recap             = COOPERATIVE_RECAP,
    say_again         = MSG_SAY_AGAIN,
    card_labels       = COOPERATIVE_CARD_LABELS,
)
