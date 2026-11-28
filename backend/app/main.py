from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import Settings, check_startup_settings, get_settings
from app.errors import register_error_handlers
from app.jobs import lifespan_with_jobs
from app.routers import auth, customers, misc, orders, products, sales, settings, stats, users


def create_app(s: Settings | None = None) -> FastAPI:
    s = s or get_settings()
    # Production : refuse de démarrer si la configuration n'est pas sûre (clé JWT…).
    check_startup_settings(s)

    # Production : pas de documentation publique (/docs, /redoc, /openapi.json).
    # Le contrat reste générable hors ligne : python -m scripts.export_openapi.
    docs = {"docs_url": None, "redoc_url": None, "openapi_url": None} if s.is_production else {}
    app = FastAPI(
        **docs,
        lifespan=lifespan_with_jobs(s.order_expiry_interval_seconds),
        title=s.app_name,
        version="1.0.5",
        description=(
            "API de gestion de stock et de commandes COD (cash on delivery). "
            "Authentification : `Authorization: Bearer <token>` obtenu via `POST /api/auth/login`. "
            "Toutes les erreurs ont la forme `{error: {code, message, details?}}`."
        ),
    )
    app.add_middleware(
        CORSMiddleware, allow_origins=s.cors_list, allow_credentials=True,
        allow_methods=["*"], allow_headers=["*"], expose_headers=["Content-Disposition"],
    )
    register_error_handlers(app)

    api = "/api"
    for r in (auth.router, users.router, settings.router, products.router, orders.router,
              sales.router, stats.router, customers.router, misc.router):
        app.include_router(r, prefix=api)

    Path(s.media_dir).mkdir(parents=True, exist_ok=True)
    app.mount(s.media_url, StaticFiles(directory=s.media_dir), name="media")

    @app.get("/health", tags=["Divers"])
    def health():
        return {"status": "ok"}

    return app


app = create_app()
