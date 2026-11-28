"""Écran « Clients » — réservé au gérant."""
from fastapi import APIRouter, Query

from app.deps import DB, Manager
from app.schemas.common import Page
from app.schemas.customers import CustomerCity, CustomerPeriod, CustomerRow, CustomerSort, Segment
from app.services import customers as svc

router = APIRouter(prefix="/customers", tags=["Clients"])


@router.get("", response_model=Page[CustomerRow], summary="Liste des clients (agrégée depuis les commandes)")
def list_customers(
    db: DB,
    _: Manager,
    q: str | None = Query(default=None, description="Nom ou téléphone (espaces et +212 ignorés)"),
    city: str | None = Query(default=None, description="Clients ayant commandé dans cette ville"),
    segment: Segment | None = None,
    period: CustomerPeriod = Query("all", description="Dernière commande dans les N derniers jours"),
    sort: CustomerSort = "-revenue",
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
):
    items, total = svc.list_customers(db, q, city, segment, period, sort, page, page_size)
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.get("/cities", response_model=list[CustomerCity], summary="Villes des clients (filtre)")
def list_cities(db: DB, _: Manager):
    return svc.customer_cities(db)
