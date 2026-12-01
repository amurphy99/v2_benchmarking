# Speech System // Speech Services <br> `backend/chat_app/websocket/services/speech/..`

Contains all functionality for speech-to-text (STT) and text-to-speech (TTS) for the project. Main entry point methods are:
* **STT:** `speech.stt.speechProvider.SpeechToTextProvider` (class instantiation; reused). Google ends a stream after about five minutes, so a stream that has run for 4 minutes hands over to a fresh one at the next quiet moment (`STT_ROTATE_AFTER_SEC`). The chat's language picks which of Google's two APIs recognizes it (`speech.stt.recognition_api`, below).
* **TTS:** `speech.tts.tts_streaming.synthesize_and_stream_tts` (function call; once per utterance). It speaks the response one sentence at a time, sending each sentence's audio as soon as Google returns it. Each Google call runs on a worker thread of its own (`thread_sensitive=False`), not Django's one shared thread, so no chat's database calls wait out a synthesis. Its `on_piece` callback gets each piece's text and audio just before the audio is sent; `websocket/services/reply_cut_off.py` keeps them, so a reply whose audio is cut off can be trimmed to the words the user heard. Google returns no word times, so those words are an estimate from where the voice is in each piece's audio.

Specifically, we are currently using `Google Cloud Speech-to-Text` (v2, and v1 for Greek) and `Google Cloud TTS` (NOT Gemini).

<br>

## Languages

A chat is recognized and spoken in one language, the one its harness was built with (`websocket/harnesses/README.md`, "Languages"). Each language's settings are one row of `CHAT_LANGUAGES` in `websocket/harnesses/languages.py`:

| Language | Speech-to-Text | Model | Punctuation | Voice |
|---|---|---|---|---|
| `en-US`, `en-GB`, `de-DE` | v2, at `us-central1-speech.googleapis.com` | `chirp_2` | Yes | `<tag>-Chirp3-HD-Algenib` |
| `el-GR` | v1 | `default` | No | `el-GR-Chirp3-HD-Algenib` |

* **Two recognition APIs, one provider.** `speech.stt.recognition_api` puts both behind one interface: the client and its settings, the requests one stream sends (a v2 stream names its recognizer and settings in its first request, and takes at most 25 KB of audio in each one after), and where a result keeps its end time and its word times. `SpeechToTextProvider` owns the queue, the barriers, and the stream rotation either way, so both give the chat the same interims, finals, and word timestamps.
* **Why Greek is on v1.** No v2 model streams Greek with word times: `chirp_2` streams only a short list of languages, without Greek, and `chirp_3` returns no word times while streaming. Word times are saved with every chat and time the avatar's turn-taking, so Greek uses v1's only Greek model. It writes no punctuation, and in a test with synthesized speech it took 1.6 to 2.5 s after the speech ended to finalize an utterance over quiet room noise (English took 0.6 to 0.7 s), and never finalized one over pure digital silence.
* **The v2 API needs its own permission.** The service account must hold the `Cloud Speech Client` role (`roles/speech.client`): v2 checks `speech.recognizers.recognize`, which v1 never did. Without it every English and German stream fails with a 403, logged by the STT worker. The recognizer path is built from the credentials' own project.
* **One voice for every language.** `TTS_PERSONA` names one Chirp 3: HD voice, which Google offers in every language here, so the avatar sounds like the same speaker in each. It is a placeholder until the study picks its voice: change that one name to try another.
* **Sentences.** A response is split into sentences at the marks its language ends them on (`ChatLanguage.sentence_ends`): Greek also ends a question with ";".

<br>

TODO: 
* Could move all `.env` variables + google authorization config files into this directory


