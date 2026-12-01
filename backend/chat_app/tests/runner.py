"""
Run the backend tests with every LLM request refused, failing the test that made it.
--------------------------------------------------------------------------------
`backend.chat_app.tests.runner`

The test suite never calls the LLM: every test replaces the API its code uses.
Each LLM client sends its requests through `httpx` (the OpenAI client under
every chat type's calls, and `services/llm/llama_api.py`), and nothing else in
the backend does, so this runner refuses every `httpx` request while the tests
run.

A refused request alone doesn't fail a test: most LLM calls have a specified
fallback (a failed reply check lets the reply out), so the code goes on and the
test can still pass. The runner keeps each request it refused, and fails the
test that was running when it was made. A request made while no test was
running (in a class's setup, or from background work that outlived its test)
fails the run.

NOTE: `settings.TEST_RUNNER` names this runner, so `manage.py test` always uses
      it. A run with `--parallel` builds its results in worker processes, where
      the runner's result class isn't used, so run the suite without it.

"""
from __future__ import annotations
from typing     import Any

import sys, unittest

import httpx

from django.test.runner import DiscoverRunner

# The error a refused request raises, and the one its test fails with (`requests`: "POST /v1/...", each once)
BLOCKED_MESSAGE = "Tests never call the LLM: replace the API this code uses ({count} refused: {requests})"


# Raised in place of an LLM request, and the error its test fails with
class LLMRequestBlocked(RuntimeError):
    pass


# --------------------------------------------------------------------------------
# Refused Requests
# --------------------------------------------------------------------------------
# The requests refused so far, by the test that was running (None: no test was)
class _Refused:
    current : unittest.TestCase | None    = None
    by_test : dict[str | None, list[str]] = {}

    # Record one refused request, and return the error the caller gets
    @classmethod
    def record(cls, request: httpx.Request) -> LLMRequestBlocked:
        refused = f"{request.method} {request.url.path}"
        cls.by_test.setdefault(None if (cls.current is None) else cls.current.id(), []).append(refused)
        return LLMRequestBlocked(_blocked_message([refused]))

# The error for some refused requests
def _blocked_message(refused: list[str]) -> str:
    return BLOCKED_MESSAGE.format(count=len(refused), requests=", ".join(dict.fromkeys(refused)))

# Refuse a request from either `httpx` client
def _refuse_sync(client: httpx.Client, request: httpx.Request, **kwargs: Any) -> httpx.Response:
    raise _Refused.record(request)

async def _refuse_async(client: httpx.AsyncClient, request: httpx.Request, **kwargs: Any) -> httpx.Response:
    raise _Refused.record(request)


# --------------------------------------------------------------------------------
# Test Results
# --------------------------------------------------------------------------------
# Fail each test that made a request, even one its code caught and went on from
class _FailsLLMRequests:
    def startTest(self, test: unittest.TestCase) -> None:
        _Refused.current = test
        super().startTest(test)

    def stopTest(self, test: unittest.TestCase) -> None:
        refused = _Refused.by_test.pop(test.id(), [])
        if refused:
            error = LLMRequestBlocked(_blocked_message(refused))
            self.addError(test, (LLMRequestBlocked, error, None))
        _Refused.current = None
        super().stopTest(test)


# ================================================================================
# No-LLM Test Runner
# ================================================================================
# Django's test runner, with every LLM request refused and its test failed
class NoLLMTestRunner(DiscoverRunner):
    # Refuse requests from both clients for the whole run
    def setup_test_environment(self, **kwargs: Any) -> None:
        super().setup_test_environment(**kwargs)
        self._sends = (httpx.Client.send, httpx.AsyncClient.send)
        httpx.Client.send, httpx.AsyncClient.send = _refuse_sync, _refuse_async

    # Put the clients back
    def teardown_test_environment(self, **kwargs: Any) -> None:
        httpx.Client.send, httpx.AsyncClient.send = self._sends
        super().teardown_test_environment(**kwargs)

    # Results that fail a test for its LLM requests (on top of Django's own result type)
    def get_resultclass(self) -> type[unittest.TextTestResult]:
        base = super().get_resultclass() or unittest.TextTestResult
        return type("NoLLMTestResult", (_FailsLLMRequests, base), {})

    # A request made while no test was running fails the run too
    def suite_result(self, suite: unittest.TestSuite, result: unittest.TestResult, **kwargs: Any) -> int:
        stray = _Refused.by_test.pop(None, [])
        if stray: sys.stderr.write(f"LLM requests made outside any test. {_blocked_message(stray)}\n")
        return super().suite_result(suite, result, **kwargs) + (1 if stray else 0)
