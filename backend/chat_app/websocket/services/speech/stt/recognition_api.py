"""
Google's two streaming speech recognition APIs, behind one interface.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.services.speech.stt.recognition_api`

A chat's language picks the API that recognizes it (`harnesses/languages.py`).
The STT provider owns the audio queue and every stream's lifecycle, and asks
its API for the three things that differ between the two: the client and its
settings, the requests one stream sends, and where a result keeps its end time
and its word times.

* `RecognitionV2` runs the `chirp_2` model for English and German. A v2 stream
  names its recognizer and settings in its first request, and the audio follows.
* `RecognitionV1` recognizes Greek with the `default` model. Neither v2 model
  that knows Greek streams it with word times, which the word timestamps saved
  with every chat depend on. The `default` model writes no punctuation.

Either API ends a stream after about five minutes, so the provider's own stream
rotation applies to both.

"""
from __future__ import annotations
from datetime   import timedelta
from typing     import Any, Iterable, Iterator, Protocol, TYPE_CHECKING

from google                         import auth as google_auth
from google.api_core.client_options import ClientOptions
from google.cloud                   import speech, speech_v2
from google.cloud.speech_v2.types   import cloud_speech

if TYPE_CHECKING: from ....harnesses.languages import ChatLanguage

# The PCM format every stream carries, 16-bit mono (`processing/audio.py` refuses any other)
STT_SAMPLE_RATE_HZ = 16_000
STT_AUDIO_CHANNELS = 1

# Where the v2 model runs (`chirp_2` is offered in single regions, each with an endpoint of its own)
STT_V2_LOCATION = "us-central1"

# Most audio one v2 request carries (Google refuses over 25 KB; an even count keeps samples whole)
STT_V2_MAX_REQUEST_BYTES = 25_000


# What the STT provider asks of the API that recognizes its chat's language
class RecognitionAPI(Protocol):
    # One stream's responses for the audio it is fed (the stream ends when the audio does)
    def responses(self, audio: Iterable[bytes]) -> Iterable[Any]: ...

    # How far into the stream's audio a result reaches (None when Google gives no time)
    def result_end(self, result: Any) -> timedelta | None: ...

    # When one recognized word starts and ends, from the start of the stream's audio
    def word_times(self, word: Any) -> tuple[timedelta, timedelta]: ...


# ================================================================================
# Recognition API
# ================================================================================
# The API that recognizes one language, with its client and stream settings built
def recognition_api(language: ChatLanguage) -> RecognitionAPI:
    return RecognitionV2(language) if (language.stt_api == "v2") else RecognitionV1(language)


# --------------------------------------------------------------------------------
# Speech-to-Text v2
# --------------------------------------------------------------------------------
# Streams to the v2 API's regional endpoint (a stream's first request carries its settings)
class RecognitionV2:
    # Build the regional client, and the settings every stream opens with
    def __init__(self, language: ChatLanguage) -> None:
        # The recognizer's path names the project the credentials belong to
        credentials, project = google_auth.default()
        if project is None: raise RuntimeError("The Google credentials name no project, which a Speech-to-Text v2 recognizer path needs")

        self._client     = speech_v2.SpeechClient(credentials=credentials, client_options=ClientOptions(api_endpoint=f"{STT_V2_LOCATION}-speech.googleapis.com"))
        self._recognizer = f"projects/{project}/locations/{STT_V2_LOCATION}/recognizers/_"
        self._config     = cloud_speech.StreamingRecognitionConfig(
            config = cloud_speech.RecognitionConfig(
                explicit_decoding_config = cloud_speech.ExplicitDecodingConfig(
                    encoding            = cloud_speech.ExplicitDecodingConfig.AudioEncoding.LINEAR16,
                    sample_rate_hertz   = STT_SAMPLE_RATE_HZ,
                    audio_channel_count = STT_AUDIO_CHANNELS,
                ),
                language_codes = [language.code],
                model          = language.stt_model,
                features       = cloud_speech.RecognitionFeatures(
                    enable_automatic_punctuation = language.stt_punctuation,
                    enable_word_time_offsets     = True,  # Word-level timestamps
                ),
            ),
            streaming_features = cloud_speech.StreamingRecognitionFeatures(interim_results=True),
        )

    # One stream's responses for the audio it is fed
    def responses(self, audio: Iterable[bytes]) -> Iterable[Any]:
        return self._client.streaming_recognize(requests=self._requests(audio))

    # The stream's requests: its recognizer and settings first, then the audio in pieces Google accepts
    def _requests(self, audio: Iterable[bytes]) -> Iterator[cloud_speech.StreamingRecognizeRequest]:
        yield cloud_speech.StreamingRecognizeRequest(recognizer=self._recognizer, streaming_config=self._config)
        for chunk in audio:
            for start in range(0, len(chunk), STT_V2_MAX_REQUEST_BYTES):
                yield cloud_speech.StreamingRecognizeRequest(audio=chunk[start:start + STT_V2_MAX_REQUEST_BYTES])

    # A v2 result's end time, and a word's times
    def result_end(self, result: Any) -> timedelta | None:              return result.result_end_offset
    def word_times(self, word:   Any) -> tuple[timedelta, timedelta]:   return word.start_offset, word.end_offset


# --------------------------------------------------------------------------------
# Speech-to-Text v1
# --------------------------------------------------------------------------------
# Streams to the v1 API, which takes a stream's settings beside its audio requests
class RecognitionV1:
    # Build the client, and the settings every stream opens with
    def __init__(self, language: ChatLanguage) -> None:
        self._client = speech.SpeechClient()
        self._config = speech.StreamingRecognitionConfig(
            config = speech.RecognitionConfig(
                encoding                     = speech.RecognitionConfig.AudioEncoding.LINEAR16,
                sample_rate_hertz            = STT_SAMPLE_RATE_HZ,
                language_code                = language.code,
                model                        = language.stt_model,
                enable_automatic_punctuation = language.stt_punctuation,
                enable_spoken_punctuation    = language.stt_punctuation,  # TODO: Maybe should be false? ("how are you question mark" -> "how are you?")
                enable_word_time_offsets     = True,                      # Word-level timestamps
            ),
            interim_results = True,
        )

    # One stream's responses for the audio it is fed
    def responses(self, audio: Iterable[bytes]) -> Iterable[Any]:
        requests = (speech.StreamingRecognizeRequest(audio_content=chunk) for chunk in audio)
        return self._client.streaming_recognize(config=self._config, requests=requests)

    # A v1 result's end time, and a word's times
    def result_end(self, result: Any) -> timedelta | None:              return result.result_end_time
    def word_times(self, word:   Any) -> tuple[timedelta, timedelta]:   return word.start_time, word.end_time
