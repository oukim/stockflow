"""Mot de passe provisoire : l'API refuse tout sauf /auth/me, /auth/change-password et /auth/logout-all."""
import re

import pytest

from app.main import app
from tests.conftest import SELLER_PASSWORD, login

ALLOWED = {("GET", "/api/auth/me"), ("POST", "/api/auth/change-password"), ("POST", "/api/auth/logout-all")}


def protected_routes():
    """Toutes les routes de l'API (méthode, chemin concret) d'après le schéma OpenAPI,
    paramètres de chemin remplacés par 1."""
    for path, operations in app.openapi()["paths"].items():
        concrete = re.sub(r"\{[^}]+\}", "1", path)
        for method in operations:
            method = method.upper()
            if (method, path) not in ALLOWED and path != "/api/auth/login" and path.startswith("/api/"):
                yield method, concrete


@pytest.fixture
def pending(make_seller):
    """Vendeur connecté avec son mot de passe provisoire (must_change_password = true)."""
    uid, headers = make_seller(change_password=False)
    return headers


def assert_required(r):
    assert r.status_code == 403, r.text
    assert r.json()["error"]["code"] == "password_change_required"
    assert r.json()["error"]["message"] == "Vous devez changer votre mot de passe provisoire avant de continuer."


@pytest.mark.parametrize(("method", "path"), list(protected_routes()))
def test_every_protected_route_requires_password_change(client, pending, method, path):
    anonymous = client.request(method, path)
    if anonymous.status_code != 401:
        pytest.skip("route publique")
    assert_required(client.request(method, path, headers=pending))


def test_allowed_routes_while_password_pending(client, pending):
    me = client.get("/api/auth/me", headers=pending)
    assert me.status_code == 200 and me.json()["must_change_password"] is True
    assert client.post("/api/auth/logout-all", headers=pending).status_code == 200
    # logout-all a invalidé le jeton
    assert client.get("/api/auth/me", headers=pending).status_code == 401


def test_change_password_unlocks_api(client, manager):
    r = client.post("/api/users", headers=manager, json={"full_name": "Sara Idrissi", "username": "sara.idrissi"})
    temp = r.json()["temporary_password"]
    seller = login(client, "sara.idrissi", temp)
    assert_required(client.get("/api/products", headers=seller))

    # Mauvais mot de passe actuel : toujours bloqué
    r = client.post("/api/auth/change-password", headers=seller,
                    json={"current_password": "faux-mdp", "new_password": SELLER_PASSWORD})
    assert r.status_code == 400
    assert_required(client.get("/api/products", headers=seller))

    r = client.post("/api/auth/change-password", headers=seller,
                    json={"current_password": temp, "new_password": SELLER_PASSWORD})
    assert r.status_code == 200
    assert client.get("/api/products", headers=seller).status_code == 200
    assert client.get("/api/auth/me", headers=seller).json()["must_change_password"] is False


def test_reset_password_requires_change_again(client, manager, make_seller):
    uid, _ = make_seller()
    temp = client.post(f"/api/users/{uid}/reset-password", headers=manager).json()["temporary_password"]
    seller = login(client, "sara.idrissi", temp)
    assert_required(client.get("/api/orders", headers=seller))


def test_manager_not_affected(client, manager):
    assert client.get("/api/products", headers=manager).status_code == 200


def test_public_routes_unaffected(client, pending):
    assert client.get("/health").status_code == 200
