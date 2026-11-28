"""Limitation des tentatives de connexion.

- Par compte : MAX_FAILURES échecs consécutifs → blocage LOCK_SECONDS (colonnes users.failed_login_count
  et users.locked_until, voir routers/auth.py). Remise à zéro après une connexion réussie.
- Par identifiant inconnu : même règle, tenue en mémoire, pour que la réponse soit identique
  que le compte existe ou non (pas d'énumération des identifiants).
- Par adresse IP : IP_LIMIT tentatives (réussies ou non) par fenêtre glissante de IP_WINDOW_SECONDS.

L'état en mémoire suffit pour une seule instance de l'API ; il est perdu au redémarrage.
"""
import math
import threading
import time
from collections import deque

from app.errors import AppError

MAX_FAILURES = 5
LOCK_SECONDS = 15 * 60
IP_LIMIT = 20
IP_WINDOW_SECONDS = 10 * 60
_MAX_TRACKED_KEYS = 10_000  # borne mémoire (identifiants inconnus / IP distinctes)

_clock = time.monotonic  # remplacé dans les tests
_lock = threading.Lock()
_ip_hits: dict[str, deque[float]] = {}
_unknown: dict[str, tuple[int, float]] = {}  # identifiant inconnu → (échecs, bloqué jusqu'à)


def too_many_attempts(retry_after: float) -> AppError:
    """Réponse 429 unique, quelle que soit la cause (compte, identifiant inconnu ou IP)."""
    seconds = max(1, math.ceil(retry_after))
    minutes = math.ceil(seconds / 60)
    delay = "1 minute" if minutes <= 1 else f"{minutes} minutes"
    return AppError(
        429, "too_many_attempts",
        f"Trop de tentatives de connexion. Réessayez dans {delay}.",
        {"retry_after": seconds}, headers={"Retry-After": str(seconds)},
    )


def check_ip(ip: str) -> None:
    """Compte une tentative pour cette IP ; lève 429 au-delà de la limite."""
    now = _clock()
    with _lock:
        hits = _ip_hits.get(ip)
        if hits is None:
            if len(_ip_hits) >= _MAX_TRACKED_KEYS:
                _purge(now)
            hits = _ip_hits[ip] = deque()
        while hits and hits[0] <= now - IP_WINDOW_SECONDS:
            hits.popleft()
        if len(hits) >= IP_LIMIT:
            raise too_many_attempts(hits[0] + IP_WINDOW_SECONDS - now)
        hits.append(now)


def check_unknown(username: str) -> None:
    """Identifiant inconnu : 429 s'il est « bloqué », comme le serait un vrai compte."""
    now = _clock()
    with _lock:
        _, until = _unknown.get(username, (0, 0.0))
        if until > now:
            raise too_many_attempts(until - now)


def fail_unknown(username: str) -> None:
    now = _clock()
    with _lock:
        count, until = _unknown.get(username, (0, 0.0))
        if until and until <= now:  # blocage expiré : on repart de zéro
            count = 0
        if username not in _unknown and len(_unknown) >= _MAX_TRACKED_KEYS:
            _purge(now)
        count += 1
        _unknown[username] = (count, now + LOCK_SECONDS if count >= MAX_FAILURES else 0.0)


def _purge(now: float) -> None:
    for ip in [k for k, v in _ip_hits.items() if not v or v[-1] <= now - IP_WINDOW_SECONDS]:
        del _ip_hits[ip]
    for name in [k for k, (_, until) in _unknown.items() if until <= now]:
        del _unknown[name]


def reset() -> None:
    with _lock:
        _ip_hits.clear()
        _unknown.clear()
