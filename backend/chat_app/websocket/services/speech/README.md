# Speech System // Speech Services <br> `backend/chat_app/websocket/services/speech/..`

Contains all functionality for speech-to-text (STT) and text-to-speech (TTS) for the project. Main entry point methods are:
* **STT:** `speech.stt.speechProvider.SpeechToTextProvider` (class instantiation; reused). Google ends a stream after about five minutes, so a stream that has run for 4 minutes hands over to a fresh one at the next quiet moment (`STT_ROTATE_AFTER_SEC`). The chat's language picks which of Google's two APIs recognizes it (`speech.stt.recognition_api`, below).
* **TTS:** `speech.tts.tts_streaming.synthesize_and_stream_tts` (function call; once per utterance). It speaks the response one sentence at a time, sending each sentence's audio as soon as Google returns it. Each Google call runs on a worker thread of its own (`thread_sensitive=False`), not Django's one shared thread, so no chat's database calls wait out a synthesis. Its `on_piece` callback gets each piece's text and audio just before the audio is sent; `websocket/services/reply_cut_off.py` keeps them, so a reply whose audio is cut off can be trimmed to the words the user heard. Google returns no word times, so those words are an estimate from where the voice is in each piece's audio.
* **Voice detection:** `speech.voice_activity.VoiceDetector` (one per chat). It hears the same audio as STT and says when the user's voice starts and stops, watching only (below, "The voice detector").

Specifically, we are currently using `Google Cloud Speech-to-Text` (v1 or v2 for English and German, picked by one switch, and v1 for Greek) and `Google Cloud TTS` (NOT Gemini).

<br>

## Languages

A chat is recognized and spoken in one language, the one its harness was built with (`websocket/harnesses/README.md`, "Languages"). Each language's settings are one row of `CHAT_LANGUAGES` in `websocket/harnesses/languages.py`:

| Language | Speech-to-Text | Model | Punctuation | Voice |
|---|---|---|---|---|
| `en-US`, `en-GB`, `de-DE` | v1 (Google's global endpoint) or v2 at `us-speech.googleapis.com` (the `us` multi-region), picked by `STT_LONG_API`: **v1 for now** (below) | `latest_long` on v1, `long` on v2 (the same model) | Yes | `<tag>-Chirp3-HD-Achernar` |
| `el-GR` | v1 | `default` | No | `el-GR-Chirp3-HD-Achernar` |

* **Two recognition APIs, one provider.** `speech.stt.recognition_api` puts both behind one interface: the client and its settings, the requests one stream sends (a v2 stream names its recognizer and settings in its first request, and takes at most 25 KB of audio in each one after), and where a result keeps its end time and its word times. `SpeechToTextProvider` owns the queue, the barriers, and the stream rotation either way, so both give the chat the same interims, finals, and word timestamps.
* **Which model, and where.** English and German use `long`, the model v1 calls `latest_long`: in tests the two gave the same interims, word times, and finals. It sends an interim every tenth of a second or so. On v1 it runs at Google's global endpoint, with no fixed location. On v2 it runs in the `us` multi-region, the US location that offers it for all three languages (`us-central1` has it for US English only). Google's Locations API lists what each location offers per language: `GET https://<location>-speech.googleapis.com/v2/projects/<project>/locations/<location>`.
* **Why not a Chirp model.** When streaming, `chirp_2` and `chirp_3` send one partial result per five seconds of audio, whatever the settings or region, and finalize about two seconds after the speech ends (measured with synthesized speech, December 2026). Live subtitles, the cues that react mid-sentence, and noticing speech over a reply all need interims as the words come. `chirp_3` also refuses word times in a stream.
* **Why Greek is on v1.** v2's `long` streams Greek with word times, but in tests it never ended an utterance on its own: the final came only when the stream closed, and a chat's reply waits for that final. So Greek uses v1's `default` model. It writes no punctuation, and in a test with synthesized speech it took 1.6 to 2.5 s after the speech ended to finalize an utterance over quiet room noise (English took 0.6 to 0.7 s), and never finalized one over pure digital silence.
* **One voice for every language.** `TTS_PERSONA` names one Chirp 3: HD voice, which Google offers in every language here, so the avatar sounds like the same speaker in each. It is a placeholder until the study picks its voice: change that one name to try another.
* **Sentences.** A response is split into sentences at the marks its language ends them on (`ChatLanguage.sentence_ends`): Greek also ends a question with ";".

<br>

### Switching English and German between v1 and v2

`STT_LONG_API` in `websocket/harnesses/languages.py` picks the API that recognizes English and German, and `STT_LONG_MODEL` names their model on each API. Both clients stay in `speech.stt.recognition_api` whichever is picked, and Greek is on v1 either way.

**It is `"v1"` for now.** v2 checks a permission v1 never did (`speech.recognizers.recognize`, in the `Cloud Speech Client` role, `roles/speech.client`), and the deployed service account doesn't hold it yet. Without it, every English and German stream on v2 fails with a 403, logged by the STT worker. The v2 recognizer path is built from the credentials' own project.

To switch:

1. **Check the key (for v2).** In the Cloud console's IAM page, the service account in the key file must hold `Cloud Speech Client`. The deployment names that file with `GOOGLE_KEY_FILE` (`chat_app_deployment`), and a local run with `GOOGLE_APPLICATION_CREDENTIALS` in `backend/.env`.
2. **Flip the switch.** Set `STT_LONG_API` to `"v2"` (or back to `"v1"`). Nothing else changes: the language rows follow it, and the tests pass either way.
3. **Run the backend tests.** They check both APIs' settings whichever way the switch is set.
4. **Run one English chat and one German chat.** The subtitles update while you speak, talking over a reply cancels it, and the admin transcript playback highlights words.
5. **Check the data location.** v2 keeps English and German speech in the `us` multi-region; v1 sends it to Google's global endpoint. `docs/system-details/technical-overview.md` tells the study's data protection reviewers where each language's speech goes, so keep its table matching what's deployed.
6. **Note the date in the study log.** The model is the same on both APIs, but the API isn't.

<br>

## The audio clock

`audio_clock.py` says when each moment of the user's audio was captured. Google gives a word's time as a position in the audio it was sent, and the recording and the biomarkers find their audio by position too, so one clock turns a position into a time for all of them.

A chunk can be handled long after it was captured: everything the browser records while the chat is still connecting arrives at once when it is ready (about 4 s of it, in a speech elicitation chat right after a restart), and a stalled network does the same. So the time a chunk was handled only says when its audio was captured **at the latest**. The clock counts from the chunk that waited least.

* **No word is dated after its own audio arrived,** so the time Google took to finish a word is never negative.
* **After a gap** (listening paused, or the microphone's audio was lost), the count starts over from the audio after it. Each gap is logged: `The user's audio jumped ahead 3.0s`.
* **Every time is late by one network trip,** since nothing says how long the quickest chunk took. A client's reports arrive one trip late too, so the two cancel in a wait measured from one to the other.

Before December 2026 a stream's words were dated from when its first chunk was handled. In a chat's first stream (up to 4 minutes) they came out late by as long as the chat took to connect, and so did every cue that times a pause. A reply's saved timing has a `version` since then (`../reply_timing.py`).

<br>

## The voice detector

`voice_activity.py` hears the user's audio as Google does, and says when a voice starts and stops. It only watches: nothing in a chat acts on it yet. Each reply saves what it heard of the turn it answers (`voice` in the reply's timing, `consumers/CLIENT_PROTOCOL.md` §3.9) beside what Google heard of the same speech: how soon each heard the user start, how long Google's final took after their voice stopped, every pause inside the turn, each sign of listening and how soon they talked again, voices with no words, and words with no voice. Any rule for acting on it can then be tried on chats already saved.

* **The model.** Silero VAD 6.3 (MIT license): the ONNX file the `silero-vad` package installs, run by `onnxruntime` on the CPU with one thread. Only the file is read, since importing the package would import torch. One copy of the model serves every chat, and each chat keeps its own state. It takes about 0.1 ms for each 32 ms of audio, under 0.5% of one core a chat. Both packages are in `requirements-web.txt`, so the backend image has to be rebuilt (`up --build`), and the backend doesn't start without them.
* **Start and stop.** A voice starts once 3 windows in a row (96 ms) are at least 0.5 likely to hold one, and is dated from the first of them. It stops once 10 windows in a row (320 ms) are below 0.35, and ends where its last voiced window did. A pause is measured from the silence itself, and one under 320 ms is never seen.
* **Words.** A voice has words when a final's word ends within 0.3 s of it, or an interim with new words reaches into it (in 5 local test chats, all 401 words ended within 0.24 s of a voice). One without words counts as noise once Google has finalized past it, or 3 s after it stopped. It was over the avatar when it overlaps the avatar's voice, from the client's `started` report to `finished` or a cut-off.
* **The turn.** It runs from the voice the turn's first word was said in to the voice its last word was. Google's first word often starts too early, so the turn starts with the voice, not the word.
* **When it runs.** In every chat but a study session's (`VOICE_IN_STUDY_SESSIONS`), because it saves the participant's pauses with each reply: switching it on there should come with a sentence in the data protection overview (`docs/system-details/`). A listening pause stops a voice and starts the model over. A voice alone never counts as using the chat (`consumers/processing/idle.py`).
* **If it fails.** Anything that goes wrong inside it is logged once (`Voice detection failed, so it is off for the rest of this chat.`), and it switches itself off for that chat, which goes on without it. Its records are then `null`.
* **What to watch.** Each saved reply logs one line (`[Voice] Heard their turn in 0.11s (Google's words: 0.58s), ...`). In debug mode the client gets `voice_activity` as each voice starts and stops.

<br>

TODO: 
* Could move all `.env` variables + google authorization config files into this directory


