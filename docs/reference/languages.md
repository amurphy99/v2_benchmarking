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

<!-- Legend options (temporary): keep one, delete the rest -->
<details closed><summary>Legend options (temporary)</summary>

---

**Option A:** one row per item, as now (5 rows)

| Legend |                                      |
|:------:|--------------------------------------|
|   ✅   | Translated or reviewed by a person   |
|   ⏳   | Partially reviewed                   |
|   ⚠️   | Machine-translated, not yet reviewed |
|   ➖   | Not translated yet                   |

---

**Option B:** 2×2, with the "Legend" header (3 rows)

| Legend |                                      |        |                    |
|:------:|--------------------------------------|:------:|--------------------|
|   ✅   | Translated or reviewed by a person   |   ⏳   | Partially reviewed |
|   ⚠️   | Machine-translated, not yet reviewed |   ➖   | Not translated yet |


---

**Option C:** 2×2, no header row (an HTML table, 2 rows)

<table>
<tr><td align="center">✅</td><td>Translated or reviewed by a person</td><td align="center">⏳</td><td>Partially reviewed</td></tr>
<tr><td align="center">⚠️</td><td>Machine-translated, not yet reviewed</td><td align="center">➖</td><td>Not translated yet</td></tr>
</table>

---

**Option D:** 2×2 in plain markdown (2 rows; the first row has to be the header, so every label is bold)

|   ✅   | Translated or reviewed by a person       |   ⏳   | Partially reviewed     |
|:------:|:-----------------------------------------|:------:|:-----------------------|
|   ⚠️   | **Machine-translated, not yet reviewed** |   ➖   | **Not translated yet** |

---

**Option E:** one row, a column for each emoji and each meaning (a one-row markdown table is all header, so bold)

|   ✅   | Translated or reviewed by a person |   ⏳   | Partially reviewed |   ⚠️   | Machine-translated, not yet reviewed |   ➖   | Not translated yet |
|:------:|:-----------------------------------|:------:|:-------------------|:------:|:-------------------------------------|:------:|:-------------------|


---


<br><br>

</details>

<!-- End of legend options -->





| Content | Where | German | Greek |
|---|---|:---:|:---:|
| **Study** | | | |
| Questionnaires: `pre_session`, `mid_session`, `post_session` | [`questionnaires/`](../../backend/chat_app/services/study/questionnaires/) | ➖ | ➖ |
| Sample questionnaires: `sample_pre_session`, `sample_mid_session`, `sample_post_session` | [`questionnaires/<lang>/`](../../backend/chat_app/services/study/questionnaires/) | ⚠️ | ⚠️ |
| Instruction pages: `round_1`, `round_2` | [`text_pages/`](../../backend/chat_app/services/study/text_pages/) | ➖ | ➖ |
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


<!-- German Cooperative Planning card figure -->
<details open><summary>Sample German Cooperative Planning task card:</summary>

<img src="../images/materials/planning-german.webp" width="700" alt="Study Materials showing the Day trip planning scenario in German: the participant's card and the avatar's side">

</details>


<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Translation Status by File                                                       -->
<!-- -------------------------------------------------------------------------------- -->
### Translation Status by File

<details closed><summary>Full file list</summary>


Every file with German or Greek text, or that still needs it. **Where** opens the English file. A German or Greek link opens that language's own copy. A ⚠️ with no link means all three languages are in that one file: German under `"de"` and Greek under `"el"` (in the `.ts` files, the tables whose names end in `_DE` and `_EL`).

| Content | Notes | Where | German | Greek |
|---|---|---|:---:|:---:|
| **Study** | | | | |
| Questionnaire: `pre_session` | Draft, not final yet | [`questionnaires/pre_session.json`](../../backend/chat_app/services/study/questionnaires/pre_session.json) | ➖ | ➖ |
| Questionnaire: `mid_session` | Draft, not final yet | [`questionnaires/mid_session.json`](../../backend/chat_app/services/study/questionnaires/mid_session.json) | ➖ | ➖ |
| Questionnaire: `post_session` | Draft, not final yet | [`questionnaires/post_session.json`](../../backend/chat_app/services/study/questionnaires/post_session.json) | ➖ | ➖ |
| Sample questionnaire: `sample_pre_session` | | [`questionnaires/sample_pre_session.json`](../../backend/chat_app/services/study/questionnaires/sample_pre_session.json) | ⚠️<br>[open](../../backend/chat_app/services/study/questionnaires/de/sample_pre_session.json) | ⚠️<br>[open](../../backend/chat_app/services/study/questionnaires/el/sample_pre_session.json) |
| Sample questionnaire: `sample_mid_session` | | [`questionnaires/sample_mid_session.json`](../../backend/chat_app/services/study/questionnaires/sample_mid_session.json) | ⚠️<br>[open](../../backend/chat_app/services/study/questionnaires/de/sample_mid_session.json) | ⚠️<br>[open](../../backend/chat_app/services/study/questionnaires/el/sample_mid_session.json) |
| Sample questionnaire: `sample_post_session` | | [`questionnaires/sample_post_session.json`](../../backend/chat_app/services/study/questionnaires/sample_post_session.json) | ⚠️<br>[open](../../backend/chat_app/services/study/questionnaires/de/sample_post_session.json) | ⚠️<br>[open](../../backend/chat_app/services/study/questionnaires/el/sample_post_session.json) |
| Instruction page: `round_1` | Placeholder until the study's instructions are written | [`text_pages/round_1.json`](../../backend/chat_app/services/study/text_pages/round_1.json) | ➖ | ➖ |
| Instruction page: `round_2` | Placeholder until the study's instructions are written | [`text_pages/round_2.json`](../../backend/chat_app/services/study/text_pages/round_2.json) | ➖ | ➖ |
| Sample page: `sample_instructions` | | [`text_pages/sample_instructions.json`](../../backend/chat_app/services/study/text_pages/sample_instructions.json) | ⚠️<br>[open](../../backend/chat_app/services/study/text_pages/de/sample_instructions.json) | ⚠️<br>[open](../../backend/chat_app/services/study/text_pages/el/sample_instructions.json) |
| Sample page: `sample_break` | | [`text_pages/sample_break.json`](../../backend/chat_app/services/study/text_pages/sample_break.json) | ⚠️<br>[open](../../backend/chat_app/services/study/text_pages/de/sample_break.json) | ⚠️<br>[open](../../backend/chat_app/services/study/text_pages/el/sample_break.json) |
| Study page words | Headings, buttons, messages | [`studyText.ts`](../../frontend/src/pages/study/studyText.ts) | ⚠️ | ⚠️ |
| Questionnaire form words | "optional", "Please answer this question.", "Type your answer here" | [`formText.ts`](../../frontend/src/components/study/formText.ts) | ⚠️ | ⚠️ |
| Chat stage words | Controls, captions, and reveals in a study session | [`chatText.ts`](../../frontend/src/pages/chat/chatText.ts) | ⚠️ | ⚠️ |
| | | | | |
| **Cooperative planning** | | | | |
| Scenario: `apartment_hunt` | | [`scenarios/apartment_hunt.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/apartment_hunt.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/apartment_hunt.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/apartment_hunt.json) |
| Scenario: `birthday_party` | Only the card's brief and constraints are done | [`scenarios/birthday_party.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/birthday_party.json) | ⏳<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/birthday_party.json) | ⏳<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/birthday_party.json) |
| Scenario: `camping_trip` | | [`scenarios/camping_trip.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/camping_trip.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/camping_trip.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/camping_trip.json) |
| Scenario: `club_event` | | [`scenarios/club_event.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/club_event.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/club_event.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/club_event.json) |
| Scenario: `day_trip` | Only the card's brief and constraints are done | [`scenarios/day_trip.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/day_trip.json) | ⏳<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/day_trip.json) | ⏳<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/day_trip.json) |
| Scenario: `dinner_party` | Only the card's title, brief, and constraints are done | [`scenarios/dinner_party.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/dinner_party.json) | ⏳<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/dinner_party.json) | ⏳<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/dinner_party.json) |
| Scenario: `flight_rebooking` | | [`scenarios/flight_rebooking.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/flight_rebooking.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/flight_rebooking.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/flight_rebooking.json) |
| Scenario: `hotel_room` | | [`scenarios/hotel_room.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/hotel_room.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/hotel_room.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/hotel_room.json) |
| Scenario: `house_party` | | [`scenarios/house_party.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/house_party.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/house_party.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/house_party.json) |
| Scenario: `movie_night` | | [`scenarios/movie_night.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/movie_night.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/movie_night.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/movie_night.json) |
| Scenario: `weekend_activity` | | [`scenarios/weekend_activity.json`](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/weekend_activity.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/de/weekend_activity.json) | ⚠️<br>[open](../../backend/chat_app/websocket/harnesses/cooperative_planning/scenarios/el/weekend_activity.json) |
| Card labels | "Your card", "Only you know these:", "Plan complete" | [`plan_state.py`](../../backend/chat_app/websocket/harnesses/cooperative_planning/plan_state.py) | ⚠️ | ⚠️ |
| Intro rules, and the read-back | "Here's how it works…", and "So that's … Anything you'd change?" once everything is agreed | [`prompts.py`](../../backend/chat_app/websocket/harnesses/cooperative_planning/prompts.py) | ⚠️ | ⚠️ |
| Fallback line | Said when no reply could be made: "Sorry, could you say that again?" | [`harness.py`](../../backend/chat_app/websocket/harnesses/cooperative_planning/harness.py) | ⚠️ | ⚠️ |
| Listening sound | "Mm-hm." | [`behaviors.py`](../../backend/chat_app/websocket/harnesses/cooperative_planning/behaviors.py) | ⚠️ | ⚠️ |
| | | | | |
| **Map Task** | | | | |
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
| **Speech elicitation** | | | | |
| Topic openings | All 3 ("Are you a cat person, a dog person, or a plant person?", …) | [`topics.py`](../../backend/chat_app/websocket/harnesses/speech_elicitation/topics.py) | ⚠️ | ⚠️ |
| Fallback line | Said when no reply could be made: "Sorry, I lost my train of thought for a second…" | [`harness.py`](../../backend/chat_app/websocket/harnesses/speech_elicitation/harness.py) | ⚠️ | ⚠️ |
| Listening sounds | "Mm-hm.", "Yeah.", "Right.", "Oh, wow.", "Oh no.", "Really?" | [`behaviors.py`](../../backend/chat_app/websocket/harnesses/speech_elicitation/behaviors.py) | ⚠️ | ⚠️ |
| | | | | |
| **Shared by the speech tasks** | | | | |
| Intro's fixed lines | In planning and the Map Task: "Hi!", "Have you done one of these before?", "Ready to start?", … | [`intro/prompts.py`](../../backend/chat_app/websocket/harnesses/features/intro/prompts.py) | ⚠️ | ⚠️ |
| Words the code listens for | In all three tasks: words that only show the user is listening, or fill a silence ("yeah", "mhm", "um") | [`overlap/config.py`](../../backend/chat_app/websocket/harnesses/features/overlap/config.py) | ⚠️ | ⚠️ |

- _A new German or Greek copy goes in the `de/` or `el/` folder next to the English file, under the same name._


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


