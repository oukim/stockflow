"""Initialisation d'une base de production : boutique + gérant, rien d'autre."""
import os
import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy import func, select, text

from app.database import SessionLocal, engine
from app.models import Category, Order, Product, ShopSettings, User
from scripts import init_prod
from tests.conftest import login

BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture
def empty_db():
    """Base vide (le conftest crée un gérant, une catégorie et les réglages)."""
    with engine.begin() as conn:
        conn.execute(text("TRUNCATE users, categories, shop_settings RESTART IDENTITY CASCADE"))


def count(model) -> int:
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(model))


def test_creates_shop_and_manager_only(client, empty_db, capsys):
    password = init_prod.main([])
    out = capsys.readouterr().out
    assert "gerant" in out and password in out

    with SessionLocal() as db:
        [manager] = db.scalars(select(User)).all()
        shop = db.get(ShopSettings, 1)
    assert (manager.username, manager.full_name, manager.role.value) == ("gerant", "Gérant", "manager")
    assert manager.must_change_password is True
    assert (shop.shop_name, shop.currency) == ("StockFlow", "MAD")
    assert count(Category) == count(Product) == count(Order) == 0

    # Connexion possible, mais changement de mot de passe exigé avant tout le reste
    headers = login(client, "gerant", password)
    assert client.get("/api/auth/me", headers=headers).json()["role"] == "manager"
    r = client.get("/api/products", headers=headers)
    assert r.status_code == 403 and r.json()["error"]["code"] == "password_change_required"
    client.post("/api/auth/change-password", headers=headers,
                json={"current_password": password, "new_password": "Un-vrai-mdp-2026"})
    assert client.get("/api/products", headers=headers).json()["total"] == 0
    assert client.get("/api/categories", headers=headers).json() == []
    assert client.get("/api/settings", headers=headers).json()["shop_name"] == "StockFlow"


def test_refuses_when_accounts_exist(capsys):
    with pytest.raises(SystemExit) as exc:
        init_prod.main([])
    assert exc.value.code == 1
    assert "déjà des comptes" in capsys.readouterr().err
    with SessionLocal() as db:
        assert [u.username for u in db.scalars(select(User))] == ["boss"]  # rien de modifié


def test_runs_in_production(empty_db):
    """Contrairement au script de démo, il s'exécute avec APP_ENV=production."""
    env = {**os.environ, "APP_ENV": "production"}  # DATABASE_URL = base de test (conftest)
    r = subprocess.run([sys.executable, "-m", "scripts.init_prod"], cwd=BACKEND, env=env,
                       capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert "Mot de passe provisoire" in r.stdout
    assert count(User) == 1
