"""
Use LLM calls to generate post-chat data.
--------------------------------------------------------------------------------
`backend.chat_app.services.llm.non_chat.post_chat_analysis`

The analysis is written in English for every chat. A chat that ran in another
language (`websocket/harnesses/languages.py`) has each call's instructions name
it, so the model reads the transcript as that language and still writes its
summary, topics, and reasons in English. The user's words it quotes stay as
they were said.

TODO: Maybe do some kind of thing here where if the thought fields are "FAILED",
      we know that was the default response, so switch to doing the original,
      algorithm-based methods for topics and emotions...

"""
import logging, time
logger = logging.getLogger(__name__)

# From this project
from ....services import logging_utils as lu
from ....services.logging_utils import RESET, BOLD, UNBOLD, LLM_MAIN
from ....config                 import USE_LLM
from ....websocket.harnesses.languages import SOURCE_CONTENT, ChatLanguage

# Import helper methods 
from .utils                          import to_transcript
from .instruct_wrapper               import InstructWrapper
from .response_models.chat_summary   import ChatSummaryTopics,  DEFAULT_TOPICS,    build_summary_topics_messages,  log_summary_response
from .response_models.chat_sentiment import ChatSentimentRisk,  DEFAULT_SENTIMENT, build_sentiment_messages,       log_sentiment_response
from .response_models.chat_risks     import ChatRiskAssessment, DEFAULT_RISK,      build_risk_assessment_messages, log_risk_response

# Load constants from the new endpoint
from ..endpoint import LLM_URL, API_KEY, MODEL_NAME, TEMPERATURE

# Config
DEFAULT_MODEL = "qwen2.5-3b" # TODO: Old cloud version used this...

# Default Response (empty transcript or local mode)
DEF_ANALYSIS = {"summary": "Empty chat", "topics": [], "sentiment_label": "neutral", "emotion_label": "neutral"}

# Ends each call's instructions for a chat that wasn't in English (`name`: the chat's language)
ANALYSIS_LANGUAGE_RULES = """
LANGUAGE:
- The conversation is in {name}. Read it as {name}, and write every field in English.
- The one exception is a quote of the user's words: keep it in {name}, exactly as they said it.
""".strip()


# ================================================================================
# Make all LLM queries for the post-chat analysis
# ================================================================================
async def post_chat_analysis(chat_messages, language: ChatLanguage, model: str = MODEL_NAME) -> dict[str, object]:
    # Skip endpoint requests when local testing explicitly selects the dummy LLM
    if not USE_LLM:
        logger.info(f"{LLM_MAIN}[LLM] {lu.RED}{BOLD}WARNING{UNBOLD}{LLM_MAIN} Post-chat analysis skipped while USE_LLM is false. {RESET}")
        return DEF_ANALYSIS

    # Prepare the transcript & handle empty chats
    transcript = to_transcript(chat_messages)
    
    if not transcript.strip():
        logger.info(f"{LLM_MAIN}[LLM] {lu.RED}{BOLD}WARNING{UNBOLD}{LLM_MAIN} Post-chat analysis attempted with empty chat. {RESET}")
        return DEF_ANALYSIS

    # Build formatted messages for each (system prompts are already included)
    msgs_summary   = build_summary_topics_messages (transcript)
    msgs_sentiment = build_sentiment_messages      (transcript)
    msgs_risk      = build_risk_assessment_messages(transcript)

    # A chat that wasn't in English: each call's instructions end by naming its language
    if language.content != SOURCE_CONTENT:
        rules = ANALYSIS_LANGUAGE_RULES.format(name=language.name)
        for messages in (msgs_summary, msgs_sentiment, msgs_risk): messages[0]["content"] = f"{messages[0]['content'].rstrip()}\n\n{rules}"

    # ================================================================================
    # Make LLM calls
    # ================================================================================
    # Initialize the client to use
    client = InstructWrapper.init_async_client()

    # --------------------------------------------------------------------------------
    # Call 1: Summary & Topics
    # --------------------------------------------------------------------------------
    t0 = time.time()
    summary_response: ChatSummaryTopics = await InstructWrapper.call_with_retries_async(
        client, model=model, response_model=ChatSummaryTopics, messages=msgs_summary, 
        temperature=TEMPERATURE, default=DEFAULT_TOPICS, name="summary",
    )
    t1 = time.time()
    log_summary_response(summary_response, t0, t1)

    # --------------------------------------------------------------------------------
    # Call 2: Sentiment & Emotions
    # --------------------------------------------------------------------------------
    # Emotions isn't used anywhere yet; comparing how it does vs. sentiment.
    t0 = time.time()
    sentiment_response: ChatSentimentRisk = await InstructWrapper.call_with_retries_async(
        client, model=model, response_model=ChatSentimentRisk, messages=msgs_sentiment, 
        temperature=TEMPERATURE, default=DEFAULT_SENTIMENT, name="sentiment",
    )
    t1 = time.time()
    log_sentiment_response(sentiment_response, t0, t1)

    # --------------------------------------------------------------------------------
    # Call 3: Risk Factors
    # --------------------------------------------------------------------------------
    t0 = time.time()
    risk_response: ChatRiskAssessment = await InstructWrapper.call_with_retries_async(
        client, model=model, response_model=ChatRiskAssessment, messages=msgs_risk, 
        temperature=TEMPERATURE, default=DEFAULT_RISK, name="risk_factors",
    )
    t1 = time.time()
    log_risk_response(risk_response, t0, t1)


    # Return a combined analysis object
    return {
        # Summary & Topics
        "summary" : summary_response.summary, 
        "topics"  : summary_response.topics,

        # Sentiment & Emotions 
        "sentiment" : sentiment_response.sentiment_label,
        "emotion"   : sentiment_response.  emotion_label,

        # Risk Factors
        "risk_rating" : risk_response.risk_level,
        "risk_quotes" : risk_response.quotes,
        "risk_reason" : risk_response.reason,
    }
