"""Réglages de production : clé JWT obligatoire et robuste."""
import logging
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from fastapi.testclient import TestClient

from app.config import EXAMPLE_JWT_SECRETS, InsecureConfigError, Settings, check_startup_settings, get_settings
from app.main import create_app
from tests.conftest import PASSWORD

STRONG_SECRET = "Zq3v9Kx1N7pR2mW8tY5uB4cE6hJ0aL-sD_fG1kPo9xVz"


def settings(**kw) -> Settings:
    # _env_file=None : ignore le .env du poste, seul ce qui est passé compte.
    return Settings(_env_file=None, **kw)


@pytest.fixture
def production_app(monkeypatch):
    """Application en production avec une vraie clé (get_settings relu depuis l'environnement)."""
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("JWT_SECRET", STRONG_SECRET)
    get_settings.cache_clear()
    yield create_app()
    get_settings.cache_clear()


# ------------------------------------------------------------------ démarrage


def test_production_refuses_missing_secret(monkeypatch):
    monkeypatch.delenv("JWT_SECRET", raising=False)
    with pytest.raises(InsecureConfigError, match="n'est pas défini"):
        create_app(settings(app_env="production"))


def test_production_refuses_empty_secret():
    with pytest.raises(InsecureConfigError, match="n'est pas défini"):
        create_app(settings(app_env="production", jwt_secret="   "))


@pytest.mark.parametrize("secret", sorted(EXAMPLE_JWT_SECRETS))
def test_production_refuses_example_secret(secret):
    with pytest.raises(InsecureConfigError, match="valeur d'exemple"):
        create_app(settings(app_env="production", jwt_secret=secret))


def test_production_refuses_short_secret():
    with pytest.raises(InsecureConfigError, match="moins de 32 caractères"):
        create_app(settings(app_env="production", jwt_secret="x" * 31))


def test_production_accepts_strong_secret():
    app = create_app(settings(app_env="production", jwt_secret=STRONG_SECRET))
    assert TestClient(app).get("/health").json() == {"status": "ok"}


def test_development_only_warns(caplog):
    with caplog.at_level(logging.WARNING, logger="app.config"):
        check_startup_settings(settings(app_env="development", jwt_secret="dev-secret-change-me"))
    assert any("valeur d'exemple" in r.getMessage() for r in caplog.records)


def test_app_env_defaults_to_development(monkeypatch):
    monkeypatch.delenv("APP_ENV", raising=False)
    assert settings().app_env == "development"


# ------------------------------------------------------------------ documentation


DOC_PATHS = ["/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"]


@pytest.mark.parametrize("path", DOC_PATHS)
def test_docs_disabled_in_production(path):
    app = create_app(settings(app_env="production", jwt_secret=STRONG_SECRET))
    assert TestClient(app).get(path).status_code == 404


@pytest.mark.parametrize("path", DOC_PATHS[:3])
def test_docs_enabled_in_development(path):
    app = create_app(settings(app_env="development", jwt_secret=STRONG_SECRET))
    assert TestClient(app).get(path).status_code == 200


def test_openapi_export_still_works_in_production():
    """scripts.export_openapi appelle app.openapi() directement, sans passer par l'URL."""
    app = create_app(settings(app_env="production", jwt_secret=STRONG_SECRET))
    assert "/api/auth/login" in app.openapi()["paths"]


# ------------------------------------------------------------------ jetons


def forge_token(secret: str, user_id: int = 1, version: int = 0) -> str:
    payload = {"sub": str(user_id), "ver": version, "exp": datetime.now(UTC) + timedelta(hours=1)}
    return jwt.encode(payload, secret, algorithm="HS256")


@pytest.mark.parametrize("secret", sorted(EXAMPLE_JWT_SECRETS))
def test_production_rejects_token_signed_with_example_key(production_app, secret):
    """Un jeton forgé avec une clé d'exemple publique ne donne aucun accès en production."""
    client = TestClient(production_app)
    r = client.get("/api/auth/me", headers={"Authorization": f"Bearer {forge_token(secret)}"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "unauthorized"


def test_production_accepts_token_from_login(production_app):
    client = TestClient(production_app)
    r = client.post("/api/auth/login", json={"username": "boss", "password": PASSWORD})
    assert r.status_code == 200, r.text
    token = r.json()["access_token"]
    # Signé avec la vraie clé, pas avec une clé d'exemple.
    assert jwt.decode(token, STRONG_SECRET, algorithms=["HS256"])["sub"] == "1"
    r = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200
