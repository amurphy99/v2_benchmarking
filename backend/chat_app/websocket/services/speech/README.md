# Speech System // Speech Services <br> `backend/chat_app/websocket/services/speech/..`

Contains all functionality for speech-to-text (STT) and text-to-speech (TTS) for the project. Main entry point methods are:
* **STT:** `speech.stt.speechProvider.SpeechToTextProvider` (class instantiation; reused). Google ends a stream after 305 seconds, so a stream that has run for 4 minutes hands over to a fresh one at the next quiet moment (`STT_ROTATE_AFTER_SEC`).
* **TTS:** `speech.tts.tts_streaming.synthesize_and_stream_tts` (function call; once per utterance). It speaks the response one sentence at a time, sending each sentence's audio as soon as Google returns it. Each Google call runs on a worker thread of its own (`thread_sensitive=False`), not Django's one shared thread, so no chat's database calls wait out a synthesis. Its `on_piece` callback gets each piece's text and audio just before the audio is sent; `websocket/services/reply_cut_off.py` keeps them, so a reply whose audio is cut off can be trimmed to the words the user heard. Google returns no word times, so those words are an estimate from where the voice is in each piece's audio.

Specifically, we are currently using `Google Cloud STT v1` and `Google Cloud TTS` (NOT Gemini) for each.

<br>

TODO: 
* Could move all `.env` variables + google authorization config files into this directory


