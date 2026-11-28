"""Sources de commande : Snapchat proposé avec les autres (formulaire, filtres, export, ventes)."""
from tests.conftest import order_payload


def test_snapchat_source(client, manager, make_seller, product):
    sources = client.get("/api/meta", headers=manager).json()["order_sources"]
    assert {"value": "snapchat", "label": "Snapchat"} in sources
    assert [s["value"] for s in sources][:3] == ["instagram", "tiktok", "snapchat"]

    _, seller = make_seller()
    vid = product["variants"][0]["id"]
    r = client.post("/api/orders", headers=seller, json=order_payload(vid, source="snapchat"))
    assert r.status_code == 201, r.text
    o = r.json()
    assert o["source"] == "snapchat"
    assert o["events"][0]["label"] == "Commande reçue — Snapchat"
    client.post("/api/orders", headers=seller, json=order_payload(vid, source="instagram"))

    assert [x["id"] for x in client.get("/api/orders?source=snapchat", headers=seller).json()["items"]] == [o["id"]]
    lines = client.get("/api/orders/export?source=snapchat", headers=manager).content.decode("utf-8-sig").splitlines()
    assert len(lines) == 2 and ";Snapchat;" in lines[1]

    client.post(f"/api/orders/{o['id']}/status", headers=seller, json={"status": "confirmed"})
    client.post(f"/api/orders/{o['id']}/status", headers=seller, json={"status": "delivered"})
    rows = client.get("/api/sales?source=snapchat", headers=seller).json()
    assert rows["total"] == 1 and rows["items"][0]["source_label"] == "Snapchat"

    # Source inconnue : refusée
    assert client.post("/api/orders", headers=seller, json=order_payload(vid, source="myspace")).status_code == 422
