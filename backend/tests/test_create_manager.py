"""Création interactive du compte gérant (scripts/create_manager.py)."""
from sqlalchemy import select

from app.database import SessionLocal
from app.models import User
from scripts import create_manager
from tests.conftest import login

GOOD_PASSWORD = "un-mot-de-passe-solide"


def answers(*values):
    it = iter(values)
    return lambda _prompt: next(it)


def test_creates_active_manager_who_can_log_in(client, capsys):
    code = create_manager.main(
        ask=answers("  Nadia   Benali ", "Gerant.Nadia"),
        ask_secret=answers(GOOD_PASSWORD, GOOD_PASSWORD),
    )
    assert code == 0
    assert "gerant.nadia" in capsys.readouterr().out

    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.username == "gerant.nadia"))
    assert (user.full_name, user.role.value, user.status.value) == ("Nadia Benali", "manager", "active")
    assert user.must_change_password is False
    login(client, "gerant.nadia", GOOD_PASSWORD)


def test_refuses_taken_username_and_asks_again(capsys):
    # « boss » est créé par le conftest
    create_manager.main(ask=answers("Autre Gérant", "boss", "boss2"), ask_secret=answers(GOOD_PASSWORD, GOOD_PASSWORD))
    assert "déjà utilisé" in capsys.readouterr().out
    with SessionLocal() as db:
        assert db.scalar(select(User).where(User.username == "boss2")) is not None
        assert db.scalar(select(User.full_name).where(User.username == "boss")) == "Gérant"  # inchangé


def test_rejects_short_and_mismatched_passwords(capsys):
    create_manager.main(
        ask=answers("Nadia", "gerant.nadia"),
        ask_secret=answers("court", GOOD_PASSWORD, "different-mot-de-passe", GOOD_PASSWORD, GOOD_PASSWORD),
    )
    out = capsys.readouterr().out
    assert "12 caractères minimum" in out and "ne correspondent pas" in out


def test_rejects_invalid_username(capsys):
    create_manager.main(ask=answers("Nadia", "a b", "gerant.nadia"), ask_secret=answers(GOOD_PASSWORD, GOOD_PASSWORD))
    assert "Identifiant invalide" in capsys.readouterr().out
