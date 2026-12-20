# Chat Latency
How we measure the latency from each stage of the system's turns.\
**Last updated:** 2026-12-20

Starting from the end of the participant's last word, every reply goes through the same steps before the first bytes of audio start playing:

1. STT returns the spoken text
2. We call the LLM to get the avatar's reply
3. TTS turns the reply's first sentence into speech for the page to play

The duration of these three stages is the total response delay. In addition to those three main stages, there are multiple other components that factor in to the total delay, and we measure the latency added by each one.


> **Chats from before the latency fixes:**\
> The fixes reached the deployed server on 2026/12/20. In chats recorded before then, three of the times may be off: STT, Total wait, and network + buffer.


## Reply Stages

| Stage | What happens | Typical time |
|-------|--------------|:------------:|
| **STT**<br>(final result delay) | Delay from the end of the speaker's final word, and STT's `final_result`. After every word is initially recognized as an `interrim_result`, if there is a period of silence, the utterance is considered over and all of the `interim_results` are concatenated, becoming a `final_result`. | ~1 s |
| **LLM**<br>(response generation) | The chat's "harness" formats all relevant context and formats a system prompt before calling the hosted model, `gemma-4-31B-it`, to generate the response. | 0.9-1.1 s |
| **`reply_check`**<br>(runs parallel) | We make a second call in parallel that evaluates, based on the user's utterance, whether they seemed to be mid-thought (and just taking a long pause), or whether a word was probably misheard. *This nearly always finishes before the response generation call and does not add to the overall latency.* | 0.5-0.9 s |
| **TTS synthesis** | Audio is synthesized sentence-by-sentence and then streamed to the frontend for playback. *The frontend waits to start until it already has ~200ms of audio to avoid skipping.* | ~1.1 s |
| **Network** | There is always some slight latency for audio traveling between the page and the backend server. *Usually this is negligible, but it may depend for chats that are further from where the server is hosted (central USA).* | - |



<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Where to See the Numbers                                                         -->
<!-- -------------------------------------------------------------------------------- -->
## Live Chat Latency Tracking

When a user account has "debug mode" enabled, they will see a series of latency numbers at the top of the page during a chat showing the recent and average times for each stage of response generation for that chat.

<dl><dd><details closed><summary><em>The timing tiles under the chat's title (sample numbers).</em></summary>

<img src="../images/latency/tiles.webp" width="780" alt="The six timing tiles in one row: Total wait 3.7 s, STT Delay 1.2 s, Response 1.1 s, Reply Check 758 ms, TTS Synth 1.0 s, and Server ↔ Page 67 ms, each with its typical value under it">
<br>

</details></dd></dl>

|      |               |
| :--: | ------------- |
| <img src="../images/latency/tile-total-wait.webp" width="164" alt="Total wait tile: 3.7 s, typical 3.9 s"> | Total system reply delay. Clicking it opens a breakdown with more details (see below).
| <img src="../images/latency/tile-stt-delay.webp" width="164" alt="STT Delay tile with its microphone lit: 1.2 s, typical 1.1 s"> | Time between the `end_timestamp` of the last word to when we get the `final_result` text. <br>*The microphone lights up green while [VAD](#after-a-chat-the-voice-detection-card) detects speech.* |
| <img src="../images/latency/tile-response.webp" width="164" alt="Response tile: 1.1 s, typical 1.2 s"> | LLM response generation call. |
| <img src="../images/latency/tile-reply-check.webp" width="164" alt="Reply Check tile: 758 ms, typical 626 ms"> | The `reply_check` call (runs simultaneously with the response generation call). |
| <img src="../images/latency/tile-tts-synth.webp" width="164" alt="TTS Synth tile: 1.0 s, typical 1.3 s"> | TTS synthesis time. |
| <img src="../images/latency/tile-server-page.webp" width="164" alt="Server ↔ Page tile: 67 ms, session 76 ms"> | Round trip for data between the browser and the backend server. |


<dl><dd><details closed><summary><em>Clicking "Total Wait" shows a step-by-step summary for the latest reply.</em></summary>

<img src="../images/latency/breakdown.webp" width="780" alt="The latest reply's steps: STT 1.2 s, Writing 1.1 s (reply 1.1 s, check 758 ms alongside), TTS Synth 1.0 s, Network + buffer 258 ms, adding up to a total wait of 3.7 s">
<br>

</details></dd></dl>


<!-- Live chat page -->
### Admin users can also see these numbers on the live chat preview page

<dl><dd><details open><summary><em>The Timing tab, three replies into a chat (sample numbers).</em></summary>

<img src="../images/latency/live-timing.webp" width="420" alt="The Timing tab: Total wait, Response, Reply Check, and TTS Synth, each with its typical value, then the latest replies step by step">
<br>

</details></dd></dl>



<!-- Latency table -->
### Once a chat ends, you can also see a table with the results for every single turn
Completed chat pages have a response timing table. This table includes the latency from every stage for every turn of the chat.

<dl><dd><details open><summary><em>Response timing table.</em></summary>

<img src="../images/latency/response-timing.webp" width="840" alt="The Response timing card: a bar of the typical reply split into STT, Writing, and TTS, then one row per reply with Total wait, STT final result delay, Writing the reply (all, response, check), TTS (synthesis, network + buffer), and User Reply, and two footnotes under the table">
<br>

</details></dd></dl>



<!-- Voice Activity Detection (VAD) -->
### Voice Activity Detection (VAD)
The 2026/12/20 update added a VAD model (Silero VAD) that runs on the backend. It isn't fully integrated yet, currently it only records numbers so we can evaluate it's performance and decide if we want to integrate the model's outputs into the avatar's behaviors.

<dl><dd><details open><summary><em>The completed chat page also has a table summarizing how VAD performed for that chat.</em></summary>

<img src="../images/latency/voice-detection.webp" width="700" alt="The Voice detection card: when the listening and thinking lights come on now and with the detector, replies started too early for pauses of 0.4 to 1.2 s, signs of listening for pauses of 0.5 to 1.0 s, and the voices with no words and words with no voice">
<br>

</details></dd></dl>


<br>


<!-- -------------------------------------------------------------------------------- -->
<!-- More Details                                                                     -->
<!-- -------------------------------------------------------------------------------- -->
<hr>
<br><br>

<details closed><summary>More info</summary>

| Topic | Where |
|---|---|
| Each reply's timing record, field by field | [`reply_timing.py`](../../backend/chat_app/websocket/services/reply_timing.py) |
| Speech-to-text, text-to-speech, the audio clock, and the voice detector | [Speech README](../../backend/chat_app/websocket/services/speech/README.md) |
| The reply check and the hold | [Harnesses README](../../backend/chat_app/websocket/harnesses/README.md), "Shared features" |
| The `reply_timing` and `voice_activity` messages the page receives | [`CLIENT_PROTOCOL.md`](../../backend/chat_app/websocket/consumers/CLIENT_PROTOCOL.md) |
| How quickly a reply should come, from the research | [`turn-taking-lights.md`](../literature/turn-taking-lights.md) |

</details>

