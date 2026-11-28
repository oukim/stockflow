from fastapi import APIRouter, Query
from sqlalchemy import or_, select

from app.deps import DB, CurrentUser, Manager
from app.enums import (
    COLORS,
    CURRENCIES,
    EVENT_LABELS,
    ORDER_TRANSITIONS,
    SIZES,
    SOURCE_LABELS,
    STATUS_LABELS,
)
from app.models import ActivityLog, Order, Product
from app.schemas.stats import ActivityOut, SearchHit, SearchResults

router = APIRouter(tags=["Divers"])


@router.get("/meta", summary="Référentiels pour les formulaires et libellés FR")
def meta(_: CurrentUser):
    return {
        "order_statuses": [
            {"value": s.value, "label": l, "transitions": sorted(t.value for t in ORDER_TRANSITIONS[s])}
            for s, l in STATUS_LABELS.items()
        ],
        "order_sources": [{"value": s.value, "label": l} for s, l in SOURCE_LABELS.items()],
        "event_types": [{"value": s.value, "label": l} for s, l in EVENT_LABELS.items()],
        "sizes": SIZES,
        "colors": COLORS,
        "currencies": CURRENCIES,
    }


@router.get("/activity", response_model=list[ActivityOut], summary="Journal d'activité (écran Équipe)")
def activity(db: DB, _: Manager, user_id: int | None = None, limit: int = Query(30, ge=1, le=200),
             before_id: int | None = Query(default=None, description="Pagination : id du dernier élément reçu")):
    stmt = select(ActivityLog).where(ActivityLog.action != "auth.login")
    if user_id is not None:
        stmt = stmt.where(ActivityLog.user_id == user_id)
    if before_id is not None:
        stmt = stmt.where(ActivityLog.id < before_id)
    rows = db.scalars(stmt.order_by(ActivityLog.id.desc()).limit(limit)).all()
    return [
        ActivityOut(id=a.id, action=a.action, message=a.message, entity_type=a.entity_type,
                    entity_id=a.entity_id, user_id=a.user_id, user_name=a.user.full_name if a.user else None,
                    created_at=a.created_at)
        for a in rows
    ]


@router.get("/search", response_model=SearchResults, summary="Recherche globale (barre du header)")
def search(db: DB, _: CurrentUser, q: str = Query(min_length=2), limit: int = Query(5, le=20)):
    like = f"%{q.strip()}%"
    products = db.scalars(
        select(Product).where(Product.deleted_at.is_(None), or_(Product.name.ilike(like), Product.sku.ilike(like)))
        .order_by(Product.name).limit(limit)
    ).all()
    term = q.strip().lstrip("#").upper().removeprefix("C-")
    conds = [Order.customer_name.ilike(like), Order.customer_phone.ilike(f"%{q.replace(' ', '')}%")]
    if term.isdigit():
        conds.append(Order.number == int(term))
    stmt = select(Order).where(or_(*conds))
    orders = db.scalars(stmt.order_by(Order.created_at.desc()).limit(limit)).all()
    return SearchResults(
        products=[SearchHit(type="product", id=p.id, title=p.name, subtitle=p.sku) for p in products],
        orders=[SearchHit(type="order", id=o.id, title=f"{o.ref} — {o.customer_name}",
                          subtitle=f"{o.city} · {STATUS_LABELS[o.status]}") for o in orders],
    )
