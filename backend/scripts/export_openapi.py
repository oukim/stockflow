"""Écrit docs/openapi.json (à régénérer après chaque changement d'API).

    python -m scripts.export_openapi
"""
import json
from pathlib import Path

from app.main import app

out = Path(__file__).resolve().parent.parent / "docs" / "openapi.json"
out.write_text(json.dumps(app.openapi(), ensure_ascii=False, indent=2), encoding="utf-8")
print(f"OK — {out}")
