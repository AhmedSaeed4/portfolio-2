import os
import json
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import main
from test_security import request

GOOD = {"success": True, "hostname": "mizu-studio.pages.dev", "action": "nami_chat"}
ROUTES = ("/api/agent", "/api/agent/stream")


class VerificationTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, VERCEL="1", TURNSTILE_LOCAL_TEST="1",
                                     TURNSTILE_SECRET_KEY="mock-secret"))
        self.enterContext(patch.object(main, "GEMINI_API_KEY", "mock-key"))
        self.enterContext(patch.object(main.limiter, "acquire", return_value="test"))
        self.verify = self.enterContext(patch("turnstile.siteverify", return_value=GOOD))
        self.run = self.enterContext(patch.object(main.Runner, "run",
                                                   return_value=SimpleNamespace(final_output="ok")))
        self.stream = self.enterContext(patch.object(main.Runner, "run_streamed"))

    async def send(self, path, token="sample"):
        headers = {"x-turnstile-token": token} if token else {}
        return (await request(main.app, {"message": "hello"}, path=path, headers=headers))[0]

    async def test_required_before_both_runners(self):
        for route in ROUTES:
            for token in ("", "x" * 2049):
                self.assertEqual(await self.send(route, token), 403)
        self.verify.assert_not_called()
        for result in ({"success": False, "error-codes": ["timeout-or-duplicate"]},
                       {**GOOD, "action": "other"}, {**GOOD, "hostname": "other.example"},
                       {"success": True}, None):
            self.verify.return_value = result
            for route in ROUTES:
                self.assertEqual(await self.send(route), 403)
        self.run.assert_not_called()
        self.stream.assert_not_called()

    async def test_unavailable_fails_closed(self):
        self.verify.side_effect = TimeoutError()
        for route in ROUTES:
            self.assertEqual(await self.send(route), 503)
        self.verify.reset_mock()
        for key in ("", "1x0000000000000000000000000000000AA"):
            with patch.dict(os.environ, TURNSTILE_SECRET_KEY=key):
                self.assertEqual(await self.send(ROUTES[0]), 503)
        self.verify.assert_not_called()
        self.run.assert_not_called()
        self.stream.assert_not_called()

    async def test_verified_request_keeps_token_out_of_model(self):
        self.assertEqual(await self.send(ROUTES[0]), 200)
        self.verify.assert_awaited_once_with("mock-secret", "sample")
        self.assertEqual(self.run.call_args.kwargs["context"], [{"role": "user", "content": "hello"}])

    async def test_cors_allows_verification_header(self):
        status, headers, _ = await request(main.app, method="OPTIONS", headers={
            "origin": main.ALLOWED_ORIGINS[0], "access-control-request-method": "POST",
            "access-control-request-headers": "content-type,x-turnstile-token"})
        self.assertEqual(status, 200)
        self.assertIn(b"x-turnstile-token", headers[b"access-control-allow-headers"].lower())

    async def test_session_reuse_binding_and_fixed_expiry(self):
        origin = main.ALLOWED_ORIGINS[0]
        headers = {"origin": origin, "user-agent": "test", "x-forwarded-for": "192.0.2.1"}
        now = int(time.time())
        with patch("turnstile.time.time", return_value=now):
            status, meta, body = await request(main.app, {}, path="/api/agent/session",
                headers={**headers, "x-turnstile-token": "single-use"})
        self.assertEqual(status, 200)
        self.assertEqual(meta[b"cache-control"], b"no-store")
        self.run.assert_not_called()
        data = json.loads(body)
        self.assertEqual(data["expiresIn"], 900)
        token = data["session"]
        headers["x-chat-session"] = token
        for offset in (1, 899):
            with patch("turnstile.time.time", return_value=now + offset):
                self.assertEqual((await request(main.app, {"message": "Hi"}, headers=headers))[0], 200)
        for route in ROUTES:
            for change in ({"user-agent": "different"}, {"x-forwarded-for": "192.0.2.2"},
                           {"x-chat-session": token + "x"}, {"x-chat-session": ""}):
                self.assertEqual((await request(main.app, {"message": "Hi"}, path=route,
                                                headers={**headers, **change}))[0], 401)
            with patch("turnstile.time.time", return_value=now + 900):
                self.assertEqual((await request(main.app, {"message": "Hi"}, path=route,
                                                headers=headers))[0], 401)
        self.verify.assert_awaited_once()
        self.assertEqual(self.run.await_count, 2)
        self.stream.assert_not_called()

    async def test_session_requires_origin_and_verification(self):
        for headers in ({"origin": main.ALLOWED_ORIGINS[0]}, {"x-turnstile-token": "sample"}):
            status, _, _ = await request(main.app, {}, path="/api/agent/session", headers=headers)
            self.assertEqual(status, 403)
        self.verify.assert_not_called()
        self.run.assert_not_called()
