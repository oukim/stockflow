"""Écran Équipe : taux de confirmation partagé 50/50 entre le vendeur qui a créé la commande
et celui qui l'a confirmée ou annulée. Le gérant ne fait jamais partie du partage."""
import importlib.util
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import select, text, update

from app.database import SessionLocal, engine
from app.models import Order, OrderEvent
from app.services.orders import expire_pending_orders
from app.services.stats import processing_credits
from tests.conftest import order_payload

MIGRATION = Path(__file__).resolve().parents[1] / "alembic" / "versions" / "0005_orders_processed_by.py"


@pytest.fixture
def team(client, manager, make_seller, product):
    """Deux vendeurs (A = Sara, B = Mehdi), le gérant, et des raccourcis."""
    a_id, a = make_seller("sara.idrissi")
    b_id, b = make_seller("mehdi.alaoui")
    vid = product["variants"][0]["id"]

    class T:
        pass

    t = T()
    t.a_id, t.a, t.b_id, t.b, t.boss = a_id, a, b_id, b, manager
    t.new = lambda h: client.post("/api/orders", headers=h, json=order_payload(vid)).json()["id"]

    def status(h, oid, st, **kw):
        r = client.post(f"/api/orders/{oid}/status", headers=h, json={"status": st, **kw})
        assert r.status_code == 200, r.text
    t.status = status

    def stats():
        rows = client.get("/api/stats/team?period=all", headers=manager).json()["sellers"]
        return {r["user_id"]: (r["confirmed"], r["cancelled"], r["confirmation_rate"]) for r in rows}
    t.stats = stats
    return t


def processed_by(oid):
    with SessionLocal() as db:
        return db.get(Order, oid).processed_by_id


def auto_cancel(oid):
    """Vieillit la commande et son historique de 30 h, puis lance l'annulation automatique."""
    when = datetime.now(UTC) - timedelta(hours=30)
    with SessionLocal() as db:
        db.execute(update(Order).where(Order.id == oid).values(created_at=when))
        db.execute(update(OrderEvent).where(OrderEvent.order_id == oid).values(created_at=when))
        db.commit()
        assert len(expire_pending_orders(db)) == 1
        db.commit()


def test_created_by_a_confirmed_by_b(team):
    oid = team.new(team.a)
    team.status(team.b, oid, "confirmed")
    assert processed_by(oid) == team.b_id
    s = team.stats()
    assert s[team.a_id] == (0.5, 0.0, 100.0)
    assert s[team.b_id] == (0.5, 0.0, 100.0)


def test_created_and_confirmed_by_a(team):
    oid = team.new(team.a)
    team.status(team.a, oid, "confirmed")
    team.status(team.a, oid, "delivered")  # livrée : compte toujours comme confirmée, pour A seul
    assert processed_by(oid) == team.a_id
    s = team.stats()
    assert s[team.a_id] == (1.0, 0.0, 100.0)
    assert s[team.b_id] == (0.0, 0.0, None)


def test_confirmed_by_manager(team):
    oid = team.new(team.a)
    team.status(team.boss, oid, "confirmed")
    s = team.stats()
    assert s[team.a_id] == (1.0, 0.0, 100.0)
    assert s[team.b_id] == (0.0, 0.0, None)


def test_created_by_manager_confirmed_by_seller(team):
    oid = team.new(team.boss)
    team.status(team.b, oid, "confirmed")
    assert processed_by(oid) == team.b_id
    s = team.stats()
    assert s[team.b_id] == (1.0, 0.0, 100.0)
    assert s[team.a_id] == (0.0, 0.0, None)


def test_created_and_processed_by_manager_counts_for_nobody(team):
    team.status(team.boss, team.new(team.boss), "confirmed")
    team.status(team.boss, team.new(team.boss), "cancelled")
    assert all(v == (0.0, 0.0, None) for v in team.stats().values())


def test_auto_cancelled(team):
    oid = team.new(team.a)
    auto_cancel(oid)
    assert processed_by(oid) is None
    s = team.stats()
    assert s[team.a_id] == (0.0, 1.0, 0.0)
    assert s[team.b_id] == (0.0, 0.0, None)


def test_cancelled_by_b_shared(team):
    oid = team.new(team.a)
    team.status(team.b, oid, "cancelled", cancel_reason="Client injoignable")
    s = team.stats()
    assert s[team.a_id] == (0.0, 0.5, 0.0)
    assert s[team.b_id] == (0.0, 0.5, 0.0)


def test_reopened_order_is_reattributed(team):
    """Remise en attente : processed_by repart à NULL ; seul le dernier traitement compte."""
    oid = team.new(team.a)
    team.status(team.b, oid, "confirmed")
    team.status(team.a, oid, "pending")
    assert processed_by(oid) is None
    team.status(team.a, oid, "cancelled")
    assert processed_by(oid) == team.a_id
    s = team.stats()
    assert s[team.a_id] == (0.0, 1.0, 0.0)
    assert s[team.b_id] == (0.0, 0.0, None)


def test_later_transitions_keep_processor(team):
    """Livrer, retourner ou annuler une commande déjà confirmée ne change pas qui l'a traitée."""
    oid = team.new(team.a)
    team.status(team.b, oid, "confirmed")
    team.status(team.a, oid, "delivered")
    team.status(team.a, oid, "returned", restock=True)
    assert processed_by(oid) == team.b_id
    other = team.new(team.a)
    team.status(team.b, other, "confirmed")
    team.status(team.a, other, "cancelled")  # confirmée → annulée : compte comme annulée, toujours partagée
    assert processed_by(other) == team.b_id
    s = team.stats()
    assert s[team.a_id] == (0.5, 0.5, 50.0)
    assert s[team.b_id] == (0.5, 0.5, 50.0)


def test_rate_with_half_credits_and_dashboard_unchanged(client, team):
    team.status(team.a, team.new(team.a), "confirmed")    # A : 1 confirmée
    team.status(team.b, team.new(team.a), "confirmed")    # A : 0,5 / B : 0,5 confirmée
    team.status(team.a, team.new(team.a), "cancelled")    # A : 1 annulée
    team.status(team.b, team.new(team.b), "cancelled")    # B : 1 annulée
    s = team.stats()
    assert s[team.a_id] == (1.5, 1.0, 60.0)
    assert s[team.b_id] == (0.5, 1.0, 33.3)
    t = client.get("/api/stats/team?period=all", headers=team.boss).json()
    assert t["best_confirmation_rate"] == 60.0
    a = next(r for r in t["sellers"] if r["user_id"] == team.a_id)
    assert a["orders"] == 3  # commandes créées : sans partage
    # Taux global du Dashboard : commandes, sans partage (2 confirmées / 4 traitées)
    assert client.get("/api/stats/dashboard", headers=team.boss).json()["confirmation"] == {
        "processed": 4, "confirmed": 2, "cancelled": 2, "rate": 50.0}


@pytest.mark.parametrize("creator,processor,expected", [
    (1, 2, {1: 0.5, 2: 0.5}),
    (1, 1, {1: 1.0}),
    (1, None, {1: 1.0}),        # gérant, annulation automatique
    (None, 2, {2: 1.0}),        # créée par le gérant
    (None, None, {}),
])
def test_processing_credits(creator, processor, expected):
    assert processing_credits(creator, processor) == expected


def test_migration_backfills_history(team):
    """Migration 0005 : processed_by_id repris du dernier changement de statut depuis « En attente »."""
    a_by_b = team.new(team.a)
    team.status(team.b, a_by_b, "confirmed")
    team.status(team.a, a_by_b, "delivered")                # transition ultérieure : ignorée
    by_boss = team.new(team.a)
    team.status(team.boss, by_boss, "cancelled")
    reopened = team.new(team.b)
    team.status(team.a, reopened, "confirmed")
    team.status(team.a, reopened, "pending")
    team.status(team.b, reopened, "confirmed")              # dernier traitement : B
    still_pending = team.new(team.a)
    team.status(team.b, still_pending, "confirmed")
    team.status(team.b, still_pending, "pending")           # de nouveau en attente : reste NULL
    auto = team.new(team.a)
    auto_cancel(auto)

    expected = {a_by_b: team.b_id, by_boss: 1, reopened: team.b_id, still_pending: None, auto: None}
    with SessionLocal() as db:
        # Les événements ont parfois le même horodatage (même transaction rapide) : on les espace
        for ev in db.scalars(select(OrderEvent).order_by(OrderEvent.id)).all():
            ev.created_at = datetime(2026, 1, 1, tzinfo=UTC) + timedelta(minutes=ev.id)
        db.execute(update(Order).values(processed_by_id=None))  # état d'une base 1.0.1
        db.commit()

    spec = importlib.util.spec_from_file_location("migration_0005", MIGRATION)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    with engine.begin() as conn:
        conn.execute(text(migration.BACKFILL))

    with SessionLocal() as db:
        got = {o.id: o.processed_by_id for o in db.scalars(select(Order)).all()}
    assert got == expected
