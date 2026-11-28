"""Tâches périodiques lancées avec l'API (une seule instance suffit, voir README).

- Annulation des commandes restées « En attente » (services/orders.expire_pending_orders).
"""
import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from starlette.concurrency import run_in_threadpool

from app.database import SessionLocal
from app.services.orders import expire_pending_orders

logger = logging.getLogger("app.jobs")


def run_order_expiry() -> list[str]:
    """Un passage : annule les commandes échues et valide la transaction."""
    with SessionLocal() as db:
        refs = expire_pending_orders(db)
        db.commit()
    if refs:
        logger.warning("Commandes annulées automatiquement (non confirmées sous 24 h) : %s", ", ".join(refs))
    return refs


async def _order_expiry_loop(interval: int) -> None:
    while True:
        try:
            await run_in_threadpool(run_order_expiry)
        except Exception:  # une erreur (base indisponible…) ne doit pas arrêter la boucle
            logger.exception("Échec de l'annulation automatique des commandes")
        await asyncio.sleep(interval)


def lifespan_with_jobs(interval: int):
    """Lifespan FastAPI : démarre la boucle si interval > 0, l'arrête proprement à l'extinction."""

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        task = asyncio.create_task(_order_expiry_loop(interval)) if interval > 0 else None
        yield
        if task:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    return lifespan
