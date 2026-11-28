"""Statistiques (dashboard, ventes, équipe).

Définitions (identiques partout, à rappeler dans l'UI si besoin) :
- Chiffre d'affaires = somme des `total` (montant encaissé) des commandes au
  statut « Livrée », datées par `delivered_at`. Les retours sont exclus.
- Marge = sous-total articles − coût d'achat figé − remise (livraison exclue).
- Taux de confirmation = (confirmées + livrées + retournées) / (idem + annulées)
  sur les commandes CRÉÉES dans la période. Les commandes en attente ne comptent pas.
- Écran Équipe : chaque commande traitée donne un crédit (voir processing_credits) ; deux
  vendeurs différents (créateur et celui qui l'a confirmée/annulée) se le partagent 50/50.
  Le taux global du Dashboard compte les commandes, sans partage.
- Les périodes sont découpées dans le fuseau de la boutique (config TIMEZONE).
- Client = numéro de téléphone normalisé (chiffres seuls, préfixe 212 → 0) : il n'y a
  pas de fiche client, le nom et le téléphone sont recopiés sur chaque commande.
"""
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import and_, case, func, select, true
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.orm import Session, aliased

from app.config import get_settings
from app.enums import CONFIRMED_LIKE, OrderStatus, Role, UserStatus
from app.models import Order, OrderItem, Product, User, Variant

MONTH_LABELS = ["Janv", "Févr", "Mars", "Avr", "Mai", "Juin", "Juil", "Août", "Sept", "Oct", "Nov", "Déc"]
ZERO = Decimal(0)


def tz() -> ZoneInfo:
    return ZoneInfo(get_settings().timezone)


def month_bounds(year: int, month: int) -> tuple[datetime, datetime]:
    start = datetime(year, month, 1, tzinfo=tz())
    end = datetime(year + (month == 12), month % 12 + 1, 1, tzinfo=tz())
    return start.astimezone(UTC), end.astimezone(UTC)


def shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    idx = year * 12 + (month - 1) + delta
    return idx // 12, idx % 12 + 1


def current_month() -> tuple[int, int]:
    now = datetime.now(tz())
    return now.year, now.month


def period_start(period: str) -> datetime | None:
    now = datetime.now(tz())
    if period == "7d":
        start = (now - timedelta(days=6)).replace(hour=0, minute=0, second=0, microsecond=0)
    elif period == "30d":
        start = (now - timedelta(days=29)).replace(hour=0, minute=0, second=0, microsecond=0)
    elif period == "month":
        start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    else:
        return None
    return start.astimezone(UTC)


def _margin_expr():
    return Order.subtotal - Order.cost_total - Order.discount


# ------------------------------------------------------------------- agrégats
def delivered_totals(db: Session, start: datetime | None, end: datetime | None = None, seller_id=None):
    conds = [Order.status == OrderStatus.delivered]
    if start is not None:
        conds.append(Order.delivered_at >= start)
    if end is not None:
        conds.append(Order.delivered_at < end)
    if seller_id is not None:
        conds.append(Order.seller_id == seller_id)
    row = db.execute(
        select(
            func.count(Order.id),
            func.coalesce(func.sum(Order.total), ZERO),
            func.coalesce(func.sum(_margin_expr()), ZERO),
        ).where(*conds)
    ).one()
    return {"count": row[0], "revenue": row[1], "margin": row[2]}


def confirmation(db: Session, start: datetime | None, end: datetime | None = None):
    conds = []
    if start is not None:
        conds.append(Order.created_at >= start)
    if end is not None:
        conds.append(Order.created_at < end)
    confirmed = func.count().filter(Order.status.in_(list(CONFIRMED_LIKE)))
    cancelled = func.count().filter(Order.status == OrderStatus.cancelled)
    c, x = db.execute(select(confirmed, cancelled).where(*conds)).one()
    processed = c + x
    return {"processed": processed, "confirmed": c, "cancelled": x,
            "rate": round(c / processed * 100, 1) if processed else 0.0}


def _delta_pct(cur, prev) -> float | None:
    cur, prev = float(cur), float(prev)
    if prev == 0:
        return None
    return round((cur - prev) / prev * 100, 1)


# ------------------------------------------------------------------ dashboard
def dashboard_data(db: Session, year: int, month: int, threshold: int, show_costs: bool) -> dict:
    start, end = month_bounds(year, month)
    py, pm = shift_month(year, month, -1)
    pstart, pend = month_bounds(py, pm)
    # Mois en cours : on compare à la même durée écoulée du mois précédent
    # (1er → 23 sept. vs 1er → 23 août), sinon la comparaison est biaisée.
    now = datetime.now(UTC)
    if start <= now < end:
        pend = min(pstart + (now - start), pend)

    cur, prev = delivered_totals(db, start, end), delivered_totals(db, pstart, pend)
    ccur, cprev = confirmation(db, start, end), confirmation(db, pstart, pend)

    kpis = [
        {"key": "revenue", "label": "Revenu du mois", "value": float(cur["revenue"]),
         "previous": float(prev["revenue"]), "delta_pct": _delta_pct(cur["revenue"], prev["revenue"]),
         "unit": "money"},
    ]
    if show_costs:
        kpis.append({"key": "margin", "label": "Marge nette", "value": float(cur["margin"]),
                     "previous": float(prev["margin"]), "delta_pct": _delta_pct(cur["margin"], prev["margin"]),
                     "unit": "money"})
    kpis += [
        {"key": "delivered", "label": "Ventes livrées", "value": cur["count"], "previous": prev["count"],
         "delta_pct": _delta_pct(cur["count"], prev["count"]), "unit": "count"},
        {"key": "confirmation_rate", "label": "Taux de confirmation", "value": ccur["rate"],
         "previous": cprev["rate"], "delta_points": round(ccur["rate"] - cprev["rate"], 1), "unit": "percent"},
    ]

    # 6 derniers mois
    monthly = []
    for d in range(-5, 1):
        y, m = shift_month(year, month, d)
        s, e = month_bounds(y, m)
        t = delivered_totals(db, s, e)
        monthly.append({"month": f"{y}-{m:02d}", "label": MONTH_LABELS[m - 1], "revenue": t["revenue"],
                        "margin": t["margin"] if show_costs else None, "delivered": t["count"]})

    # Alertes stock
    stock_sum = func.coalesce(func.sum(Variant.stock).filter(Variant.is_active), 0)
    rows = db.execute(
        select(Product.id, Product.name, Product.category_id, stock_sum.label("stock"))
        .outerjoin(Variant, Variant.product_id == Product.id)
        .where(Product.deleted_at.is_(None))
        .group_by(Product.id)
        .having(stock_sum <= threshold)
        .order_by(stock_sum, Product.name)
    ).all()
    cats = {p.id: (p.category.name if p.category else None)
            for p in db.scalars(select(Product).where(Product.id.in_([r.id for r in rows]))).all()}
    low_stock = [{"product_id": r.id, "name": r.name, "category": cats.get(r.id), "total_stock": int(r.stock),
                  "status": "out" if r.stock <= 0 else "low"} for r in rows]

    top_products = top_products_data(db, start, end)
    customers = customers_data(db, start, end)
    return {"month": f"{year}-{month:02d}", "compared_to": {"from": local_date(pstart), "to": local_date(pend - timedelta(seconds=1))}, "kpis": kpis, "monthly": monthly, "confirmation": ccur,
            "low_stock": low_stock, "top_products": top_products, "customers": customers}


def phone_key(model=Order):
    """« 06 61 22 09 14 », « 0661220914 » et « +212 661220914 » → « 0661220914 »."""
    digits = func.regexp_replace(model.customer_phone, "[^0-9]", "", "g")
    return case((digits.like("212%"), func.concat("0", func.substr(digits, 4))), else_=digits)


def latest(col, by=Order.delivered_at):
    """Dernière valeur saisie (selon `by`, par défaut la livraison la plus récente) dans un GROUP BY."""
    return func.array_agg(aggregate_order_by(col, by.desc()))[1]


def customers_data(db: Session, start, end, limit: int = 5) -> dict:
    key = phone_key()
    in_month = (Order.status == OrderStatus.delivered, Order.delivered_at >= start, Order.delivered_at < end)
    # Alias : sans lui, SQLAlchemy corrélerait la sous-requête à la ligne courante.
    prior = aliased(Order)
    before = select(phone_key(prior)).where(prior.status == OrderStatus.delivered, prior.delivered_at < start)

    clients, returning = db.execute(
        select(func.count(func.distinct(key)), func.count(func.distinct(key)).filter(key.in_(before)))
        .where(*in_month)
    ).one()

    revenue = func.sum(Order.total)
    top_customers = db.execute(
        select(latest(Order.customer_name).label("name"), latest(Order.customer_phone).label("phone"),
               func.count(Order.id).label("orders"), revenue.label("revenue"))
        .where(*in_month).group_by(key).order_by(revenue.desc(), func.count(Order.id).desc()).limit(limit)
    ).all()

    city_key = func.lower(func.trim(Order.city))
    top_cities = db.execute(
        # Orthographe la plus fréquente (« Tanger » plutôt qu'un « tanger » saisi une fois)
        select(func.mode().within_group(func.trim(Order.city)).label("city"), func.count(Order.id).label("orders"),
               revenue.label("revenue"))
        .where(*in_month).group_by(city_key).order_by(func.count(Order.id).desc(), revenue.desc()).limit(limit)
    ).all()

    return {
        "clients": clients, "new_clients": clients - returning, "returning_clients": returning,
        "returning_rate": round(returning / clients * 100, 1) if clients else None,
        "top_customers": [{"rank": i + 1, "name": r.name, "phone": r.phone, "orders": r.orders, "revenue": r.revenue}
                          for i, r in enumerate(top_customers)],
        "top_cities": [{"rank": i + 1, "city": r.city, "orders": r.orders, "revenue": r.revenue}
                       for i, r in enumerate(top_cities)],
    }


def top_products_data(db: Session, start, end, limit: int = 5) -> list[dict]:
    qty = func.sum(OrderItem.quantity)
    rows = db.execute(
        select(OrderItem.product_id, func.max(OrderItem.product_name).label("name"), qty.label("qty"),
               func.sum(OrderItem.unit_price * OrderItem.quantity).label("revenue"))
        .join(Order, Order.id == OrderItem.order_id)
        .where(Order.status == OrderStatus.delivered, Order.delivered_at >= start, Order.delivered_at < end)
        .group_by(OrderItem.product_id)
        .order_by(qty.desc())
        .limit(limit)
    ).all()
    return [{"rank": i + 1, "product_id": r.product_id, "name": r.name, "quantity": int(r.qty),
             "revenue": r.revenue} for i, r in enumerate(rows)]


# --------------------------------------------------------------------- équipe
def processing_credits(creator: int | None, processor: int | None) -> dict[int, float]:
    """Crédit d'une commande traitée, entre vendeurs (le gérant n'en reçoit jamais).

    `creator` / `processor` : identifiant du vendeur, ou None si ce n'est pas un vendeur
    (gérant, annulation automatique, compte supprimé).
    - deux vendeurs différents → 0,5 chacun ;
    - sinon 1 au seul vendeur concerné (créateur en priorité) ; aucun si ni l'un ni l'autre.
    """
    if creator is not None and processor is not None and creator != processor:
        return {creator: 0.5, processor: 0.5}
    if creator is not None:
        return {creator: 1.0}
    if processor is not None:
        return {processor: 1.0}
    return {}


def team_data(db: Session, period: str) -> dict:
    start = period_start(period)
    created_cond = Order.created_at >= start if start is not None else true()
    delivered_cond = and_(Order.status == OrderStatus.delivered,
                          Order.delivered_at >= start if start is not None else true())

    sellers = db.scalars(select(User).where(User.role == Role.seller).order_by(User.full_name)).all()
    agg = {
        r.seller_id: r
        for r in db.execute(
            select(
                Order.seller_id,
                func.count().filter(created_cond).label("orders"),
                func.count().filter(delivered_cond).label("delivered"),
                func.coalesce(func.sum(case((delivered_cond, Order.total), else_=ZERO)), ZERO).label("revenue"),
            ).group_by(Order.seller_id)
        ).all()
    }

    # Confirmées / annulées : crédits partagés entre créateur et vendeur ayant traité la commande
    creator, processor = aliased(User), aliased(User)
    keys = (
        case((creator.role == Role.seller, creator.id)).label("creator"),  # None si gérant
        case((processor.role == Role.seller, processor.id)).label("processor"),
        Order.status.in_(list(CONFIRMED_LIKE)).label("confirmed"),
    )
    credits: dict[int, list[float]] = {}  # vendeur → [confirmées, annulées]
    for r in db.execute(
        select(*keys, func.count().label("n"))
        .select_from(Order)
        .outerjoin(creator, creator.id == Order.seller_id)
        .outerjoin(processor, processor.id == Order.processed_by_id)
        .where(created_cond, Order.status.in_([*CONFIRMED_LIKE, OrderStatus.cancelled]))
        .group_by(*(k.element for k in keys))
    ).all():
        for uid, share in processing_credits(r.creator, r.processor).items():
            credits.setdefault(uid, [0.0, 0.0])[0 if r.confirmed else 1] += share * r.n

    out = []
    for u in sellers:
        r = agg.get(u.id)
        o, d, rev = (r.orders, r.delivered, r.revenue) if r else (0, 0, ZERO)
        c, x = credits.get(u.id, (0.0, 0.0))
        out.append({"user_id": u.id, "full_name": u.full_name, "username": u.username, "status": u.status,
                    "orders": o, "confirmed": c, "cancelled": x, "delivered": d, "revenue": rev,
                    "confirmation_rate": round(c / (c + x) * 100, 1) if (c + x) else None})
    conf = confirmation(db, start)
    rates = [s["confirmation_rate"] for s in out if s["confirmation_rate"] is not None]
    return {
        "period": period,
        "active_sellers": sum(1 for u in sellers if u.status == UserStatus.active),
        "total_sellers": len(sellers),
        "processed_orders": conf["processed"],
        "team_revenue": sum((s["revenue"] for s in out), ZERO),
        "best_confirmation_rate": max(rates) if rates else None,
        "sellers": out,
    }


def local_date(dt: datetime | None) -> date | None:
    return dt.astimezone(tz()).date() if dt else None
