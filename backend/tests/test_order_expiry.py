"""Annulation automatique des commandes restées « En attente » plus de 24 h."""
import time
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import update

from app.config import Settings
from app.database import SessionLocal
from app.jobs import run_order_expiry
from app.main import create_app
from app.models import ActivityLog, Order, OrderEvent, Variant
from app.services.orders import expire_pending_orders
from tests.conftest import order_payload

NOW = datetime.now(UTC)


def create(client, headers, product, qty=1):
    r = client.post("/api/orders", headers=headers, json=order_payload(product["variants"][0]["id"], qty))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def age(order_id: int, hours: float) -> None:
    """Fait comme si la commande (et son historique) dataient de `hours` heures."""
    when = NOW - timedelta(hours=hours)
    with SessionLocal() as db:
        db.execute(update(Order).where(Order.id == order_id).values(created_at=when))
        db.execute(update(OrderEvent).where(OrderEvent.order_id == order_id).values(created_at=when))
        db.commit()


def expire(now=None) -> list[str]:
    with SessionLocal() as db:
        refs = expire_pending_orders(db, now or NOW)
        db.commit()
    return refs


def get(client, headers, order_id):
    return client.get(f"/api/orders/{order_id}", headers=headers).json()


def stock(variant_id: int) -> int:
    with SessionLocal() as db:
        return db.get(Variant, variant_id).stock


def test_pending_order_cancelled_after_24h(client, manager, product):
    oid = create(client, manager, product, qty=2)
    age(oid, 25)
    assert expire() == [get(client, manager, oid)["ref"]]

    o = get(client, manager, oid)
    assert o["status"] == "cancelled"
    assert o["cancel_reason"] == "Non confirmée sous 24 h"
    assert o["expires_at"] is None
    last = o["events"][-1]
    assert last["to_status"] == "cancelled" and "automatique" in last["label"] and last["user_name"] is None
    # Aucun mouvement : une commande en attente n'avait rien retiré du stock
    assert stock(product["variants"][0]["id"]) == 5
    with SessionLocal() as db:
        log = db.query(ActivityLog).filter_by(action="order.expired").one()
        assert log.user_id is None and log.entity_id == oid


def test_recent_pending_order_kept_with_deadline(client, manager, product):
    oid = create(client, manager, product)
    age(oid, 23)
    assert expire() == []
    o = get(client, manager, oid)
    assert o["status"] == "pending"
    deadline = datetime.fromisoformat(o["expires_at"])
    assert abs(deadline - (NOW + timedelta(hours=1))) < timedelta(seconds=5)


def test_scheduled_call_postpones_cancellation(client, manager, product):
    oid = create(client, manager, product)
    age(oid, 30)
    call = NOW + timedelta(hours=3)
    r = client.post(f"/api/orders/{oid}/events", headers=manager,
                    json={"type": "call_scheduled", "scheduled_at": call.isoformat()})
    assert r.status_code == 201, r.text
    assert datetime.fromisoformat(r.json()["expires_at"]) == call + timedelta(hours=2)

    assert expire(NOW) == []                                  # 30 h, mais rappel prévu dans 3 h
    assert expire(call + timedelta(hours=1)) == []            # rappel passé, délai de 2 h pas écoulé
    assert len(expire(call + timedelta(hours=2, minutes=1))) == 1
    assert get(client, manager, oid)["status"] == "cancelled"


def test_past_call_does_not_postpone(client, manager, product):
    oid = create(client, manager, product)
    client.post(f"/api/orders/{oid}/events", headers=manager,
                json={"type": "call_scheduled", "scheduled_at": (NOW - timedelta(hours=20)).isoformat()})
    age(oid, 30)
    assert len(expire()) == 1


def test_confirmed_order_never_expires(client, manager, product):
    oid = create(client, manager, product, qty=2)
    client.post(f"/api/orders/{oid}/status", headers=manager, json={"status": "confirmed"})
    age(oid, 72)
    assert expire() == []
    assert get(client, manager, oid)["status"] == "confirmed"
    assert get(client, manager, oid)["expires_at"] is None
    assert stock(product["variants"][0]["id"]) == 3


def test_reopened_order_gets_fresh_24h(client, manager, product):
    oid = create(client, manager, product)
    client.post(f"/api/orders/{oid}/status", headers=manager, json={"status": "cancelled"})
    age(oid, 48)
    # Réouverture maintenant : nouveau délai de 24 h à partir de la réouverture
    client.post(f"/api/orders/{oid}/status", headers=manager, json={"status": "pending"})
    assert expire() == []
    assert get(client, manager, oid)["status"] == "pending"
    assert len(expire(NOW + timedelta(hours=24, minutes=5))) == 1


def test_order_locked_by_a_user_is_skipped(client, manager, product):
    """Une commande en cours de modification (ligne verrouillée) est laissée pour le passage suivant."""
    oid = create(client, manager, product)
    age(oid, 25)
    with SessionLocal() as other:
        other.query(Order).filter_by(id=oid).with_for_update(of=Order).one()
        assert expire() == []
    assert len(expire()) == 1


def test_job_commits(client, manager, product):
    oid = create(client, manager, product)
    age(oid, 25)
    assert len(run_order_expiry()) == 1
    assert get(client, manager, oid)["status"] == "cancelled"


def test_background_task_runs_at_startup(client, manager, product):
    oid = create(client, manager, product)
    age(oid, 25)
    app = create_app(Settings(_env_file=None, order_expiry_interval_seconds=3600))
    with TestClient(app):  # démarre le lifespan, donc la boucle (premier passage immédiat)
        for _ in range(50):
            if get(client, manager, oid)["status"] == "cancelled":
                break
            time.sleep(0.1)
    assert get(client, manager, oid)["status"] == "cancelled"


def test_seller_sees_deadline_on_board(client, make_seller, product):
    _, seller = make_seller()
    oid = create(client, seller, product)
    board = client.get("/api/orders/board", headers=seller).json()
    card = next(c for col in board["columns"] for c in col["orders"] if c["id"] == oid)
    assert card["expires_at"] is not None
