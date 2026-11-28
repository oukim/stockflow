import re

from fastapi import APIRouter, Query
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.deps import DB, Manager, can_see_costs, get_shop_settings
from app.enums import OrderStatus
from app.errors import AppError
from app.models import Order, OrderEvent
from app.schemas.stats import Dashboard, Period, TeamStats
from app.services import orders as order_svc
from app.services import stats as svc

router = APIRouter(prefix="/stats", tags=["Statistiques"])


@router.get("/dashboard", response_model=Dashboard, summary="Dashboard du gérant")
def dashboard(
    db: DB,
    user: Manager,
    month: str | None = Query(default=None, description="AAAA-MM, mois en cours par défaut"),
    pending_limit: int = Query(4, ge=1, le=50),
):
    if month:
        if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
            raise AppError(422, "invalid_month", "Format attendu : AAAA-MM.")
        year, mon = map(int, month.split("-"))
    else:
        year, mon = svc.current_month()
    threshold = get_shop_settings(db).low_stock_threshold
    data = svc.dashboard_data(db, year, mon, threshold, can_see_costs(user))
    pending = db.scalars(
        select(Order).where(Order.status == OrderStatus.pending)
        .order_by(Order.created_at.asc()).limit(pending_limit)
        .options(selectinload(Order.items), selectinload(Order.events).joinedload(OrderEvent.user))
    ).all()
    data["pending_orders"] = [order_svc.to_list_item(o) for o in pending]
    data["pending_count"] = db.scalar(select(func.count()).where(Order.status == OrderStatus.pending))
    return data


@router.get("/team", response_model=TeamStats, summary="Performance des vendeurs (écran Équipe)")
def team(db: DB, _: Manager, period: Period = "month"):
    return svc.team_data(db, period)
