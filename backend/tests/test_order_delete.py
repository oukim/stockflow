"""Suppression d'une commande saisie par erreur : en attente ou annulée uniquement, droit « commandes »."""
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select, update

from app.database import SessionLocal
from app.models import Order, OrderEvent, OrderItem, StockMovement
from app.services.orders import expire_pending_orders
from tests.conftest import order_payload


def new_order(client, headers, product, **kw):
    r = client.post("/api/orders", headers=headers, json=order_payload(product["variants"][0]["id"], **kw))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def status(client, headers, oid, st):
    r = client.post(f"/api/orders/{oid}/status", headers=headers, json={"status": st})
    assert r.status_code == 200, r.text


def count(model, **where):
    with SessionLocal() as db:
        stmt = select(func.count()).select_from(model)
        for k, v in where.items():
            stmt = stmt.where(getattr(model, k) == v)
        return db.scalar(stmt)


def test_delete_pending_order(client, manager, make_seller, product):
    _, sara = make_seller("sara.idrissi")
    _, mehdi = make_seller("mehdi.alaoui")
    oid = new_order(client, mehdi, product, customer_name="Erreur de saisie")
    keep = new_order(client, mehdi, product)

    # Tout compte ayant le droit « commandes » peut supprimer, y compris la commande d'un autre vendeur
    assert client.delete(f"/api/orders/{oid}", headers=sara).status_code == 204
    assert client.get(f"/api/orders/{oid}", headers=manager).status_code == 404
    assert [o["id"] for o in client.get("/api/orders", headers=manager).json()["items"]] == [keep]
    assert count(OrderItem, order_id=oid) == 0 and count(OrderEvent, order_id=oid) == 0

    # Tracée dans le journal d'activité
    act = client.get("/api/activity", headers=manager).json()[0]
    assert act["action"] == "order.deleted" and act["user_name"] == "Sara Idrissi"
    assert "Erreur de saisie" in act["message"]

    # Une seconde suppression : introuvable
    assert client.delete(f"/api/orders/{oid}", headers=sara).status_code == 404


def test_delete_cancelled_order_keeps_stock_history(client, manager, product):
    vid = product["variants"][0]["id"]
    oid = new_order(client, manager, product)
    status(client, manager, oid, "confirmed")   # stock 5 → 4
    status(client, manager, oid, "cancelled")   # stock 4 → 5
    movements = count(StockMovement, variant_id=vid)
    assert client.delete(f"/api/orders/{oid}", headers=manager).status_code == 204
    # Stock inchangé, mouvements conservés (détachés de la commande supprimée)
    p = client.get(f"/api/products/{product['id']}", headers=manager).json()
    assert p["total_stock"] == 10
    assert count(StockMovement, variant_id=vid) == movements
    assert count(StockMovement, order_id=oid) == 0


def test_delete_auto_cancelled_order(client, manager, product):
    oid = new_order(client, manager, product)
    when = datetime.now(UTC) - timedelta(hours=30)
    with SessionLocal() as db:
        db.execute(update(Order).where(Order.id == oid).values(created_at=when))
        db.execute(update(OrderEvent).where(OrderEvent.order_id == oid).values(created_at=when))
        db.commit()
        assert len(expire_pending_orders(db)) == 1
        db.commit()
    assert client.delete(f"/api/orders/{oid}", headers=manager).status_code == 204


def test_confirmed_delivered_returned_not_deletable(client, manager, product):
    steps = {"confirmed": ["confirmed"], "delivered": ["confirmed", "delivered"], "returned": ["confirmed", "delivered", "returned"]}
    for final, path in steps.items():
        oid = new_order(client, manager, product)
        for st in path:
            status(client, manager, oid, st)
        r = client.delete(f"/api/orders/{oid}", headers=manager)
        assert r.status_code == 409, final
        err = r.json()["error"]
        assert err["code"] == "order_not_deletable" and err["details"]["status"] == final
        assert client.get(f"/api/orders/{oid}", headers=manager).json()["status"] == final


def test_delete_requires_manage_orders_right(client, manager, make_seller, product):
    oid = new_order(client, manager, product)
    _, walid = make_seller("walid.naciri", can_manage_orders=False)
    r = client.delete(f"/api/orders/{oid}", headers=walid)
    assert r.status_code == 403
    assert client.get(f"/api/orders/{oid}", headers=manager).status_code == 200
    assert client.delete("/api/orders/999999", headers=manager).status_code == 404


def test_deleted_order_leaves_stats(client, manager, product):
    oid = new_order(client, manager, product)
    status(client, manager, oid, "cancelled")
    other = new_order(client, manager, product)
    status(client, manager, other, "confirmed")
    before = client.get("/api/stats/dashboard", headers=manager).json()["confirmation"]
    assert before == {"processed": 2, "confirmed": 1, "cancelled": 1, "rate": 50.0}
    client.delete(f"/api/orders/{oid}", headers=manager)
    after = client.get("/api/stats/dashboard", headers=manager).json()["confirmation"]
    assert after == {"processed": 1, "confirmed": 1, "cancelled": 0, "rate": 100.0}
