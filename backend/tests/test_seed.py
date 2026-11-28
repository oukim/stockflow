"""Le script de démo refuse de s'exécuter en production."""
import os
import subprocess
import sys
from pathlib import Path

import pytest

from app.config import get_settings
from app.database import SessionLocal
from app.models import User
from scripts import seed

BACKEND = Path(__file__).resolve().parents[1]


def user_count() -> int:
    with SessionLocal() as db:
        return db.query(User).count()


def test_seed_refuses_in_production(monkeypatch, capsys):
    monkeypatch.setenv("APP_ENV", "production")
    get_settings.cache_clear()
    try:
        with pytest.raises(SystemExit) as exc:
            seed.main(["--reset"])
    finally:
        get_settings.cache_clear()
    assert exc.value.code == 1
    assert "APP_ENV=production" in capsys.readouterr().err
    assert user_count() == 1  # rien n'a été effacé ni créé


def test_seed_command_exits_non_zero_in_production():
    """Lancé comme en vrai (python -m scripts.seed --reset) : code de sortie non nul, base intacte."""
    env = {**os.environ, "APP_ENV": "production"}  # DATABASE_URL = base de test (conftest)
    r = subprocess.run([sys.executable, "-m", "scripts.seed", "--reset"], cwd=BACKEND, env=env,
                       capture_output=True, text=True, timeout=60)
    assert r.returncode != 0
    assert "ne doit jamais être lancé en production" in r.stderr
    assert user_count() == 1
