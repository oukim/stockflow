from tests.conftest import order_payload


def stock_of(client, headers, pid):
    return {v["size"]: v["stock"] for v in client.get(f"/api/products/{pid}", headers=headers).json()["variants"]}


def test_create_order_does_not_touch_stock(client, manager, product):
    vid = product["variants"][0]["id"]
    r = client.post("/api/orders", headers=manager, json=order_payload(vid, 2, discount=20))
    assert r.status_code == 201, r.text
    o = r.json()
    assert o["ref"] == "#C-4001" and o["status"] == "pending"
    assert o["subtotal"] == 698 and o["delivery_fee"] == 30 and o["total"] == 708
    assert o["margin"] == 698 - 290 - 20
    assert o["customer_phone"] == "0661220914"
    assert o["events"][0]["type"] == "created"
    assert set(o["allowed_transitions"]) == {"confirmed", "cancelled"}
    assert stock_of(client, manager, product["id"])["M"] == 5


def test_full_lifecycle_and_stock(client, manager, product):
    vid = product["variants"][0]["id"]
    oid = client.post("/api/orders", headers=manager, json=order_payload(vid, 2)).json()["id"]

    r = client.post(f"/api/orders/{oid}/status", headers=manager, json={"status": "confirmed"})
    assert r.status_code == 200 and r.json()["confirmed_at"]
    assert stock_of(client, manager, product["id"])["M"] == 3

    r = client.post(f"/api/orders/{oid}/status", headers=manager, json={"status": "delivered"})
    assert r.json()["status"] == "delivered"
    assert stock_of(client, manager, product["id"])["M"] == 3

    r = client.post(f"/api/orders/{oid}/status", headers=manager, json={"status": "returned", "restock": True})
    assert r.json()["status"] == "returned"
    assert stock_of(client, manager, product["id"])["M"] == 5


def test_cancel_after_confirm_restores_stock(client, manager, product):
    vid = product["variants"][0]["id"]
    oid = client.post("/api/orders", headers=manager, json=order_payload(vid, 1)).json()["id"]
    client.post(f"/api/orders/{oid}/status", headers=manager, json={"status": "confirmed"})
    r = client.post(f"/api/orders/{oid}/status", headers=manager,
                    json={"status": "cancelled", "cancel_reason": "Client injoignable"})
    assert r.json()["cancel_reason"] == "Client injoignable"
    assert stock_of(client, manager, product["id"])["M"] == 5


def test_return_without_restock(client, manager, product):
    vid = product["variants"][0]["id"]
    oid = client.post("/api/orders", headers=manager, json=order_payload(vid, 1)).json()["id"]
    client.post(f"/api/orders/{oid}/status", headers=manager, json={"status": "confirmed"})
    client.post(f"/api/orders/{oid}/status", headers=manager, json={"status": "returned", "restock": False})
    assert stock_of(client, manager, product["id"])["M"] == 4


def test_insufficient_stock_on_confirm(client, manager, product):
    vid = product["variants"][0]["id"]
    oid = client.post("/api/orders", headers=manager, json=order_payload(vid, 6)).json()["id"]
    r = client.post(f"/api/orders/{oid}/status", headers=manager, json={"status": "confirmed"})
    assert r.status_code == 409
    err = r.json()["error"]
    assert err["code"] == "insufficient_stock" and err["details"]["available"] == 5
    assert client.get(f"/api/orders/{oid}", headers=manager).json()["status"] == "pending"
    assert stock_of(client, manager, product["id"])["M"] == 5


def test_invalid_transition(client, manager, product):
    vid = product["variants"][0]["id"]
    oid = client.post("/api/orders", headers=manager, json=order_payload(vid)).json()["id"]
    r = client.post(f"/api/orders/{oid}/status", headers=manager, json={"status": "delivered"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "invalid_transition"


def test_price_snapshot_survives_product_change(client, manager, product):
    vid = product["variants"][0]["id"]
    oid = client.post("/api/orders", headers=manager, json=order_payload(vid)).json()["id"]
    client.patch(f"/api/products/{product['id']}", headers=manager, json={"sell_price": 999, "buy_price": 1})
    o = client.get(f"/api/orders/{oid}", headers=manager).json()
    assert o["items"][0]["unit_price"] == 349 and o["items"][0]["unit_cost"] == 145


def test_edit_items_only_when_pending(client, manager, product):
    m, l = product["variants"][0]["id"], product["variants"][1]["id"]
    oid = client.post("/api/orders", headers=manager, json=order_payload(m)).json()["id"]
    r = client.patch(f"/api/orders/{oid}", headers=manager,
                     json={"items": [{"variant_id": l, "quantity": 2}], "city": "Rabat"})
    assert r.status_code == 200 and r.json()["items"][0]["size"] == "L" and r.json()["city"] == "Rabat"
    client.post(f"/api/orders/{oid}/status", headers=manager, json={"status": "confirmed"})
    r = client.patch(f"/api/orders/{oid}", headers=manager, json={"items": [{"variant_id": m, "quantity": 1}]})
    assert r.status_code == 409


def test_events_and_next_call(client, manager, product):
    vid = product["variants"][0]["id"]
    oid = client.post("/api/orders", headers=manager, json=order_payload(vid)).json()["id"]
    client.post(f"/api/orders/{oid}/events", headers=manager, json={"type": "call_no_answer"})
    r = client.post(f"/api/orders/{oid}/events", headers=manager,
                    json={"type": "call_scheduled", "scheduled_at": "2099-01-01T16:00:00Z"})
    o = r.json()
    assert [e["type"] for e in o["events"]] == ["created", "call_no_answer", "call_scheduled"]
    assert o["next_call_at"].startswith("2099-01-01")
    assert client.post(f"/api/orders/{oid}/events", headers=manager,
                       json={"type": "call_scheduled"}).status_code == 422


def test_seller_permissions_on_orders(client, make_seller, product):
    _, no_orders = make_seller("walid.n", can_manage_orders=False)
    vid = product["variants"][0]["id"]
    assert client.post("/api/orders", headers=no_orders, json=order_payload(vid)).status_code == 403

    _, seller = make_seller("sara.i")
    o = client.post("/api/orders", headers=seller, json=order_payload(vid)).json()
    assert o["margin"] is None and o["items"][0]["unit_cost"] is None
    assert o["seller"]["full_name"] == "Sara Idrissi"
    assert client.get("/api/orders?mine=true", headers=seller).json()["total"] == 1


def test_all_accounts_see_all_orders(client, manager, make_seller, product):
    """Tous les comptes voient toutes les commandes ; « Mes commandes » et seller_id filtrent pour tous."""
    sara_id, sara = make_seller("sara.idrissi")
    mehdi_id, mehdi = make_seller("mehdi.alaoui")
    vid = product["variants"][0]["id"]
    new = lambda h, **kw: client.post("/api/orders", headers=h, json=order_payload(vid, **kw)).json()["id"]  # noqa: E731
    sara_orders = [new(sara), new(sara)]
    mehdi_order = new(mehdi, customer_name="Client de Mehdi")
    boss_order = new(manager, customer_name="Client du gérant")

    # Liste, Kanban, export : tout, pour chacun
    for h in (manager, sara, mehdi):
        assert client.get("/api/orders", headers=h).json()["total"] == 4
        assert sum(c["count"] for c in client.get("/api/orders/board", headers=h).json()["columns"]) == 4
        csv_lines = client.get("/api/orders/export", headers=h).content.decode("utf-8-sig").strip().splitlines()
        assert len(csv_lines) == 5

    # Filtres « Mes commandes » et par vendeur, disponibles pour les vendeurs
    assert sorted(o["id"] for o in client.get("/api/orders?mine=true", headers=sara).json()["items"]) == sara_orders
    assert client.get("/api/orders/board?mine=true", headers=mehdi).json()["columns"][0]["count"] == 1
    items = client.get(f"/api/orders?seller_id={mehdi_id}", headers=sara).json()["items"]
    assert [o["id"] for o in items] == [mehdi_order]
    csv_lines = client.get(f"/api/orders/export?seller_id={sara_id}", headers=mehdi).content.decode(
        "utf-8-sig").strip().splitlines()
    assert len(csv_lines) == 3

    # Détail, modification et suivi de la commande d'un autre
    for other in (mehdi_order, boss_order):
        assert client.get(f"/api/orders/{other}", headers=sara).status_code == 200
        assert client.post(f"/api/orders/{other}/events", headers=sara,
                           json={"type": "note", "note": "x"}).status_code == 201
    assert client.patch(f"/api/orders/{mehdi_order}", headers=sara, json={"city": "Rabat"}).json()["city"] == "Rabat"

    # Recherche du header
    assert len(client.get("/api/search?q=Client", headers=sara).json()["orders"]) == 2
    assert len(client.get("/api/search?q=Client du gérant", headers=mehdi).json()["orders"]) == 1


def test_seller_confirms_and_cancels_other_sellers_orders(client, manager, make_seller, product):
    """Un vendeur avec « gérer les commandes » traite la commande d'un collègue ; sans ce droit, 403."""
    _, sara = make_seller("sara.idrissi")
    mehdi_id, mehdi = make_seller("mehdi.alaoui")
    _, walid = make_seller("walid.naciri", can_manage_orders=False)
    vid = product["variants"][0]["id"]
    a = client.post("/api/orders", headers=mehdi, json=order_payload(vid)).json()["id"]
    b = client.post("/api/orders", headers=mehdi, json=order_payload(vid)).json()["id"]

    assert client.get(f"/api/orders/{a}", headers=walid).status_code == 200  # il voit, sans pouvoir agir
    assert client.post(f"/api/orders/{a}/status", headers=walid, json={"status": "confirmed"}).status_code == 403
    assert client.post(f"/api/orders/{a}/events", headers=walid,
                       json={"type": "note", "note": "x"}).status_code == 403

    r = client.post(f"/api/orders/{a}/status", headers=sara, json={"status": "confirmed"})
    assert r.status_code == 200 and r.json()["status"] == "confirmed"
    assert r.json()["seller"]["id"] == mehdi_id  # la commande reste celle de Mehdi
    assert r.json()["events"][-1]["user_name"] == "Sara Idrissi"
    r = client.post(f"/api/orders/{b}/status", headers=sara, json={"status": "cancelled", "cancel_reason": "Doublon"})
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    assert client.get(f"/api/products/{product['id']}", headers=manager).json()["total_stock"] == 9


def test_board_list_search_export(client, manager, product):
    vid = product["variants"][0]["id"]
    for _ in range(3):
        client.post("/api/orders", headers=manager, json=order_payload(vid))
    client.post("/api/orders/2/status", headers=manager, json={"status": "confirmed"})
    cols = {c["status"]: c for c in client.get("/api/orders/board", headers=manager).json()["columns"]}
    assert cols["pending"]["count"] == 2 and cols["confirmed"]["count"] == 1
    assert cols["pending"]["total"] == 2 * 379
    assert client.get("/api/orders?status=pending&status=confirmed", headers=manager).json()["total"] == 3
    assert client.get("/api/orders?q=C-4002", headers=manager).json()["items"][0]["id"] == 2
    assert client.get("/api/orders?q=0661220914", headers=manager).json()["total"] == 3
    r = client.get("/api/orders/export", headers=manager)
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    lines = r.content.decode("utf-8-sig").strip().splitlines()
    assert lines[0].startswith("Référence;") and len(lines) == 4
    hits = client.get("/api/search?q=salma", headers=manager).json()
    assert len(hits["orders"]) == 3
