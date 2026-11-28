"""Export CSV des commandes : neutralisation des formules (injection CSV / DDE)."""
import csv
import io

import pytest

from app.routers.orders import _csv_text
from tests.conftest import SELLER_PASSWORD, login, order_payload


def export_rows(client, headers) -> list[dict]:
    r = client.get("/api/orders/export", headers=headers)
    assert r.status_code == 200, r.text
    return list(csv.DictReader(io.StringIO(r.content.decode("utf-8-sig")), delimiter=";"))


@pytest.fixture
def trapped_seller(client, manager):
    """Vendeur dont le nom commence par « = »."""
    r = client.post("/api/users", headers=manager, json={"full_name": "=Vendeur piégé", "username": "piege"})
    temp = r.json()["temporary_password"]
    headers = login(client, "piege", temp)
    client.post("/api/auth/change-password", headers=headers,
                json={"current_password": temp, "new_password": SELLER_PASSWORD})
    return headers


def test_formula_cells_are_neutralized(client, manager, trapped_seller):
    r = client.post("/api/products", headers=manager, json={
        "name": "@SUM(1+1)", "sku": "piege-1", "category_id": 1, "buy_price": 10, "sell_price": 100,
        "variants": [{"size": "M", "color": "Noir", "stock": 5}],
    })
    vid = r.json()["variants"][0]["id"]
    r = client.post("/api/orders", headers=trapped_seller, json=order_payload(
        vid,
        customer_name='=HYPERLINK("http://evil.example","clic")',
        customer_phone="+212 6 61 22 09 14",
        city="+cmd|' /C calc'!A0",
        address="-2+3+cmd|' /C calc'!A0",
    ))
    assert r.status_code == 201, r.text

    [row] = export_rows(client, manager)
    assert row["Client"] == '\'=HYPERLINK("http://evil.example","clic")'
    assert row["Ville"] == "'+cmd|' /C calc'!A0"
    assert row["Adresse"] == "'-2+3+cmd|' /C calc'!A0"
    assert row["Articles"] == "'@SUM(1+1) × 1"
    assert row["Vendeur"] == "'=Vendeur piégé"
    # Téléphone déjà normalisé (« + » et chiffres) : non modifié
    assert row["Téléphone"] == "+212661220914"


@pytest.mark.parametrize("value", ["=1+1", "+1", "-1", "@A1", "\t=1+1", "\r=1+1"])
def test_csv_text_prefixes_dangerous_starts(value):
    assert _csv_text(value) == "'" + value


@pytest.mark.parametrize("value", ["Salma", "", "1+1", "a=b", "Rue 5 - Maarif", "'déjà"])
def test_csv_text_keeps_safe_values(value):
    assert _csv_text(value) == value


def test_leading_whitespace_is_stripped_then_neutralized(client, manager, product):
    """L'API retire tabulation / retour chariot en tête ; la formule qui suit reste neutralisée."""
    vid = product["variants"][0]["id"]
    r = client.post("/api/orders", headers=manager, json=order_payload(vid, customer_name="\t=1+1 Salma"))
    assert r.status_code == 201, r.text
    [row] = export_rows(client, manager)
    assert row["Client"] == "'=1+1 Salma"


def test_normal_values_untouched(client, manager, product):
    vid = product["variants"][0]["id"]
    client.post("/api/orders", headers=manager, json=order_payload(vid, address="12 rue Atlas", discount=10))
    [row] = export_rows(client, manager)
    assert row["Client"] == "Salma Bennani"
    assert row["Ville"] == "Casablanca"
    assert row["Adresse"] == "12 rue Atlas"
    assert row["Articles"] == "Hoodie oversize Nomade × 1"
    assert row["Vendeur"] == "Gérant"
    assert row["Téléphone"] == "0661220914"
    assert row["Référence"].startswith("#C-") or row["Référence"].startswith("C-")
    # Montants : valeurs numériques, jamais préfixées
    assert row["Remise"] == "10.00" and not row["Total"].startswith("'")
