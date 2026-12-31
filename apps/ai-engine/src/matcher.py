from dataclasses import dataclass
from typing import Literal, Sequence
from .reid import cosine_similarity


@dataclass(frozen=True)
class AuthorizedEmbedding:
    person_type: Literal["STAFF", "MUSICIAN"]
    person_id: str
    embedding: list[float]


@dataclass(frozen=True)
class BiometricMatch:
    person_type: Literal["STAFF", "MUSICIAN"]
    person_id: str
    confidence: float


class AuthorizedTeamMatcher:
    """
    Matches ONLY against explicitly consented, scheduled staff/musician embeddings
    loaded in volatile memory for the current session.
    If confidence < threshold, returns None so the person is safely treated as anonymous.
    """

    def __init__(self, threshold: float = 0.82) -> None:
        self.threshold = threshold

    def match(
        self,
        probe_embedding: Sequence[float] | None,
        candidates: Sequence[AuthorizedEmbedding],
    ) -> BiometricMatch | None:
        if not probe_embedding or not candidates:
            return None

        best: AuthorizedEmbedding | None = None
        best_score = -1.0
        for candidate in candidates:
            score = cosine_similarity(probe_embedding, candidate.embedding)
            if score > best_score:
                best_score = score
                best = candidate

        if best is None or best_score < self.threshold:
            return None

        return BiometricMatch(
            person_type=best.person_type,
            person_id=best.person_id,
            confidence=round(best_score, 4),
        )
