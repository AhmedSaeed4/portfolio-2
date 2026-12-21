"""Verify chat requests before invoking either Gemini model."""
import asyncio
import os

import httpx2
from fastapi import HTTPException, Request

SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
TEST_SECRET = "1x0000000000000000000000000000000AA"


async def siteverify(secret: str, token: str) -> dict:
    async with httpx2.AsyncClient(timeout=4) as client:
        response = await client.post(SITEVERIFY, data={"secret": secret, "response": token})
        response.raise_for_status()
        return response.json()


async def verify_chat(request: Request) -> None:
    token = request.headers.get("x-turnstile-token", "").strip()
    if not token or len(token) > 2048 or not token.isascii():
        raise HTTPException(403, "Chat verification failed")

    local = (
        os.getenv("TURNSTILE_LOCAL_TEST") == "1"
        and not os.getenv("VERCEL")
        and request.client is not None
        and request.client.host in {"127.0.0.1", "::1"}
        and request.url.hostname in {"localhost", "127.0.0.1", "::1"}
    )
    secret = TEST_SECRET if local else os.getenv("TURNSTILE_SECRET_KEY", "").strip()
    if not secret or (not local and secret.startswith(("1x", "2x", "3x"))):
        raise HTTPException(503, "Chat verification unavailable")
    try:
        async with asyncio.timeout(5):
            result = await siteverify(secret, token)
    except (httpx2.HTTPError, TimeoutError, ValueError):
        raise HTTPException(503, "Chat verification unavailable") from None
    if not isinstance(result, dict) or result.get("success") is not True:
        raise HTTPException(403, "Chat verification failed")
    # Cloudflare's dummy keys return synthetic hostname/action fields.
    if not local and (result.get("hostname") != "mizu-studio.pages.dev"
                      or result.get("action") != "nami_chat"):
        raise HTTPException(403, "Chat verification failed")
