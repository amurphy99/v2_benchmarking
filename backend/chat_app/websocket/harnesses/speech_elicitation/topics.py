"""
The opening questions a speech elicitation chat can start from, and where to take them.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.speech_elicitation.topics`

Each variant is one topic: a light question with no right answer, which the
avatar opens the chat with, and a few fresh angles for when a thread runs dry.
The angles go in the reply prompt (`prompts.py`); the avatar picks among them.

The opening is spoken, so each topic has one in every content language the chat
type runs in (`harnesses/languages.py`), addressing the user formally in German
and Greek. Only the reply prompt reads the angles, so they stay in English.

"""
from __future__  import annotations
from dataclasses import dataclass


# One topic in one language: the question that opens the chat, and directions to take it in
@dataclass(frozen=True, slots=True)
class Topic:
    opening : str              # The avatar's first words, ending with the question
    angles  : tuple[str, ...]  # Fresh directions, worded to follow "ask about"


# Each topic's fresh angles, by the `variant` that picks it (the first is the default)
ELICITATION_ANGLES = {
    "pet_person": (
        "a pet or a plant they grew up with",
        "which of the three is the most work to look after",
        "what the choice says about a person",
        "the funniest thing a pet of theirs has ever done",
        "what it would take to make them switch sides",
        "the best and the worst pet names they have heard",
    ),
    "mountains_or_beaches": (
        "the best trip to either one they have ever taken",
        "what they actually do all day once they are there",
        "the food that goes with each",
        "a trip to one of them that went wrong",
        "who they would bring along, and who they would leave at home",
        "whether their answer has changed since they were young",
    ),
    "retirement_spot": (
        "the weather they could and couldn't live with",
        "the places they have lived, and which felt most like home",
        "what an ordinary day there would look like",
        "whether they would rather be near family or near something to do",
        "the one thing a place must have for them to move there",
        "a place they visited once and never wanted to leave",
    ),
}

# Each topic's opening, by content language and then by variant
# (the German and Greek retirement question names four compass regions, in place of the US coasts)
ELICITATION_OPENINGS = {
    "en": {
        "pet_person"           : "Hi! I've got a fun one for us today. Are you a cat person, a dog person, or a plant person?",
        "mountains_or_beaches" : "Hi! I've got a fun one for us today. If you had to pick one for a vacation, would it be the mountains or the beach?",
        "retirement_spot"      : "Hi! I've got a fun one for us today. If you could retire anywhere in the country, would you pick the east coast, the west coast, the north, or the south?",
    },
    "de": {
        "pet_person"           : "Hallo! Ich habe heute eine lustige Frage für uns. Sind Sie eher ein Katzenmensch, ein Hundemensch oder ein Pflanzenmensch?",
        "mountains_or_beaches" : "Hallo! Ich habe heute eine lustige Frage für uns. Wenn Sie sich für einen Urlaub entscheiden müssten, wären es die Berge oder der Strand?",
        "retirement_spot"      : "Hallo! Ich habe heute eine lustige Frage für uns. Wenn Sie Ihren Ruhestand irgendwo im Land verbringen könnten, würden Sie sich für den Norden, den Süden, den Osten oder den Westen entscheiden?",
    },
    "el": {
        "pet_person"           : "Γεια σας! Έχω μια διασκεδαστική ερώτηση για σήμερα. Τι προτιμάτε περισσότερο: τις γάτες, τους σκύλους ή τα φυτά;",
        "mountains_or_beaches" : "Γεια σας! Έχω μια διασκεδαστική ερώτηση για σήμερα. Αν έπρεπε να διαλέξετε ένα από τα δύο για διακοπές, θα ήταν το βουνό ή η θάλασσα;",
        "retirement_spot"      : "Γεια σας! Έχω μια διασκεδαστική ερώτηση για σήμερα. Αν μπορούσατε να περάσετε τα χρόνια της σύνταξής σας οπουδήποτε στη χώρα, θα διαλέγατε τον βορρά, τον νότο, την ανατολή ή τη δύση;",
    },
}

# Every topic, by content language and then by variant
ELICITATION_TOPICS = {
    content: {variant: Topic(opening=opening, angles=ELICITATION_ANGLES[variant]) for variant, opening in openings.items()}
    for content, openings in ELICITATION_OPENINGS.items()
}

# Topics a client can pick with `variant`
ELICITATION_VARIANTS = tuple(ELICITATION_ANGLES)
