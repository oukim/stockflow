"""Écran « Ventes » : une vente = un article d'une commande livrée.

Il n'y a pas de table « ventes » séparée : « Enregistrer une vente » crée une
commande (POST /orders) qui devient une vente une fois livrée.

Visibilité : tous les comptes voient les ventes de tous les vendeurs (filtre seller_id
facultatif). Chiffre d'affaires, panier moyen et marge (KPI) sont réservés au gérant
(null pour un vendeur) ; un vendeur garde le nombre de ventes livrées et la liste.
"""
from fastapi import APIRouter, Query
from sqlalchemy import func, select

from app.deps import DB, CurrentUser, can_see_costs
from app.enums import SOURCE_LABELS, OrderSource, OrderStatus
from app.models import Order, OrderItem, User
from app.schemas.common import Page
from app.schemas.stats import Period, SaleRow, SalesSummary
from app.services.stats import ZERO, delivered_totals, local_date, period_start

router = APIRouter(prefix="/sales", tags=["Ventes"])


@router.get("/summary", response_model=SalesSummary, summary="KPIs de l'écran Ventes")
def sales_summary(db: DB, user: CurrentUser, period: Period = "30d", seller_id: int | None = None):
    start = period_start(period)
    t = delivered_totals(db, start, seller_id=seller_id)
    avg = (t["revenue"] / t["count"]).quantize(ZERO) if t["count"] else ZERO
    manager = user.is_manager
    return SalesSummary(
        period=period, date_from=local_date(start), delivered_orders=t["count"],
        revenue=t["revenue"] if manager else None,
        margin=t["margin"] if can_see_costs(user) else None,
        average_basket=avg if manager else None,
    )


@router.get("", response_model=Page[SaleRow], summary="Historique des ventes")
def list_sales(
    db: DB,
    user: CurrentUser,
    period: Period = "30d",
    seller_id: int | None = None,
    source: OrderSource | None = None,
    product_id: int | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
):
    start = period_start(period)
    stmt = (
        select(OrderItem, Order, User.full_name)
        .join(Order, Order.id == OrderItem.order_id)
        .outerjoin(User, User.id == Order.seller_id)
        .where(Order.status == OrderStatus.delivered)
    )
    if start is not None:
        stmt = stmt.where(Order.delivered_at >= start)
    if seller_id is not None:
        stmt = stmt.where(Order.seller_id == seller_id)
    if source is not None:
        stmt = stmt.where(Order.source == source)
    if product_id is not None:
        stmt = stmt.where(OrderItem.product_id == product_id)
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = db.execute(
        stmt.order_by(Order.delivered_at.desc(), OrderItem.id.desc())
        .offset((page - 1) * page_size).limit(page_size)
    ).all()
    show = can_see_costs(user)
    items = [
        SaleRow(
            order_id=o.id, order_ref=o.ref, customer_name=o.customer_name, date=o.delivered_at,
            product_id=i.product_id, product_name=i.product_name, size=i.size, color=i.color, quantity=i.quantity,
            amount=i.line_total, margin=i.line_margin if show else None, source=o.source,
            source_label=SOURCE_LABELS[o.source], seller_name=name,
        )
        for i, o, name in rows
    ]
    return Page(items=items, total=total, page=page, page_size=page_size)
