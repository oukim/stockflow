"""Marges, prix d'achat et coûts : réservés au gérant. Aucun vendeur ne les reçoit, quels que soient ses droits."""
from tests.conftest import order_payload

SENSITIVE = {"margin", "margin_pct", "buy_price", "unit_cost", "line_margin", "cost_missing", "cost_total"}


def sensitive_values(data, path="") -> list[str]:
    """Chemins des champs sensibles non nuls, dans toute la réponse JSON."""
    found = []
    if isinstance(data, dict):
        for k, v in data.items():
            if k in SENSITIVE and v is not None:
                found.append(f"{path}.{k}")
            found += sensitive_values(v, f"{path}.{k}")
    elif isinstance(data, list):
        for i, v in enumerate(data):
            found += sensitive_values(v, f"{path}[{i}]")
    return found


def test_no_seller_ever_receives_costs(client, manager, make_seller, product):
    # Tous les droits possibles, plus l'ancien droit « marges » (ignoré)
    _, seller = make_seller(can_edit_products=True, can_manage_orders=True, can_delete_products=True,
                            can_view_margins=True)
    pid, vid = product["id"], product["variants"][0]["id"]

    # Une vente livrée créée par le vendeur, une autre par le gérant
    created = client.post("/api/orders", headers=seller, json=order_payload(vid))
    oid = created.json()["id"]
    confirmed = client.post(f"/api/orders/{oid}/status", headers=seller, json={"status": "confirmed"})
    delivered = client.post(f"/api/orders/{oid}/status", headers=seller, json={"status": "delivered"})
    boss = client.post("/api/orders", headers=manager, json=order_payload(vid)).json()["id"]
    client.post(f"/api/orders/{boss}/status", headers=manager, json={"status": "confirmed"})
    client.post(f"/api/orders/{boss}/status", headers=manager, json={"status": "delivered"})
    new_product = client.post("/api/products", headers=seller, json={
        "name": "Tote bag", "sell_price": 99, "variants": [{"size": "M", "color": "Noir"}]})
    patched = client.patch(f"/api/products/{pid}", headers=seller, json={"name": "Hoodie Nomade"})

    responses = {
        "POST /products": new_product,
        "PATCH /products": patched,
        "GET /products": client.get("/api/products", headers=seller),
        "GET /products/{id}": client.get(f"/api/products/{pid}", headers=seller),
        "POST /orders": created,
        "POST /orders/status (confirmée)": confirmed,
        "POST /orders/status (livrée)": delivered,
        "GET /orders": client.get("/api/orders", headers=seller),
        "GET /orders/board": client.get("/api/orders/board", headers=seller),
        "GET /orders/{id}": client.get(f"/api/orders/{oid}", headers=seller),
        "GET /orders/{id} (gérant)": client.get(f"/api/orders/{boss}", headers=seller),
        "GET /sales": client.get("/api/sales?period=all", headers=seller),
        "GET /sales/summary": client.get("/api/sales/summary?period=all", headers=seller),
    }
    for name, r in responses.items():
        assert r.status_code in (200, 201), (name, r.text)
        assert sensitive_values(r.json()) == [], name
    assert client.get("/api/sales?period=all", headers=seller).json()["total"] == 2

    # Export CSV : pas de colonne « Marge »
    header = client.get("/api/orders/export", headers=seller).content.decode("utf-8-sig").splitlines()[0]
    assert "Marge" not in header.split(";")

    # Il ne peut pas non plus fixer de prix d'achat
    assert client.patch(f"/api/products/{pid}", headers=seller, json={"buy_price": 1}).status_code == 403
    assert client.post("/api/products", headers=seller, json={
        "name": "Bob", "sell_price": 99, "buy_price": 10, "variants": [{"size": "M", "color": "Noir"}]
    }).status_code == 403

    # Le gérant, lui, les reçoit
    assert client.get(f"/api/orders/{oid}", headers=manager).json()["margin"] is not None
    assert client.get(f"/api/products/{pid}", headers=manager).json()["buy_price"] == 145
    assert client.get("/api/sales/summary?period=all", headers=manager).json()["margin"] is not None
    header = client.get("/api/orders/export", headers=manager).content.decode("utf-8-sig").splitlines()[0]
    assert header.split(";")[-1] == "Marge"
