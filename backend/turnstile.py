"""Verify chat requests before invoking either Gemini model."""
import asyncio
import os
import hmac
import secrets
import time
from security import client_ip

import httpx2
from fastapi import HTTPException, Request

SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
TEST_SECRET = "1x0000000000000000000000000000000AA"


async def siteverify(secret: str, token: str) -> dict:
    async with httpx2.AsyncClient(timeout=4) as client:
        response = await client.post(SITEVERIFY, data={"secret": secret, "response": token})
        response.raise_for_status()
        return response.json()


async def verify_turnstile(request: Request) -> None:
    token = request.headers.get("x-turnstile-token", "").strip()
    if not token or len(token) > 2048 or not token.isascii():
        raise HTTPException(403, "Chat verification failed")

    secret = verification_secret(request)
    try:
        async with asyncio.timeout(5):
            result = await siteverify(secret, token)
    except (httpx2.HTTPError, TimeoutError, ValueError):
        raise HTTPException(503, "Chat verification unavailable") from None
    if not isinstance(result, dict) or result.get("success") is not True:
        raise HTTPException(403, "Chat verification failed")
    # Cloudflare's dummy keys return synthetic hostname/action fields.
    if secret != TEST_SECRET and (result.get("hostname") != "mizu-studio.pages.dev"
                      or result.get("action") != "nami_chat"):
        raise HTTPException(403, "Chat verification failed")


SESSION_SECONDS = 900
# Never sign with Cloudflare's publicly known development key.
_LOCAL_KEY = secrets.token_bytes(32)


def verification_secret(request: Request) -> str:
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
    return secret


def signature(request: Request, payload: str) -> str:
    secret = verification_secret(request)
    key = _LOCAL_KEY if secret == TEST_SECRET else hmac.digest(
        secret.encode(), b"mizu/nami/session-signing/v1", "sha256"
    )
    # Stateless across Vercel functions. No raw client identifiers in the token.
    context = "\0".join((payload, request.headers.get("origin", ""),
                         request.headers.get("user-agent", ""), client_ip(request)))
    return hmac.digest(key, context.encode(), "sha256").hex()


def issue_session(request: Request) -> dict:
    payload = f"{int(time.time()) + SESSION_SECONDS}.{secrets.token_hex(16)}"
    return {"session": f"{payload}.{signature(request, payload)}", "expiresIn": SESSION_SECONDS}


async def verify_chat(request: Request) -> None:
    token = request.headers.get("x-chat-session")
    if token is None:
        # Existing tabs can still submit a fresh single-use Turnstile token.
        await verify_turnstile(request)
        return
    if len(token) <= 128 and token.isascii():
        payload, _, tag = token.rpartition(".")
        expires, _, nonce = payload.partition(".")
        if (len(expires) == 10 and expires.isdigit() and len(nonce) == 32
                and 0 < int(expires) - int(time.time()) <= SESSION_SECONDS
                and hmac.compare_digest(signature(request, payload), tag)):
            return
    raise HTTPException(401, "Chat session expired or invalid")
