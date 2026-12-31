import os
import redis
from fastapi import FastAPI
from pydantic import BaseModel
from .reid import AnonymousSessionReid, InMemoryReidStore, RedisReidStore
from .client import NestApiClient

app = FastAPI(title="ChurchCount AI — Motor de Visão Computacional", version="1.0.0")

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379")
API_BASE_URL = os.getenv("API_BASE_URL", "http://localhost:3001/api/v1")
HMAC_SECRET = os.getenv("AI_ENGINE_HMAC_SECRET", "dev_ai_engine_hmac_secret_replace_in_production")
REID_THRESHOLD = float(os.getenv("REID_MATCH_THRESHOLD", "0.78"))
REID_TTL = int(os.getenv("AI_REID_DEFAULT_TTL_SECONDS", "14400"))


def _build_reid() -> AnonymousSessionReid:
    try:
        r = redis.from_url(REDIS_URL, socket_connect_timeout=1.5)
        r.ping()
        return AnonymousSessionReid(RedisReidStore(r), threshold=REID_THRESHOLD, ttl_seconds=REID_TTL)
    except Exception:
        return AnonymousSessionReid(InMemoryReidStore(), threshold=REID_THRESHOLD, ttl_seconds=REID_TTL)


reid_engine = _build_reid()
api_client = NestApiClient(API_BASE_URL, HMAC_SECRET)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "churchcount-ai-engine",
        "reidThreshold": REID_THRESHOLD,
        "reidTtlSeconds": REID_TTL,
        "visitorBiometricsStored": False,
    }


class SimulatedPassage(BaseModel):
    churchId: str
    serviceSessionId: str
    entranceId: str
    cameraId: str
    externalEventId: str
    trackerId: str
    direction: str = "IN"
    visualCategoryHint: str = "ADULT"
    visualConfidence: float = 0.92
    appearanceVector: list[float]
    matchedPersonType: str | None = None
    matchedPersonId: str | None = None
    matchConfidence: float | None = None


@app.post("/pipelines/dispatch-detection")
async def dispatch_detection(item: SimulatedPassage):
    """Resolves anonymous session ReID cluster in Redis and dispatches HMAC-signed event to NestJS."""
    cluster_id, matched_existing, sim = reid_engine.resolve_cluster(item.serviceSessionId, item.appearanceVector)
    payload = {
        "churchId": item.churchId,
        "serviceSessionId": item.serviceSessionId,
        "entranceId": item.entranceId,
        "cameraId": item.cameraId,
        "externalEventId": item.externalEventId,
        "trackerId": item.trackerId,
        "reidClusterId": cluster_id,
        "direction": item.direction,
        "visualCategoryHint": item.visualCategoryHint,
        "visualConfidence": item.visualConfidence,
        "matchedPersonType": item.matchedPersonType,
        "matchedPersonId": item.matchedPersonId,
        "matchConfidence": item.matchConfidence,
    }
    api_resp = await api_client.send_detection(payload)
    return {
        "reid": {"clusterId": cluster_id, "matchedExisting": matched_existing, "similarity": sim},
        "apiResponse": api_resp,
    }
