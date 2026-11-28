"""Écran « Clients » : agrégation des commandes par client.

Il n'y a pas de table clients : un client est un numéro de téléphone normalisé
(voir `stats.phone_key`), et ses informations viennent de ses commandes.
- Segment : `new` = 1 commande livrée, `returning` = 2 et plus, `no_delivery` = aucune.
- Période : date de la dernière commande (tous statuts).
"""
import re
from datetime import datetime, timedelta

from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session

from app.enums import OrderStatus
from app.models import Order
from app.services.stats import ZERO, latest, phone_key, tz

PERIOD_DAYS = {"7d": 7, "30d": 30, "90d": 90}


def _customers_query() -> Select:
    key = phone_key()
    delivered = func.count(Order.id).filter(Order.status == OrderStatus.delivered)
    revenue = func.coalesce(func.sum(Order.total).filter(Order.status == OrderStatus.delivered), ZERO)
    return select(
        key.label("key"),
        latest(Order.customer_name, Order.created_at).label("name"),
        latest(Order.customer_phone, Order.created_at).label("phone"),
        latest(func.trim(Order.city), Order.created_at).label("city"),
        func.count(Order.id).label("orders"),
        delivered.label("delivered"),
        func.count(Order.id).filter(Order.status == OrderStatus.cancelled).label("cancelled"),
        func.count(Order.id).filter(Order.status == OrderStatus.returned).label("returned"),
        revenue.label("revenue"),
        func.min(Order.created_at).label("first_order_at"),
        func.max(Order.created_at).label("last_order_at"),
    ).group_by(key)


def list_customers(
    db: Session, q: str | None, city: str | None, segment: str | None, period: str, sort: str,
    page: int, page_size: int,
) -> tuple[list[dict], int]:
    stmt = _customers_query()
    delivered = func.count(Order.id).filter(Order.status == OrderStatus.delivered)

    if q and q.strip():
        term = q.strip()
        conds = [func.bool_or(Order.customer_name.ilike(f"%{term}%"))]
        digits = re.sub(r"\D", "", term)
        if len(digits) >= 3:  # « 0661 », « 06 61 22 » : recherche sur le téléphone normalisé
            conds.append(func.bool_or(phone_key().like(f"%{digits.removeprefix('212')}%")))
        stmt = stmt.having(or_(*conds))
    if city and city.strip():
        # Client ayant commandé au moins une fois dans cette ville (casse et espaces ignorés)
        stmt = stmt.having(func.bool_or(func.lower(func.trim(Order.city)) == city.strip().lower()))
    if segment == "new":
        stmt = stmt.having(delivered == 1)
    elif segment == "returning":
        stmt = stmt.having(delivered >= 2)
    elif segment == "no_delivery":
        stmt = stmt.having(delivered == 0)
    if period in PERIOD_DAYS:
        since = datetime.now(tz()) - timedelta(days=PERIOD_DAYS[period])
        stmt = stmt.having(func.max(Order.created_at) >= since)

    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    sub = stmt.subquery()
    order = {
        "-revenue": (sub.c.revenue.desc(), sub.c.orders.desc()),
        "-orders": (sub.c.orders.desc(), sub.c.revenue.desc()),
        "-last_order": (sub.c.last_order_at.desc(),),
        "name": (func.lower(sub.c.name),),
    }[sort]
    rows = db.execute(
        select(sub).order_by(*order, sub.c.key).offset((page - 1) * page_size).limit(page_size)
    ).all()

    items = []
    for r in rows:
        segment_value = "no_delivery" if r.delivered == 0 else "new" if r.delivered == 1 else "returning"
        items.append({
            "key": r.key, "name": r.name, "phone": r.phone, "city": r.city, "orders": r.orders,
            "delivered": r.delivered, "cancelled": r.cancelled, "returned": r.returned, "revenue": r.revenue,
            "average_basket": (r.revenue / r.delivered).quantize(ZERO) if r.delivered else None,
            "first_order_at": r.first_order_at, "last_order_at": r.last_order_at, "segment": segment_value,
        })
    return items, total


def customer_cities(db: Session) -> list[dict]:
    """Villes (filtre de l'écran Clients), avec le nombre de clients y ayant commandé."""
    city_key = func.lower(func.trim(Order.city))
    rows = db.execute(
        select(func.mode().within_group(func.trim(Order.city)).label("city"),
               func.count(func.distinct(phone_key())).label("customers"))
        .group_by(city_key).order_by(func.count(func.distinct(phone_key())).desc(), city_key)
    ).all()
    return [{"city": r.city, "customers": r.customers} for r in rows]
