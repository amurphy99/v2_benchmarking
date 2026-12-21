"""Environment-backed settings for activity authoring, profiling, and live retrieval.

Activity consumers import this module directly. Environment values are read when
the module loads; importing it does not initialize services or database models.
"""
from decouple import config


# Offline activity-chat profiling. Keep database timestamps in UTC; freeze this local
# timezone on sessions/jobs so relative dates follow Indiana's EST/EDT calendar.
PROFILING_ENABLED          = config("PROFILING_ENABLED", default=True, cast=bool)
PROFILING_DEFAULT_TIMEZONE = config("PROFILING_DEFAULT_TIMEZONE", default="America/Indiana/Indianapolis")
PROFILING_MODEL            = config("PROFILING_MODEL", default=config("LLM_NAME", default="gemma-4-31B-it"))
PROFILING_REASONING_EFFORT = config("PROFILING_REASONING_EFFORT", default="high")
PROFILING_TIMEOUT_SEC      = config("PROFILING_TIMEOUT_SEC", default=180, cast=int)
PROFILING_MAX_TOKENS       = config("PROFILING_MAX_TOKENS", default=8192, cast=int)
PROFILING_CHUNK_CHARS      = config("PROFILING_CHUNK_CHARS", default=16000, cast=int)
PROFILING_LEASE_SEC        = config("PROFILING_LEASE_SEC", default=900, cast=int)
PROFILING_MAX_ATTEMPTS     = config("PROFILING_MAX_ATTEMPTS", default=4, cast=int)
PROFILING_RETRY_SEC        = config("PROFILING_RETRY_SEC", default=30, cast=int)

# Live profile lookups run beside the conversation, using the existing memory index.
PROFILE_RETRIEVAL_ENABLED = config("PROFILE_RETRIEVAL_ENABLED", default=True, cast=bool)
PROFILE_RETRIEVAL_LIMIT = config("PROFILE_RETRIEVAL_LIMIT", default=10, cast=int)
PROFILE_RETRIEVAL_MIN_SIMILARITY = config("PROFILE_RETRIEVAL_MIN_SIMILARITY", default=0.55, cast=float)
PROFILE_RETRIEVAL_REFRESH_SEC = config("PROFILE_RETRIEVAL_REFRESH_SEC", default=20, cast=float)

# Instruction compilation is offline authoring work, with its own inference budget.
ACTIVITY_COMPILER_ENABLED = config("ACTIVITY_COMPILER_ENABLED", default=True, cast=bool)
ACTIVITY_COMPILER_MODEL = config("ACTIVITY_COMPILER_MODEL", default=config("LLM_NAME", default="gemma-4-31B-it"))
ACTIVITY_COMPILER_REASONING_EFFORT = config("ACTIVITY_COMPILER_REASONING_EFFORT", default="high")
ACTIVITY_COMPILER_TIMEOUT_SEC = config("ACTIVITY_COMPILER_TIMEOUT_SEC", default=180, cast=int)
ACTIVITY_COMPILER_MAX_TOKENS = config("ACTIVITY_COMPILER_MAX_TOKENS", default=8192, cast=int)
ACTIVITY_COMPILER_LEASE_SEC = config("ACTIVITY_COMPILER_LEASE_SEC", default=600, cast=int)
ACTIVITY_COMPILER_MAX_ATTEMPTS = config("ACTIVITY_COMPILER_MAX_ATTEMPTS", default=3, cast=int)
ACTIVITY_COMPILER_RETRY_SEC = config("ACTIVITY_COMPILER_RETRY_SEC", default=30, cast=int)

