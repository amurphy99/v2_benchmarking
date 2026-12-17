# Speech System // LLM Services <br> `backend/chat_app/services/llm/..`

Various LLM wrapper classes as well as utilities.

```diff
llm/
 ├── chat_utilities.py          # Methods for formatting live-chat turns and getting responses
 ├── dummy_LLM.py               # Dummy LLM class for offline testing
 ├── endpoint.py                # Help handle API keys and query locations
 ├── llama_api.py               # Legacy LLM wrapper for prompt-formatted live chats
 ├── structured_api.py          # Retrying structured-output client the chat types' LLM calls share
 │
+└── non_chat/                  # Utilities for non-chat LLM calls
     ├── instruct_wrapper.py    # Structure generation wrapper class 
     ├── utils.py               # Misc. utilities
     └── post_chat_analysis.py  # Use the instruct wrapper to generate post-chat analysis 
         ├── chat_summary.py    # Generate a chat summary & get the topics
         ├── chat_sentiment.py  # Get emotion and sentiment labels for a chat
         └── chat_risks.py      # Assess if there were any caregiver-relevant risk signals during a chat
```

Each chat type's own LLM code (its prompts, response models, and API clients) lives with
its harness in `websocket/harnesses/` (see that README). `chat_utilities.get_LLM_response`
is the single-stage reply the `unguided` chat type uses, through the client `config.py`
creates: `CognibotAPI` (`websocket/harnesses/unguided/cognibot_api.py`), or `DummyLLM`
when `USE_LLM=false`.

`structured_api.StructuredAPI` sends one instructor request (JSON_SCHEMA mode) and retries it
a set number of times before raising its subclass's own error type. The OpenAI client under it
never retries on its own (`max_retries=0`), so a timed-out or rate-limited request comes straight
back to that loop, which logs every failed try; the library's default retried without a log
line and waited out a 429's `retry-after` (60 s from the hosted endpoint). A request can also ask
the endpoint to skip the model's thinking (`thinking=False`). Every chat type's API client
(`active_listening`, `map_task`, `speech_elicitation`, and the one `cooperative_planning` and
`negotiation` share) and the reply
check's (`harnesses/features/reply_gate/`) subclass it.

Every prompt is written in English, and a chat runs in one language
(`websocket/harnesses/README.md`, "Languages"), so each call is told which. `StructuredAPI._request`
takes the chat's language, and for a chat that isn't in English adds that language's rules to the
end of the call's instructions, inside its one system message. `non_chat/post_chat_analysis.py`
takes it too: `ChatService.close_session` passes the language the session's run recorded (US
English for a chat without a run), and a German or Greek chat has each of the analysis's three
calls name that language. The analysis still writes in English, and quotes the user's words as
they were said.

The analysis runs only for a participant whose `Profile.run_post_chat_analysis` is on (the
default; staff switch it on the admin Participants page). With it off, `close_session` makes no
LLM call and guesses nothing locally either: the session closes with no summary, topics,
sentiment, emotion, risk, or album picture, and still records its task type.

Both `StructuredAPI._request` and `get_LLM_response` time each call, retries included, under
its label (`services/step_timing.py`). Inside a reply attempt the call becomes a step of that
reply's timing (`websocket/services/reply_timing.py`); outside one, nothing is kept.
