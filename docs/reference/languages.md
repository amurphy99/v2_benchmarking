# Languages

What works in each language a chat can run in, and which content has been translated.\
**Last updated:** 2026-12-16

A chat runs in one language from start to finish. Each participant's language (`Profile.language`) is set from the **Language** dropdown on the admin **Participants** page.


> **Note:** Not sure how to address participants in languages that differentiate between formal and informal speech (e.g., *du*, *εσύ*). *Discussed more in [`scenarios.py`](../../backend/chat_app/websocket/harnesses/planning/scenarios.py).*


> **[Translations Pending Review](#translated-content):**\
> **Most German and Greek text in the repository was translated by AI**, and has not been reviewed by a native speaker. The only human-translated content so far is the German study questionnaires (`pre_session`, `mid_session`, `post_session`) and instruction pages (`round_1`, `round_2`), and the participant cards for `dinner_party`, `day_trip`, and `birthday_party` variants of the cooperative speech task.


> Markdown copies of each the questionnaires can be found in [`study-measures/`](../system-details/study-measures/); sub-folders for each language (e.g., `de`, `el`, `en`) have their respective copies. **These should be treated as the source-of-truth for all questionnaire content.** Any text that is shown on the study pages that serve the questionnaires (e.g., "optional" tags, "type your answer here" placeholders, "Back"/"Next"/"Submit" buttons, etc.) is translated separately in the [`formText.ts`](../../frontend/src/components/study/formText.ts) and [`studyText.ts`](../../frontend/src/pages/study/studyText.ts) files.



## Status by Language

| | English (US, UK) | German | Greek |
|---|:---:|:---:|:---:|
| **Speech-to-text** | ✅<br>v1 `latest_long`<br>(`STT_LONG_API = "v1"`) | ⚠️<br>Same v1 model as English, but not yet tested live on v1 | ✅<br>v1 `default`. No punctuation, and it ends utterances more slowly (1.6–2.5 s) |
| **Text-to-speech** | ✅<br>Chirp 3 HD "Achernar" | ✅<br>Same voice | ✅<br>Same voice |
| **LLM replies** | ✅ | ✅<br>English prompts plus German rules, formal *Sie* | ✅<br>English prompts plus Greek rules, formal *εσείς* |
| **Speech Tasks**<br> (planning, negotiation, Map Task, speech elicitation) | ✅ | ✅ | ✅ |
| **Other chat types**<br> (active listening, unguided, activity) | ✅ | ❌<br>Runs in English instead | ❌<br>Runs in English instead |
| **Study questionnaires** | ✅ | ✅<br>Translated by a person (the `sample_*` files are machine-translated) | ⚠️<br>Only the `sample_*` files |
| **Study instruction pages** | ✅ | ✅<br>`round_1` and `round_2` translated by a person (the `sample_*` files are machine-translated) | ⚠️<br>Only the `sample_*` files |
| **Study participant page** (`/study`) | ✅ | ✅ | ✅ |

- *The dropdown allowing managers to change an account's language also offers other languages (Spanish, French, etc.), but they aren't actually implemented. Everything will default to English instead.*
- *English and German currently use v1 STT alongside Greek, as listed in [technical-overview.md](../system-details/technical-overview.md), but they are planned to be switched to v2 STT soon (see ["Switching English and German between v1 and v2"](../../backend/chat_app/websocket/services/speech/README.md) in the speech README).*



<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Translated Content                                                               -->
<!-- -------------------------------------------------------------------------------- -->
## Translated Content

Content written in English in the codebase, and whether it has a German or Greek version yet.


| Content | Where | German | Greek |
|---|---|:---:|:---:|
| **Study** | | | |
| Questionnaires: `pre_session`, `mid_session`, `post_session` | [`questionnaires/`](../../backend/chat_app/services/study/questionnaires/) | ✅ | ➖ |
| Sample questionnaires: `sample_pre_session`, `sample_mid_session`, `sample_post_session` | [`questionnaires/<lang>/`](../../backend/chat_app/services/study/questionnaires/) | ⚠️ | ⚠️ |
| Instruction pages: `round_1`, `round_2` | [`text_pages/`](../../backend/chat_app/services/study/text_pages/) | ✅ | ➖ |
| Sample pages: `sample_instructions`, `sample_break` | [`text_pages/<lang>/`](../../backend/chat_app/services/study/text_pages/) | ⚠️ | ⚠️ |
| Study page words (headings, buttons, messages) | [`studyText.ts`](../../frontend/src/pages/study/studyText.ts) | ⚠️ | ⚠️ |
| Questionnaire form words | [`formText.ts`](../../frontend/src/components/study/formText.ts) | ⚠️ | ⚠️ |
| Chat stage words in a study session (controls, captions, reveals) | [`chatText.ts`](../../frontend/src/pages/chat/chatText.ts) | ⚠️ | ⚠️ |
| | | | |
| **Speech Tasks** | | | |
| Cooperative planning scenarios (all 9; three have their cards done) | [`scenarios/`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/) | ⏳ | ⏳ |
| Negotiation scenarios (both) | [`scenarios/`](../../backend/chat_app/websocket/harnesses/negotiation/scenarios/) | ⚠️ | ⚠️ |
| Planning card labels ("Your card"), one set for each of the two tasks | [`prompts.py`](../../backend/chat_app/websocket/harnesses/cooperative_planning/prompts.py), [`prompts.py`](../../backend/chat_app/websocket/harnesses/negotiation/prompts.py) | ⚠️ | ⚠️ |
| Map Task landmark names (all 5 maps) | [`maps/`](../../backend/chat_app/websocket/harnesses/map_task/maps/) | ⚠️ | ⚠️ |
| Speech elicitation topic openings (all 3) | [`topics.py`](../../backend/chat_app/websocket/harnesses/speech_elicitation/topics.py) | ⚠️ | ⚠️ |
| Avatar's scripted lines (intro, "say that again", recaps) | Each task's harness code | ⚠️ | ⚠️ |
| Word lists the code listens for (Map Task directions and questions, listening sounds) | Each task's harness code | ⚠️ | ⚠️ |

| Legend |                                      |        |                    |
|:------:|--------------------------------------|:------:|--------------------|
|   ✅   | Translated or reviewed by a person   |   ⏳   | Partially reviewed |
|   ⚠️   | Machine-translated, not yet reviewed |   ➖   | Not translated yet |



<!-- German Cooperative Planning card figure -->
<dl><dd><details closed><summary><em>Sample German Cooperative Planning task card.</em></summary>

<img src="../images/materials/planning-german.webp" width="700" alt="Study Materials showing the Day trip planning scenario in German: the participant's card and the avatar's side">
<br>

</details></dd></dl>


<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Translation Status by File                                                       -->
<!-- -------------------------------------------------------------------------------- -->
## Translation Status by File

<details closed><summary>Full list of every file + a link to it in the repository.</summary>

This table contains a list of every file that has (or needs) non-English text (currently on German or Greek). The **Where** column links to the English version of a file; links in the **German** or **Greek** columns open the language-specific version.

| Content | Notes | Where | German | Greek |
|---|---|---|:---:|:---:|
| **Study** | | | | |
| Questionnaire: `pre_session` | Draft, not final yet | [`pre_session.json`](../../backend/chat_app/services/study/questionnaires/pre_session.json) | ✅<br>[open](../../backend/chat_app/services/study/questionnaires/de/pre_session.json) | ➖ |
| Questionnaire: `mid_session` | Draft, not final yet | [`mid_session.json`](../../backend/chat_app/services/study/questionnaires/mid_session.json) | ✅<br>[open](../../backend/chat_app/services/study/questionnaires/de/mid_session.json) | ➖ |
| Questionnaire: `post_session` | Draft, not final yet | [`post_session.json`](../../backend/chat_app/services/study/questionnaires/post_session.json) | ✅<br>[open](../../backend/chat_app/services/study/questionnaires/de/post_session.json) | ➖ |
| Sample questionnaire: `sample_pre_session` | | [`sample_pre_session.json`](../../backend/chat_app/services/study/questionnaires/sample_pre_session.json) | ⚠️<br>[open](../../backend/chat_app/services/study/questionnaires/de/sample_pre_session.json) | ⚠️<br>[open](../../backend/chat_app/services/study/questionnaires/el/sample_pre_session.json) |
| Sample questionnaire: `sample_mid_session` | | [`sample_mid_session.json`](../../backend/chat_app/services/study/questionnaires/sample_mid_session.json) | ⚠️<br>[open](../../backend/chat_app/services/study/questionnaires/de/sample_mid_session.json) | ⚠️<br>[open](../../backend/chat_app/services/study/questionnaires/el/sample_mid_session.json) |
| Sample questionnaire: `sample_post_session` | | [`sample_post_session.json`](../../backend/chat_app/services/study/questionnaires/sample_post_session.json) | ⚠️<br>[open](../../backend/chat_app/services/study/questionnaires/de/sample_post_session.json) | ⚠️<br>[open](../../backend/chat_app/services/study/questionnaires/el/sample_post_session.json) |
| Instruction page: `round_1` | Placeholder until the study's instructions are written | [`text_pages/round_1.json`](../../backend/chat_app/services/study/text_pages/round_1.json) | ✅<br>[open](../../backend/chat_app/services/study/text_pages/de/round_1.json) | ➖ |
| Instruction page: `round_2` | Placeholder until the study's instructions are written | [`text_pages/round_2.json`](../../backend/chat_app/services/study/text_pages/round_2.json) | ✅<br>[open](../../backend/chat_app/services/study/text_pages/de/round_2.json) | ➖ |
| Sample page: `sample_instructions` | | [`text_pages/sample_instructions.json`](../../backend/chat_app/services/study/text_pages/sample_instructions.json) | ⚠️<br>[open](../../backend/chat_app/services/study/text_pages/de/sample_instructions.json) | ⚠️<br>[open](../../backend/chat_app/services/study/text_pages/el/sample_instructions.json) |
| Sample page: `sample_break` | | [`text_pages/sample_break.json`](../../backend/chat_app/services/study/text_pages/sample_break.json) | ⚠️<br>[open](../../backend/chat_app/services/study/text_pages/de/sample_break.json) | ⚠️<br>[open](../../backend/chat_app/services/study/text_pages/el/sample_break.json) |
| Study page words | Headings, buttons, messages | [`studyText.ts`](../../frontend/src/pages/study/studyText.ts) | ⚠️ | ⚠️ |
| Questionnaire form words | "optional", "Please answer this question.", "Type your answer here" | [`formText.ts`](../../frontend/src/components/study/formText.ts) | ⚠️ | ⚠️ |
| Chat stage words | Controls, captions, and reveals in a study session | [`chatText.ts`](../../frontend/src/pages/chat/chatText.ts) | ⚠️ | ⚠️ |
| | | | | |
| **Cooperative planning** | | | **German** | **Greek** |
| Scenario: `apartment_hunt` | | [`apartment_hunt.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/apartment_hunt.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/apartment_hunt.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/apartment_hunt.json) |
| Scenario: `birthday_party` | Only the card's brief and constraints are done | [`birthday_party.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/birthday_party.json) | ⏳<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/birthday_party.json) | ⏳<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/birthday_party.json) |
| Scenario: `camping_trip` | | [`camping_trip.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/camping_trip.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/camping_trip.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/camping_trip.json) |
| Scenario: `club_event` | | [`club_event.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/club_event.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/club_event.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/club_event.json) |
| Scenario: `day_trip` | Only the card's brief and constraints are done | [`day_trip.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/day_trip.json) | ⏳<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/day_trip.json) | ⏳<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/day_trip.json) |
| Scenario: `dinner_party` | Only the card's title, brief, and constraints are done | [`dinner_party.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/dinner_party.json) | ⏳<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/dinner_party.json) | ⏳<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/dinner_party.json) |
| Scenario: `house_party` | | [`house_party.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/house_party.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/house_party.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/house_party.json) |
| Scenario: `movie_night` | | [`movie_night.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/movie_night.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/movie_night.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/movie_night.json) |
| Scenario: `weekend_activity` | | [`weekend_activity.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/weekend_activity.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/weekend_activity.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/weekend_activity.json) |
| Card labels | "Your card", "Only you know these:", "Plan complete" | [`prompts.py`](../../backend/chat_app/websocket/harnesses/cooperative_planning/prompts.py) | ⚠️ | ⚠️ |
| Intro rules, and the read-back | "Here's how it works…", and "So that's … Anything you'd change?" once everything is agreed | [`prompts.py`](../../backend/chat_app/websocket/harnesses/cooperative_planning/prompts.py) | ⚠️ | ⚠️ |
| Fallback line | Said when no reply could be made: "Sorry, could you say that again?" | [`prompts.py`](../../backend/chat_app/websocket/harnesses/cooperative_planning/prompts.py) | ⚠️ | ⚠️ |
| Listening sound | "Mm-hm." | [`behaviors.py`](../../backend/chat_app/websocket/harnesses/planning/behaviors.py) | ⚠️ | ⚠️ |
| | | | | |
| **Negotiation** | | | **German** | **Greek** |
| Scenario: `flight_rebooking` | | [`flight_rebooking.json`](../../backend/chat_app/websocket/harnesses/negotiation/scenarios/flight_rebooking.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/negotiation/scenarios/de/flight_rebooking.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/negotiation/scenarios/el/flight_rebooking.json) |
| Scenario: `hotel_room` | | [`hotel_room.json`](../../backend/chat_app/websocket/harnesses/negotiation/scenarios/hotel_room.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/negotiation/scenarios/de/hotel_room.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/negotiation/scenarios/el/hotel_room.json) |
| Card labels | "Your card", "Only you know these:", "All settled" | [`prompts.py`](../../backend/chat_app/websocket/harnesses/negotiation/prompts.py) | ⚠️ | ⚠️ |
| Intro rules, and the read-back | "Here's how it works…", and "So, to confirm: … Is there anything you would like to change?" once everything is agreed | [`prompts.py`](../../backend/chat_app/websocket/harnesses/negotiation/prompts.py) | ⚠️ | ⚠️ |
| Fallback line | Said when no reply could be made: "I'm sorry, could you say that again?" | [`prompts.py`](../../backend/chat_app/websocket/harnesses/negotiation/prompts.py) | ⚠️ | ⚠️ |
| Listening sound | "Mm-hm." (the one Cooperative planning uses) | [`behaviors.py`](../../backend/chat_app/websocket/harnesses/planning/behaviors.py) | ⚠️ | ⚠️ |
| | | | | |
| **Map Task** | | | **German** | **Greek** |
| Landmark names: `demo` | Made up for testing | [`maps/demo.json`](../../backend/chat_app/websocket/harnesses/map_task/maps/demo.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/map_task/maps/de/demo.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/map_task/maps/el/demo.json) |
| Landmark names: `hcrc_1` | | [`maps/hcrc_1.json`](../../backend/chat_app/websocket/harnesses/map_task/maps/hcrc_1.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/map_task/maps/de/hcrc_1.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/map_task/maps/el/hcrc_1.json) |
| Landmark names: `hcrc_2` | | [`maps/hcrc_2.json`](../../backend/chat_app/websocket/harnesses/map_task/maps/hcrc_2.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/map_task/maps/de/hcrc_2.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/map_task/maps/el/hcrc_2.json) |
| Landmark names: `hcrc_3` | | [`maps/hcrc_3.json`](../../backend/chat_app/websocket/harnesses/map_task/maps/hcrc_3.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/map_task/maps/de/hcrc_3.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/map_task/maps/el/hcrc_3.json) |
| Landmark names: `hcrc_4` | | [`maps/hcrc_4.json`](../../backend/chat_app/websocket/harnesses/map_task/maps/hcrc_4.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/map_task/maps/de/hcrc_4.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/map_task/maps/el/hcrc_4.json) |
| Intro lines | What the task is, how it works, and the first question ("I'm at the start. Where should I go first?") | [`prompts.py`](../../backend/chat_app/websocket/harnesses/map_task/prompts.py) | ⚠️ | ⚠️ |
| Fallback line | Said when no reply could be made: "Sorry, could you say that again?" | [`harness.py`](../../backend/chat_app/websocket/harnesses/map_task/harness.py) | ⚠️ | ⚠️ |
| Finish lines | "That's the finish! We made it.", and saying where it is ("Alright, I'm below the bridge. Is that the finish?") | [`finish.py`](../../backend/chat_app/websocket/harnesses/map_task/finish.py) | ⚠️ | ⚠️ |
| Answers about the avatar's map | "Yes, I have the bus, to my right.", and the words for asking *where* a landmark is | [`pipelines.py`](../../backend/chat_app/websocket/harnesses/map_task/pipelines.py) | ⚠️ | ⚠️ |
| Listening sound | "Mm-hm." | [`behaviors.py`](../../backend/chat_app/websocket/harnesses/map_task/behaviors.py) | ⚠️ | ⚠️ |
| Words the code listens for | Directions: up, down, left, right, and north, south, east, west | [`cues.py`](../../backend/chat_app/websocket/harnesses/map_task/cues.py) | ⚠️ | ⚠️ |
| Words the code listens for | Questions about the map ("do you have", "is there"), and telling the avatar to move ("go", "turn") | [`understanding.py`](../../backend/chat_app/websocket/harnesses/map_task/understanding.py) | ⚠️ | ⚠️ |
| | | | | |
| **Speech elicitation** | | | **German** | **Greek** |
| Topic openings | All 3 ("Are you a cat person, a dog person, or a plant person?", …) | [`topics.py`](../../backend/chat_app/websocket/harnesses/speech_elicitation/topics.py) | ⚠️ | ⚠️ |
| Fallback line | Said when no reply could be made: "Sorry, I lost my train of thought for a second…" | [`harness.py`](../../backend/chat_app/websocket/harnesses/speech_elicitation/harness.py) | ⚠️ | ⚠️ |
| Listening sounds | "Mm-hm.", "Yeah.", "Right.", "Oh, wow.", "Oh no.", "Really?" | [`behaviors.py`](../../backend/chat_app/websocket/harnesses/speech_elicitation/behaviors.py) | ⚠️ | ⚠️ |
| | | | | |
| **Shared by speech tasks** | | | **German** | **Greek** |
| Intro's fixed lines | In planning and the Map Task: "Hi!", "Have you done one of these before?", "Ready to start?", … | [`intro/prompts.py`](../../backend/chat_app/websocket/harnesses/features/intro/prompts.py) | ⚠️ | ⚠️ |
| Words the code listens for | In all three tasks: words that only show the user is listening, or fill a silence ("yeah", "mhm", "um") | [`overlap/config.py`](../../backend/chat_app/websocket/harnesses/features/overlap/config.py) | ⚠️ | ⚠️ |

- _A new German or Greek copy goes in the `de/` or `el/` folder next to the English file, under the same name._


| Legend |                                      |        |                    |
|:------:|--------------------------------------|:------:|--------------------|
|   ✅   | Translated or reviewed by a person   |   ⏳   | Partially reviewed |
|   ⚠️   | Machine-translated, not yet reviewed |   ➖   | Not translated yet |



</details>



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


