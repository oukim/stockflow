from datetime import UTC, datetime, timedelta

from sqlalchemy import update

from app.database import SessionLocal
from app.models import Order
from tests.conftest import order_payload


def _order(client, h, vid, qty=1, status="delivered", **kw):
    oid = client.post("/api/orders", headers=h, json=order_payload(vid, qty, **kw)).json()["id"]
    if status in ("confirmed", "delivered"):
        client.post(f"/api/orders/{oid}/status", headers=h, json={"status": "confirmed"})
    if status == "delivered":
        client.post(f"/api/orders/{oid}/status", headers=h, json={"status": "delivered"})
    if status == "cancelled":
        client.post(f"/api/orders/{oid}/status", headers=h, json={"status": "cancelled"})
    return oid


def _setup(client, h, product):
    m, l = (v["id"] for v in product["variants"])
    # Salma : 2 livraisons, téléphone saisi de deux façons → fidèle (758)
    _order(client, h, m)                                           # « 06 61 22 09 14 », Casablanca
    _order(client, h, m, customer_name="Salma B.", customer_phone="0661220914", city=" casablanca ")
    # Omar : 1 livraison (728), numéro au format international → nouveau
    _order(client, h, m, 2, customer_name="Omar", customer_phone="+212 700 000 001", city="Rabat")
    # Nadia : que des annulations → sans livraison
    nadia = _order(client, h, m, status="cancelled", customer_name="Nadia", customer_phone="0700000002", city="Fès")
    # Imane : 1 livraison + 1 commande en attente → nouveau, 2 commandes
    _order(client, h, l, customer_name="Imane", customer_phone="0700000003", city="Rabat")
    _order(client, h, l, status="pending", customer_name="Imane", customer_phone="0700000003", city="Rabat")
    return nadia


def _keys(client, h, qs=""):
    body = client.get(f"/api/customers{qs}", headers=h).json()
    return [c["key"] for c in body["items"]]


SALMA, OMAR, NADIA, IMANE = "0661220914", "0700000001", "0700000002", "0700000003"


def test_customers_list(client, manager, product):
    _setup(client, manager, product)
    body = client.get("/api/customers", headers=manager).json()
    assert body["total"] == 4
    assert [c["key"] for c in body["items"]] == [SALMA, OMAR, IMANE, NADIA]  # tri par CA décroissant

    salma = body["items"][0]
    assert (salma["name"], salma["phone"], salma["city"]) == ("Salma B.", "0661220914", "casablanca")
    assert (salma["orders"], salma["delivered"], salma["revenue"], salma["average_basket"]) == (2, 2, 758, 379)
    assert salma["segment"] == "returning"
    nadia = body["items"][3]
    assert (nadia["delivered"], nadia["cancelled"], nadia["revenue"]) == (0, 1, 0)
    assert nadia["average_basket"] is None and nadia["segment"] == "no_delivery"
    imane = body["items"][2]
    assert (imane["orders"], imane["delivered"], imane["segment"]) == (2, 1, "new")


def test_customers_filters(client, manager, product):
    nadia = _setup(client, manager, product)
    assert _keys(client, manager, "?segment=new") == [OMAR, IMANE]
    assert _keys(client, manager, "?segment=returning") == [SALMA]
    assert _keys(client, manager, "?segment=no_delivery") == [NADIA]

    assert _keys(client, manager, "?q=salma") == [SALMA]
    assert _keys(client, manager, "?q=07 00 00 00 01") == [OMAR]    # espaces ignorés
    assert _keys(client, manager, "?q=%2B212700000001") == [OMAR]   # « +212… » → « 0… »
    assert _keys(client, manager, "?city=rabat") == [OMAR, IMANE]
    assert _keys(client, manager, "?city=%20CASABLANCA%20") == [SALMA]

    assert _keys(client, manager, "?sort=name") == [IMANE, NADIA, OMAR, SALMA]
    assert _keys(client, manager, "?sort=-orders") == [SALMA, IMANE, OMAR, NADIA]

    # Période = date de la dernière commande
    db = SessionLocal()
    db.execute(update(Order).where(Order.id == nadia).values(created_at=datetime.now(UTC) - timedelta(days=60)))
    db.commit()
    db.close()
    assert NADIA not in _keys(client, manager, "?period=30d")
    assert NADIA in _keys(client, manager, "?period=90d")

    page = client.get("/api/customers?page_size=2&page=2", headers=manager).json()
    assert page["total"] == 4 and [c["key"] for c in page["items"]] == [IMANE, NADIA]


def test_customer_cities_and_rights(client, manager, make_seller, product):
    _setup(client, manager, product)
    cities = client.get("/api/customers/cities", headers=manager).json()
    assert [(c["city"].lower(), c["customers"]) for c in cities] == [("rabat", 2), ("casablanca", 1), ("fès", 1)]

    _, seller = make_seller()
    assert client.get("/api/customers", headers=seller).status_code == 403
    assert client.get("/api/customers/cities", headers=seller).status_code == 403
