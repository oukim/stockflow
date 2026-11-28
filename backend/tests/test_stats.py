from tests.conftest import order_payload


def _deliver(client, h, vid, qty=1):
    oid = client.post("/api/orders", headers=h, json=order_payload(vid, qty)).json()["id"]
    client.post(f"/api/orders/{oid}/status", headers=h, json={"status": "confirmed"})
    client.post(f"/api/orders/{oid}/status", headers=h, json={"status": "delivered"})
    return oid


def test_dashboard(client, manager, product):
    vid = product["variants"][0]["id"]
    _deliver(client, manager, vid, 2)                      # 698 + 30 livraison
    cancelled = client.post("/api/orders", headers=manager, json=order_payload(vid)).json()["id"]
    client.post(f"/api/orders/{cancelled}/status", headers=manager, json={"status": "cancelled"})
    client.post("/api/orders", headers=manager, json=order_payload(vid))  # en attente

    d = client.get("/api/stats/dashboard", headers=manager).json()
    k = {x["key"]: x for x in d["kpis"]}
    assert k["revenue"]["value"] == 728
    assert k["margin"]["value"] == 408
    assert k["delivered"]["value"] == 1
    assert k["confirmation_rate"]["value"] == 50.0
    assert d["confirmation"] == {"processed": 2, "confirmed": 1, "cancelled": 1, "rate": 50.0}
    assert d["monthly"][-1]["revenue"] == 728 and len(d["monthly"]) == 6
    assert d["top_products"][0]["quantity"] == 2
    assert d["pending_count"] == 1 and len(d["pending_orders"]) == 1
    assert d["low_stock"][0]["total_stock"] == 8


def test_sales_and_team(client, manager, make_seller, product):
    sid, seller = make_seller()
    vid = product["variants"][0]["id"]
    _deliver(client, seller, vid, 1)
    s = client.get("/api/sales/summary?period=7d", headers=manager).json()
    assert s["delivered_orders"] == 1 and s["revenue"] == 379 and s["margin"] == 204
    rows = client.get("/api/sales", headers=seller).json()
    assert rows["total"] == 1 and rows["items"][0]["margin"] is None
    assert rows["items"][0]["customer_name"] == "Salma Bennani"  # nom du client affiché dans l'historique
    assert client.get("/api/sales/summary", headers=seller).json()["margin"] is None

    t = client.get("/api/stats/team", headers=manager).json()
    sara = next(x for x in t["sellers"] if x["user_id"] == sid)
    assert sara["orders"] == 1 and sara["delivered"] == 1 and sara["revenue"] == 379
    assert sara["confirmation_rate"] == 100.0

    acts = client.get("/api/activity", headers=manager).json()
    assert any(a["action"] == "order.delivered" for a in acts)


def test_all_accounts_see_all_sales(client, manager, make_seller, product):
    """Page Ventes : tous les comptes voient les ventes de tous ; filtre par vendeur pour tous."""
    sara_id, sara = make_seller("sara.idrissi")
    mehdi_id, mehdi = make_seller("mehdi.alaoui")
    vid = product["variants"][0]["id"]
    _deliver(client, sara, vid, 1)
    _deliver(client, sara, vid, 1)
    _deliver(client, mehdi, vid, 1)
    _deliver(client, manager, vid, 1)

    for h in (manager, sara, mehdi):
        assert client.get("/api/sales", headers=h).json()["total"] == 4
        assert client.get("/api/sales/summary", headers=h).json()["delivered_orders"] == 4

    # Filtre par vendeur, pour le gérant comme pour un vendeur
    assert client.get(f"/api/sales?seller_id={mehdi_id}", headers=sara).json()["total"] == 1
    assert client.get(f"/api/sales/summary?seller_id={sara_id}", headers=mehdi).json()["delivered_orders"] == 2
    assert client.get(f"/api/sales/summary?seller_id={mehdi_id}", headers=manager).json()["revenue"] == 379

    # Chiffre d'affaires, panier moyen et marge : gérant uniquement ; le vendeur garde le nombre de ventes
    boss = client.get("/api/sales/summary", headers=manager).json()
    assert boss["revenue"] == 4 * 379 and boss["average_basket"] == 379 and boss["margin"] is not None
    for h in (sara, mehdi):
        s = client.get("/api/sales/summary", headers=h).json()
        assert s["delivered_orders"] == 4
        assert s["revenue"] is None and s["average_basket"] is None and s["margin"] is None
    # La liste garde le montant de chaque vente livrée
    assert all(r["amount"] == 349 for r in client.get("/api/sales", headers=sara).json()["items"])
    assert all(r["margin"] is None for r in client.get("/api/sales", headers=mehdi).json()["items"])


def _deliver_as(client, h, vid, qty=1, **kw):
    oid = client.post("/api/orders", headers=h, json=order_payload(vid, qty, **kw)).json()["id"]
    client.post(f"/api/orders/{oid}/status", headers=h, json={"status": "confirmed"})
    client.post(f"/api/orders/{oid}/status", headers=h, json={"status": "delivered"})
    return oid


def test_dashboard_customers(client, manager, product):
    from datetime import UTC, datetime, timedelta

    from sqlalchemy import update

    from app.database import SessionLocal
    from app.models import Order

    m, l = (v["id"] for v in product["variants"])
    # Même cliente, téléphone saisi de deux façons ; ville saisie une fois en minuscules avec espaces
    _deliver_as(client, manager, m)                                            # 379, « 06 61 22 09 14 »
    _deliver_as(client, manager, m, customer_name="Salma B.", customer_phone="0661220914", city=" casablanca ")
    _deliver_as(client, manager, m, 2, customer_name="Omar", customer_phone="+212 700 000 001",  # 728
                city="Rabat")
    # Cliente fidèle : une livraison le mois dernier (antidatée), une ce mois-ci
    old = _deliver_as(client, manager, m, customer_name="Nadia", customer_phone="0700000002")
    db = SessionLocal()
    db.execute(update(Order).where(Order.id == old).values(delivered_at=datetime.now(UTC) - timedelta(days=40)))
    db.commit()
    db.close()
    _deliver_as(client, manager, l, customer_name="Nadia", customer_phone="07 00 00 00 02")

    c = client.get("/api/stats/dashboard", headers=manager).json()["customers"]
    assert (c["clients"], c["new_clients"], c["returning_clients"]) == (3, 2, 1)
    assert c["returning_rate"] == 33.3
    top = c["top_customers"]
    assert [(t["name"], t["orders"], t["revenue"]) for t in top] == [
        ("Salma B.", 2, 758), ("Omar", 1, 728), ("Nadia", 1, 379)]
    assert top[0]["phone"] == "0661220914"  # dernier téléphone saisi
    assert [(t["city"], t["orders"], t["revenue"]) for t in c["top_cities"]] == [
        ("Casablanca", 3, 1137), ("Rabat", 1, 728)]


def test_dashboard_customers_empty_month(client, manager):
    c = client.get("/api/stats/dashboard?month=2020-01", headers=manager).json()["customers"]
    assert c == {"clients": 0, "new_clients": 0, "returning_clients": 0, "returning_rate": None,
                 "top_customers": [], "top_cities": []}
