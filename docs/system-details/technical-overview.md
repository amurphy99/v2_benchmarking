# **Conversational Avatar System: Technical Overview**

Models and services used in the proposed joint English, German, and Greek speech study

Prepared by Andrew Murphy, DePaul University | PI: Dr. Casey C. Bennett  
**Last updated:** December 2026

---

Participants talk with an on-screen avatar in their web browser. Our server sends their speech to Google Cloud to be transcribed, passes the transcript to a large language model (LLM) at Indiana University to write the avatar's reply, and has Google Cloud turn that reply into speech. The sections below cover each service and model.

<img src="../images/study/participant-task-start.webp" width="700" alt="What a participant sees before a speech task starts: the avatar, the space for their task card, and a Start button">

## **Hosting (Google Cloud)**

Our server runs on a virtual machine in Google Cloud (Compute Engine). It keeps conversation transcripts in its own database, and session audio recordings are stored in Google Cloud Storage. All traffic to and from the server is encrypted (HTTPS/TLS), and Google Cloud encrypts all stored data by default.

Our Google Cloud account has accepted Google's [HIPAA Business Associate Addendum](https://cloud.google.com/terms/hipaa-baa) (signed on December 9, 2025), which governs how Google handles health data under US law. It covers every Google service named in this document: Compute Engine, Cloud Storage, Speech-to-Text, and Text-to-Speech ([Google's list of covered services](https://docs.cloud.google.com/docs/security/compliance/hipaa)).

## **Speech Recognition and Synthesis (Google Cloud)**

Speech-to-text (STT) receives the participant's voice as they speak and returns the text. Google processes this streamed audio in memory and does not store it or use it for anything else ([Google's data usage FAQ](https://docs.cloud.google.com/speech-to-text/docs/data-usage-faq)).

| Language              | Speech-to-text model    | Speech-to-text location             |
| --------------------- | ----------------------- | ----------------------------------- |
| English, US (`en-US`) | v2 API, `long` model    | USA (`us` multi-region)             |
| German (`de-DE`)      | v2 API, `long` model    | USA (`us` multi-region)             |
| Greek (`el-GR`)       | v1 API, `default` model | No fixed location (global endpoint) |

Text-to-speech receives only the avatar's replies, as text, and speaks them with one of [Google's Chirp 3: HD voices](https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types#list_of_all_supported_languages). Every language uses its own version of the same voice persona (`en-US-Chirp3-HD-`, `de-DE-Chirp3-HD-`, `el-GR-Chirp3-HD-`), so the avatar sounds like one speaker throughout.

> **Note:** The speech-to-text table above shows the setup we are moving to. As of December 8, 2026, English and German still use Google's older v1 API. They will move to v2 once our server's Google Cloud service account has the permission that v2 requires. Until then, their speech is processed through Google's global endpoint, which has no fixed location, as Greek speech already is. The current setup is:
>
> | Language              | Speech-to-text model        | Speech-to-text location             |
> | --------------------- | --------------------------- | ----------------------------------- |
> | English, US (`en-US`) | v1 API, `latest_long` model | No fixed location (global endpoint) |
> | German (`de-DE`)      | v1 API, `latest_long` model | No fixed location (global endpoint) |
> | Greek (`el-GR`)       | v1 API, `default` model     | No fixed location (global endpoint) |

## **Language Model (Indiana University)**

The avatar's replies are written by Gemma 4 31B (`gemma-4-31B-it`), an open model released by Google. We use it through [REALLMS](https://servicenow.iu.edu/kb?id=kb_article_view&sysparm_article=KB0027284), a closed LLM service hosted by our partner, Indiana University (IU), so the conversation text goes to IU, not to Google. The model receives only the text of the conversation: no audio, and no names or account details.

IU's REALLMS page states:

> This tool **has been approved** for use with [Critical research data](https://datamanagement.iu.edu/data-classifications/index.html) and [PHI](https://servicenow.iu.edu/kb?id=kb_article_view&sysparm_article=KB0023441).

Critical is the most sensitive of IU's four data classification levels. Model details are in the [REALLMS documentation](https://servicenow.iu.edu/kb?id=kb_article_view&sysparm_article=KB0027284#:~:text=Gemma4%2031B%20IT,Tensor%20type%3A%20BF16).

