def test_create_product(client, product):
    assert product["sku"] == "SF-HOO-001"
    assert product["total_stock"] == 10
    assert product["margin"] == 204 and product["margin_pct"] == 58
    assert product["variants_summary"] == "2 tailles · 1 coul."
    assert product["stock_status"] == "low"  # 10 pièces ≤ seuil par défaut (10), comme la maquette


def test_duplicate_variant_rejected(client, manager):
    r = client.post("/api/products", headers=manager, json={
        "name": "X produit", "sku": "X-1", "sell_price": 10,
        "variants": [{"size": "M", "color": "Noir"}, {"size": "m", "color": "noir"}]})
    assert r.status_code == 422


def test_sku_unique(client, manager, product):
    r = client.post("/api/products", headers=manager, json={
        "name": "Autre", "sku": "SF-HOO-001", "sell_price": 10, "variants": [{"size": "M", "color": "Noir"}]})
    assert r.status_code == 409 and r.json()["error"]["code"] == "sku_taken"


def test_seller_without_margin_right_sees_no_costs(client, make_seller, product):
    _, seller = make_seller()
    p = client.get(f"/api/products/{product['id']}", headers=seller).json()
    assert p["buy_price"] is None and p["margin"] is None and p["sell_price"] == 349
    # et ne peut pas fixer de prix d'achat
    r = client.patch(f"/api/products/{product['id']}", headers=seller, json={"buy_price": 1})
    assert r.status_code == 403


def test_margin_right_no_longer_exists(client, manager, make_seller, product):
    """L'ancien droit « Voir les marges » envoyé par un client est ignoré : aucun coût pour un vendeur."""
    seller_id, seller = make_seller(can_view_margins=True)
    assert "can_view_margins" not in client.get(f"/api/users/{seller_id}", headers=manager).json()["permissions"]
    p = client.get(f"/api/products/{product['id']}", headers=seller).json()
    assert p["buy_price"] is None and p["margin"] is None and p["cost_missing"] is None


def test_seller_creates_product_without_cost(client, make_seller, manager):
    _, seller = make_seller()
    r = client.post("/api/products", headers=seller, json={
        "name": "Jupe Safi", "sku": "J-1", "sell_price": 249, "variants": [{"size": "S", "color": "Noir", "stock": 3}]})
    assert r.status_code == 201
    p = client.get(f"/api/products/{r.json()['id']}", headers=manager).json()
    assert p["cost_missing"] is True


def test_delete_requires_right(client, make_seller, manager, product):
    _, seller = make_seller()
    assert client.delete(f"/api/products/{product['id']}", headers=seller).status_code == 403
    assert client.delete(f"/api/products/{product['id']}", headers=manager).status_code == 204
    assert client.get(f"/api/products/{product['id']}", headers=manager).status_code == 404
    assert client.get("/api/products", headers=manager).json()["total"] == 0


def test_update_variants_and_stock_journal(client, manager, product):
    r = client.patch(f"/api/products/{product['id']}", headers=manager, json={"variants": [
        {"size": "M", "color": "Sable", "stock": 8},       # +3
        {"size": "XL", "color": "Sable", "stock": 2},      # nouvelle
    ]})                                                     # L supprimée
    assert r.status_code == 200, r.text
    body = r.json()
    assert sorted(body["sizes"]) == ["M", "XL"] and body["total_stock"] == 10
    moves = client.get(f"/api/products/{product['id']}/movements", headers=manager).json()
    assert {m["reason"] for m in moves} >= {"initial", "adjustment"}


def test_adjust_stock(client, manager, product):
    vid = product["variants"][0]["id"]
    r = client.post(f"/api/products/{product['id']}/variants/{vid}/adjust", headers=manager,
                    json={"delta": -2, "note": "casse"})
    assert r.json()["total_stock"] == 8
    r = client.post(f"/api/products/{product['id']}/variants/{vid}/adjust", headers=manager, json={"delta": -99})
    assert r.status_code == 409 and r.json()["error"]["code"] == "insufficient_stock"


def test_filters(client, manager, product):
    assert client.get("/api/products?q=nomade", headers=manager).json()["total"] == 1
    client.patch("/api/settings", headers=manager, json={"low_stock_threshold": 5})
    assert client.get("/api/products?stock_status=ok", headers=manager).json()["total"] == 1
    assert client.get("/api/products?stock_status=low", headers=manager).json()["total"] == 0
    client.patch("/api/settings", headers=manager, json={"low_stock_threshold": 10})
    assert client.get("/api/products?stock_status=low", headers=manager).json()["total"] == 1
    assert client.get("/api/categories", headers=manager).json()[0]["product_count"] == 1


def test_image_upload(client, manager, product):
    from io import BytesIO

    from PIL import Image

    def png(size):
        buf = BytesIO()
        Image.new("RGB", size, "white").save(buf, "PNG")
        return buf.getvalue()

    url = f"/api/products/{product['id']}/images"
    # Aucune taille minimale : une petite photo est acceptée
    r = client.post(url, headers=manager, files={"file": ("a.png", png((200, 200)), "image/png")})
    assert r.status_code == 201
    assert client.get(r.json()["url"]).status_code == 200
