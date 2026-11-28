"""Référence produit (sku) facultative : NULL si absente, unique quand elle est renseignée."""
import pytest

VARIANTS = [{"size": "M", "color": "Noir", "stock": 2}]


def create(client, headers, name, **kw):
    return client.post("/api/products", headers=headers,
                       json={"name": name, "sell_price": 199, "variants": VARIANTS, **kw})


@pytest.mark.parametrize("sku", [None, "", "   "], ids=["absente", "vide", "espaces"])
def test_product_without_sku(client, manager, sku):
    payload = {} if sku is None else {"sku": sku}
    r = create(client, manager, "Tote bag Atlas", **payload)
    assert r.status_code == 201, r.text
    assert r.json()["sku"] is None
    assert client.get(f"/api/products/{r.json()['id']}", headers=manager).json()["sku"] is None


def test_two_products_without_sku(client, manager):
    assert create(client, manager, "Tote bag Atlas").status_code == 201
    assert create(client, manager, "Bob Medina", sku=" ").status_code == 201
    items = client.get("/api/products", headers=manager).json()["items"]
    assert [p["sku"] for p in items] == [None, None]


def test_sku_rules_unchanged_when_given(client, manager, product):
    r = create(client, manager, "Autre", sku=" sf-hoo-001 ")  # mêmes règles : espaces retirés, majuscules
    assert r.status_code == 409 and r.json()["error"]["code"] == "sku_taken"
    assert create(client, manager, "Trop court", sku="x").status_code == 422
    assert create(client, manager, "Trop long", sku="X" * 41).status_code == 422
    assert create(client, manager, "Bon", sku="sf-bob-002").json()["sku"] == "SF-BOB-002"


def test_update_sku(client, manager, product):
    pid = product["id"]
    other = create(client, manager, "Bob Medina", sku="SF-BOB-002").json()["id"]
    url = f"/api/products/{pid}"
    # Doublon refusé en modification
    r = client.patch(url, headers=manager, json={"sku": "sf-bob-002"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "sku_taken"
    # Vide ou null : la référence est retirée
    assert client.patch(url, headers=manager, json={"sku": "  "}).json()["sku"] is None
    assert client.patch(url, headers=manager, json={"sku": "SF-HOO-001"}).json()["sku"] == "SF-HOO-001"
    assert client.patch(url, headers=manager, json={"sku": None}).json()["sku"] is None
    # Champ absent : la référence n'est pas touchée
    client.patch(f"/api/products/{other}", headers=manager, json={"name": "Bob Medina 2"})
    assert client.get(f"/api/products/{other}", headers=manager).json()["sku"] == "SF-BOB-002"
    # Deux produits sans référence, en modification aussi
    assert client.patch(f"/api/products/{other}", headers=manager, json={"sku": ""}).status_code == 200


def test_delete_product_without_sku(client, manager):
    pid = create(client, manager, "Tote bag Atlas").json()["id"]
    assert client.delete(f"/api/products/{pid}", headers=manager).status_code == 204
    assert client.get(f"/api/products/{pid}", headers=manager).status_code == 404
    # La référence d'un produit supprimé reste libérée
    pid = create(client, manager, "Bob Medina", sku="SF-BOB-002").json()["id"]
    assert client.delete(f"/api/products/{pid}", headers=manager).status_code == 204
    assert create(client, manager, "Bob Medina v2", sku="SF-BOB-002").status_code == 201


def test_search_with_and_without_sku(client, manager, product):
    create(client, manager, "Tote bag Atlas")
    names = lambda url: [p["name"] for p in client.get(url, headers=manager).json()["items"]]  # noqa: E731
    assert names("/api/products?q=tote") == ["Tote bag Atlas"]
    assert names("/api/products?q=hoo-001") == ["Hoodie oversize Nomade"]
    hits = client.get("/api/search?q=atlas", headers=manager).json()["products"]
    assert hits == [{"type": "product", "id": hits[0]["id"], "title": "Tote bag Atlas", "subtitle": None}]
    assert client.get("/api/search?q=SF-HOO", headers=manager).json()["products"][0]["subtitle"] == "SF-HOO-001"


def test_seller_creates_product_without_sku(client, make_seller):
    _, seller = make_seller()
    r = create(client, seller, "Tote bag Atlas")
    assert r.status_code == 201 and r.json()["sku"] is None
