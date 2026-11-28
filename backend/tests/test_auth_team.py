from tests.conftest import login


def test_login_and_me(client, manager):
    r = client.get("/api/auth/me", headers=manager)
    assert r.status_code == 200
    assert r.json()["role"] == "manager"
    # Marges et prix d'achat : réservés au gérant, ce n'est plus un droit accordable
    assert r.json()["permissions"] == {"can_edit_products": True, "can_manage_orders": True,
                                       "can_delete_products": True}


def test_bad_credentials(client):
    r = client.post("/api/auth/login", json={"username": "boss", "password": "nope"})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "invalid_credentials"


def test_no_token(client):
    r = client.get("/api/products")
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "unauthorized"


def test_create_seller_returns_temp_password(client, manager, make_seller):
    uid, seller = make_seller(change_password=False)
    me = client.get("/api/auth/me", headers=seller).json()
    assert me["role"] == "seller" and me["must_change_password"] is True


def test_duplicate_username(client, manager, make_seller):
    make_seller()
    r = client.post("/api/users", headers=manager, json={"full_name": "Autre", "username": "sara.idrissi"})
    assert r.status_code == 409


def test_seller_cannot_access_team_or_dashboard(client, make_seller):
    _, seller = make_seller()
    assert client.get("/api/users", headers=seller).status_code == 403
    assert client.get("/api/stats/dashboard", headers=seller).status_code == 403
    assert client.get("/api/activity", headers=seller).status_code == 403


def test_suspension_kills_session_and_login(client, manager, make_seller):
    uid, seller = make_seller()
    r = client.patch(f"/api/users/{uid}", headers=manager, json={"status": "suspended"})
    assert r.status_code == 200
    assert client.get("/api/auth/me", headers=seller).status_code == 401
    r = client.post(f"/api/users/{uid}/reset-password", headers=manager)
    temp = r.json()["temporary_password"]
    r = client.post("/api/auth/login", json={"username": "sara.idrissi", "password": temp})
    assert r.status_code == 403 and r.json()["error"]["code"] == "account_suspended"


def test_change_password(client, manager):
    r = client.post("/api/auth/change-password", headers=manager,
                    json={"current_password": "secret123", "new_password": "nouveau-mdp"})
    assert r.status_code == 200
    login(client, "boss", "nouveau-mdp")


def test_settings(client, manager, make_seller):
    _, seller = make_seller()
    assert client.get("/api/settings", headers=seller).json()["currency"] == "MAD"
    assert client.patch("/api/settings", headers=seller, json={"currency": "EUR"}).status_code == 403
    r = client.patch("/api/settings", headers=manager, json={"currency": "EUR", "low_stock_threshold": 5})
    assert r.json()["currency"] == "EUR" and r.json()["low_stock_threshold"] == 5
    assert client.patch("/api/settings", headers=manager, json={"currency": "USD"}).status_code == 422
