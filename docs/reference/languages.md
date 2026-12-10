# Languages

What works in each language a chat can run in, and which content has been translated.\
**Last updated:** 2026-12-09

A chat runs in one language from start to finish. Each participant's language (`Profile.language`) is set from the **Language** dropdown on the admin **Participants** page.

<img src="../images/accounts/participant-settings.webp" width="452" alt="The Language and Avatar dropdowns on a participant's card, opened with Edit on the Participants page">
<br><br>


> **[Translations Pending Review](#translated-content):**\
> **All German and Greek text currently in the repository was translated by AI**, and has not been reviewed by a native speaker. The only human-translated content so far are the participant cards for `dinner_party`, `day_trip`, and `birthday_party` variants of the cooperative speech task.



## Status by Language

| | English (US, UK) | German | Greek |
|---|:---:|:---:|:---:|
| **Speech-to-text** | ✅<br>v1 `latest_long`<br>(`STT_LONG_API = "v1"`) | ⚠️<br>Same v1 model as English, but not yet tested live on v1 | ✅<br>v1 `default`. No punctuation, and it ends utterances more slowly (1.6–2.5 s) |
| **Text-to-speech** | ✅<br>Chirp 3 HD "Achernar" | ✅<br>Same voice | ✅<br>Same voice |
| **LLM replies** | ✅ | ✅<br>English prompts plus German rules, formal *Sie* | ✅<br>English prompts plus Greek rules, formal *εσείς* |
| **Speech Tasks**<br> (planning, Map Task, speech elicitation) | ✅ | ✅ | ✅ |
| **Other chat types**<br> (active listening, unguided, activity) | ✅ | ❌<br>Runs in English instead | ❌<br>Runs in English instead |
| **Study questionnaires** | ✅ | ⚠️<br>Only the `sample_*` files | ⚠️<br>Only the `sample_*` files |
| **Study instruction pages** | ✅ | ⚠️<br>Only the `sample_*` files | ⚠️<br>Only the `sample_*` files |
| **Study participant page** (`/study`) | ✅ | ✅ | ✅ |

- *The dropdown allowing managers to change an account's language also offers other languages (Spanish, French, etc.), but they aren't actually implemented. Everything will default to English instead.*
- *English and German currently use v1 STT alongside Greek, as listed in [technical-overview.md](../system-details/technical-overview.md), but they are planned to be switched to v2 STT soon (see ["Switching English and German between v1 and v2"](../../backend/chat_app/websocket/services/speech/README.md) in the speech README).*



<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Translated Content                                                               -->
<!-- -------------------------------------------------------------------------------- -->
## Translated Content

Content written in English in the codebase, and whether it has a German or Greek version yet.

| Legend |                                      |
|:------:|--------------------------------------|
|   ✅   | Translated or reviewed by a person   |
|   ⚠️   | Machine-translated, not yet reviewed |

| Content | Where | German | Greek |
|---|---|:---:|:---:|
| **Study** | | | |
| Questionnaires: `pre_session`, `mid_session`, `post_session` | [`questionnaires/`](../../backend/chat_app/services/study/questionnaires/) | | |
| Sample questionnaires: `sample_pre_session`, `sample_mid_session`, `sample_post_session` | [`questionnaires/<lang>/`](../../backend/chat_app/services/study/questionnaires/) | ⚠️ | ⚠️ |
| Instruction pages: `round_1`, `round_2` | [`text_pages/`](../../backend/chat_app/services/study/text_pages/) | | |
| Sample pages: `sample_instructions`, `sample_break` | [`text_pages/<lang>/`](../../backend/chat_app/services/study/text_pages/) | ⚠️ | ⚠️ |
| Study page words (headings, buttons, messages) | [`studyText.ts`](../../frontend/src/pages/study/studyText.ts) | ⚠️ | ⚠️ |
| Questionnaire form words | [`formText.ts`](../../frontend/src/components/study/formText.ts) | ⚠️ | ⚠️ |
| Chat stage words in a study session (controls, captions, reveals) | [`chatText.ts`](../../frontend/src/pages/chat/chatText.ts) | ⚠️ | ⚠️ |
| | | | |
| **Speech Tasks** | | | |
| Planning scenarios (all 11, except the three cards below) | [`scenarios/`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/) | ⚠️ | ⚠️ |
| Participant's card: `dinner_party` | [`scenarios/<lang>/dinner_party.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/) | ✅ | ✅ |
| Participant's card: `day_trip` | [`scenarios/<lang>/day_trip.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/) | ✅ | ✅ |
| Participant's card: `birthday_party` | [`scenarios/<lang>/birthday_party.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/) | ✅ | ✅ |
| Planning card labels ("Your card") | [`plan_state.py`](../../backend/chat_app/websocket/harnesses/cooperative_planning/plan_state.py) | ⚠️ | ⚠️ |
| Map Task landmark names (all 5 maps) | [`maps/`](../../backend/chat_app/websocket/harnesses/map_task/maps/) | ⚠️ | ⚠️ |
| Speech elicitation topic openings (all 3) | [`topics.py`](../../backend/chat_app/websocket/harnesses/speech_elicitation/topics.py) | ⚠️ | ⚠️ |
| Avatar's scripted lines (intro, "say that again", recaps) | Each task's harness code | ⚠️ | ⚠️ |
| Word lists the code listens for (Map Task directions and questions, listening sounds) | Each task's harness code | ⚠️ | ⚠️ |

- _Not sure how to address participants in languages that differentiate between formal and informal speech (e.g., *du*, *εσύ*). Discussed more in [`scenarios.py`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios.py)._

<img src="../images/materials/planning-german.webp" width="700" alt="Study Materials showing the Day trip planning scenario in German: the participant's card and the avatar's side">


<br>

## Not Translated
Some stuff stays in English and is not actually meant/needed to be translated.

- the LLM prompts (German and Greek rules are added to them)
- speech elicitation topic "angles" (only the LLM reads them)
- the post-chat analysis output
- the admin and monitor pages
- every page outside `/study`, including the `/chat` page's own words



<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- More Detail                                                                      -->
<!-- -------------------------------------------------------------------------------- -->
## More Details

| Topic | Where |
|---|---|
| Each language's speech recognizer, voice, and LLM rules | [`harnesses/languages.py`](../../backend/chat_app/websocket/harnesses/languages.py) |
| How a chat picks its language, and adding a language to a chat type | [Harnesses README, "Languages"](../../backend/chat_app/websocket/harnesses/README.md) |
| Speech-to-text and text-to-speech, and the v1/v2 switch | [Speech README](../../backend/chat_app/websocket/services/speech/README.md) |
| Translating questionnaires and pages, and pilot sessions | [Study README](../../backend/chat_app/services/study/README.md) |
| Where each language's audio is processed | [Technical overview](../system-details/technical-overview.md) |



---


<br>

> **Note:** Biomarkers not planned for use on speech from languages other than English.


