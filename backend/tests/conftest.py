"""Les tests tournent sur une vraie base PostgreSQL (TEST_DATABASE_URL), vidée
avant chaque test. Aucune donnée de la base principale n'est touchée."""
import os
import warnings

warnings.filterwarnings("ignore", category=DeprecationWarning)

os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://cod:cod@localhost:5432/cod_stock_test"
)
os.environ.setdefault("MEDIA_DIR", "/tmp/cod-test-media")
os.environ["ORDER_EXPIRY_INTERVAL_SECONDS"] = "0"  # tâche périodique : appelée explicitement dans les tests

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app import models  # noqa: E402,F401
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.enums import Role  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Category, ShopSettings, User  # noqa: E402
from app.security import hash_password  # noqa: E402
from app.services import login_throttle  # noqa: E402

PASSWORD = "secret123"
SELLER_PASSWORD = "vendeur-mdp1"


@pytest.fixture(scope="session", autouse=True)
def _schema():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


@pytest.fixture(autouse=True)
def _clean():
    tables = ", ".join(t.name for t in reversed(Base.metadata.sorted_tables))
    with engine.begin() as conn:
        conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
        conn.execute(text("ALTER SEQUENCE order_number_seq RESTART WITH 4001"))
    db = SessionLocal()
    db.add(ShopSettings(id=1))
    db.add(User(full_name="Gérant", username="boss", role=Role.manager, password_hash=hash_password(PASSWORD)))
    db.add(Category(name="Sweats"))
    db.commit()
    db.close()
    login_throttle.reset()  # limiteur en mémoire : chaque test repart de zéro
    yield


@pytest.fixture
def client():
    return TestClient(app)


def login(client, username, password=PASSWORD):
    r = client.post("/api/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def manager(client):
    return login(client, "boss")


@pytest.fixture
def make_seller(client, manager):
    def _make(username="sara.idrissi", change_password=True, **perms):
        """Crée un vendeur et le connecte ; par défaut, remplace aussi son mot de passe provisoire
        (sans quoi l'API refuse tout avec password_change_required)."""
        r = client.post("/api/users", headers=manager, json={
            "full_name": "Sara Idrissi", "phone": "0611223344", "username": username,
            "permissions": {"can_edit_products": True, "can_manage_orders": True,
                            "can_delete_products": False, **perms},
        })
        assert r.status_code == 201, r.text
        body = r.json()
        headers = login(client, username, body["temporary_password"])
        if change_password:
            r = client.post("/api/auth/change-password", headers=headers, json={
                "current_password": body["temporary_password"], "new_password": SELLER_PASSWORD,
            })
            assert r.status_code == 200, r.text
        return body["user"]["id"], headers

    return _make


@pytest.fixture
def product(client, manager):
    """Hoodie : 2 tailles × 1 couleur, 5 pièces chacune. Achat 145, vente 349."""
    r = client.post("/api/products", headers=manager, json={
        "name": "Hoodie oversize Nomade", "sku": "sf-hoo-001", "category_id": 1,
        "buy_price": 145, "sell_price": 349,
        "variants": [{"size": "M", "color": "Sable", "stock": 5}, {"size": "L", "color": "Sable", "stock": 5}],
    })
    assert r.status_code == 201, r.text
    return r.json()


def order_payload(variant_id, qty=1, **kw):
    return {"customer_name": "Salma Bennani", "customer_phone": "06 61 22 09 14", "city": "Casablanca",
            "source": "instagram", "items": [{"variant_id": variant_id, "quantity": qty}], **kw}
