import json
import math
import uuid
from typing import Protocol, Sequence


def cosine_similarity(a: Sequence[float], b: Sequence[float]) -> float:
    if len(a) != len(b) or not a:
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


class ReidKeyValueStore(Protocol):
    def list_session_clusters(self, session_id: str) -> dict[str, list[float]]: ...
    def save_cluster(self, session_id: str, cluster_id: str, vector: list[float], ttl_seconds: int) -> None: ...


class InMemoryReidStore:
    """Thread-safe fallback store for tests and single-node dry runs."""

    def __init__(self) -> None:
        self._data: dict[str, dict[str, list[float]]] = {}

    def list_session_clusters(self, session_id: str) -> dict[str, list[float]]:
        return dict(self._data.get(session_id, {}))

    def save_cluster(self, session_id: str, cluster_id: str, vector: list[float], ttl_seconds: int) -> None:
        self._data.setdefault(session_id, {})[cluster_id] = list(vector)


class RedisReidStore:
    """
    Ephemeral Redis-backed store shared across Entrance 1 and Entrance 2.
    LGPD: Keys strictly use TTL and prefix `reid:<session_id>:*` so NestJS purges
    all visitor appearance vectors automatically when the service session closes.
    Zero photos and zero facial templates are ever stored here.
    """

    def __init__(self, redis_client) -> None:
        self._redis = redis_client

    def list_session_clusters(self, session_id: str) -> dict[str, list[float]]:
        clusters: dict[str, list[float]] = {}
        pattern = f"reid:{session_id}:*"
        for key in self._redis.scan_iter(match=pattern, count=200):
            key_str = key.decode("utf-8") if isinstance(key, bytes) else key
            cluster_id = key_str.split(":", 2)[2]
            raw = self._redis.get(key_str)
            if raw:
                clusters[cluster_id] = json.loads(raw)
        return clusters

    def save_cluster(self, session_id: str, cluster_id: str, vector: list[float], ttl_seconds: int) -> None:
        key = f"reid:{session_id}:{cluster_id}"
        self._redis.set(key, json.dumps(vector), ex=ttl_seconds)


class AnonymousSessionReid:
    """
    Cross-camera anonymous ReID deduplicator scoped strictly to one service session.
    """

    def __init__(self, store: ReidKeyValueStore, threshold: float = 0.78, ttl_seconds: int = 14400) -> None:
        self._store = store
        self.threshold = threshold
        self.ttl_seconds = ttl_seconds

    def resolve_cluster(self, session_id: str, appearance_vector: Sequence[float]) -> tuple[str, bool, float]:
        """
        Matches an ephemeral appearance descriptor against existing clusters for THIS session.
        Returns (cluster_id, matched_existing, best_similarity).
        """
        existing = self._store.list_session_clusters(session_id)
        best_id: str | None = None
        best_sim = -1.0

        for cid, vec in existing.items():
            sim = cosine_similarity(appearance_vector, vec)
            if sim > best_sim:
                best_sim = sim
                best_id = cid

        if best_id is not None and best_sim >= self.threshold:
            return best_id, True, round(best_sim, 4)

        new_id = f"anon-{uuid.uuid4().hex[:16]}"
        self._store.save_cluster(session_id, new_id, [round(float(v), 5) for v in appearance_vector], self.ttl_seconds)
        return new_id, False, round(max(0.0, best_sim), 4)
