import hashlib
import hmac
import json
import time
from typing import Any
import httpx


def sign_payload(raw_body: str, secret: str, timestamp_ms: int | None = None) -> tuple[str, str]:
    ts = str(timestamp_ms if timestamp_ms is not None else int(time.time() * 1000))
    sig = hmac.new(secret.encode("utf-8"), f"{ts}.{raw_body}".encode("utf-8"), hashlib.sha256).hexdigest()
    return ts, sig


class NestApiClient:
    """
    Sends HMAC-SHA256 signed detection events to the decoupled NestJS backend.
    Uses idempotent externalEventId so retries never double-count.
    """

    def __init__(self, api_base_url: str, hmac_secret: str, timeout_s: float = 10.0) -> None:
        self.endpoint = f"{api_base_url.rstrip('/')}/counting/ai-events"
        self.hmac_secret = hmac_secret
        self.timeout_s = timeout_s

    async def send_detection(self, payload: dict[str, Any]) -> dict[str, Any]:
        raw_body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
        timestamp, signature = sign_payload(raw_body, self.hmac_secret)
        headers = {
            "Content-Type": "application/json",
            "x-ai-timestamp": timestamp,
            "x-ai-signature": signature,
        }
        async with httpx.AsyncClient(timeout=self.timeout_s) as client:
            resp = await client.post(self.endpoint, content=raw_body.encode("utf-8"), headers=headers)
            resp.raise_for_status()
            return resp.json()
