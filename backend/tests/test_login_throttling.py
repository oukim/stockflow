"""Limitation des tentatives de connexion : par compte (base), par identifiant inconnu et par IP (mémoire)."""
from datetime import UTC, datetime, timedelta

from app.database import SessionLocal
from app.models import User
from app.services import login_throttle
from tests.conftest import PASSWORD


def attempt(client, username="boss", password="mauvais-mdp"):
    return client.post("/api/auth/login", json={"username": username, "password": password})


def assert_blocked(r, minutes=15):
    assert r.status_code == 429, r.text
    err = r.json()["error"]
    assert err["code"] == "too_many_attempts"
    assert err["message"] == f"Trop de tentatives de connexion. Réessayez dans {minutes} minutes."
    assert int(r.headers["Retry-After"]) == err["details"]["retry_after"] > 0


def db_user(username="boss") -> User:
    with SessionLocal() as db:
        return db.query(User).filter_by(username=username).one()


def test_account_locked_after_five_failures(client):
    for _ in range(5):
        r = attempt(client)
        assert r.status_code == 401
        assert r.json()["error"]["code"] == "invalid_credentials"
    assert db_user().failed_login_count == 5
    # Bloqué 15 minutes, même avec le bon mot de passe
    r = attempt(client, password=PASSWORD)
    assert_blocked(r)
    assert 14 * 60 < int(r.headers["Retry-After"]) <= 15 * 60


def test_lock_expires_after_fifteen_minutes(client):
    for _ in range(5):
        attempt(client)
    with SessionLocal() as db:
        user = db.query(User).filter_by(username="boss").one()
        user.locked_until = datetime.now(UTC) - timedelta(seconds=1)
        db.commit()
    assert attempt(client, password=PASSWORD).status_code == 200
    user = db_user()
    assert user.failed_login_count == 0 and user.locked_until is None


def test_expired_lock_restarts_count(client):
    for _ in range(5):
        attempt(client)
    with SessionLocal() as db:
        db.query(User).filter_by(username="boss").one().locked_until = datetime.now(UTC) - timedelta(seconds=1)
        db.commit()
    # Nouvelle série : un seul échec ne rebloque pas
    assert attempt(client).status_code == 401
    assert db_user().failed_login_count == 1
    assert attempt(client, password=PASSWORD).status_code == 200


def test_successful_login_resets_counter(client):
    for _ in range(4):
        assert attempt(client).status_code == 401
    assert attempt(client, password=PASSWORD).status_code == 200
    assert db_user().failed_login_count == 0
    # 4 nouveaux échecs : toujours pas bloqué (les échecs doivent être consécutifs)
    for _ in range(4):
        assert attempt(client).status_code == 401
    assert attempt(client, password=PASSWORD).status_code == 200


def test_lock_is_per_account(client, make_seller):
    make_seller("sara.idrissi")
    for _ in range(5):
        attempt(client, "sara.idrissi")
    assert_blocked(attempt(client, "sara.idrissi"))
    assert attempt(client, "boss", PASSWORD).status_code == 200


def test_unknown_username_gets_same_responses(client):
    """Rien ne distingue un identifiant inexistant d'un compte réel."""
    real = [attempt(client, "boss") for _ in range(6)]
    ghost = [attempt(client, "fantome") for _ in range(6)]
    for r_real, r_ghost in zip(real, ghost):
        assert r_real.status_code == r_ghost.status_code
        assert r_real.json()["error"]["code"] == r_ghost.json()["error"]["code"]
        assert r_real.json()["error"]["message"] == r_ghost.json()["error"]["message"]
    assert [r.status_code for r in ghost] == [401] * 5 + [429]
    assert_blocked(ghost[-1])


def test_unknown_username_lock_expires(client, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(login_throttle, "_clock", lambda: now[0])
    for _ in range(5):
        attempt(client, "fantome")
    assert_blocked(attempt(client, "fantome"))
    now[0] += 15 * 60 + 1
    assert attempt(client, "fantome").status_code == 401


def test_ip_limit_twenty_attempts_per_ten_minutes(client, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(login_throttle, "_clock", lambda: now[0])
    # 20 tentatives réparties sur plusieurs identifiants (aucun compte n'atteint 5 échecs)
    for i in range(20):
        now[0] += 1
        assert attempt(client, f"inconnu{i % 5}-{i // 5}").status_code == 401
    # 21e : bloquée par IP, même avec de bons identifiants
    r = attempt(client, "boss", PASSWORD)
    assert r.status_code == 429
    assert r.json()["error"]["code"] == "too_many_attempts"
    assert r.json()["error"]["message"].startswith("Trop de tentatives de connexion. Réessayez dans")
    # Fenêtre glissante : la plus ancienne tentative sort après 10 minutes
    now[0] += 10 * 60 - 19
    assert attempt(client, "boss", PASSWORD).status_code == 200


def test_ip_limit_counts_successful_logins(client, monkeypatch):
    monkeypatch.setattr(login_throttle, "IP_LIMIT", 3)
    for _ in range(3):
        assert attempt(client, "boss", PASSWORD).status_code == 200
    assert attempt(client, "boss", PASSWORD).status_code == 429


def test_retry_message_singular_minute():
    err = login_throttle.too_many_attempts(30)
    assert err.message == "Trop de tentatives de connexion. Réessayez dans 1 minute."
    assert err.headers == {"Retry-After": "30"}
