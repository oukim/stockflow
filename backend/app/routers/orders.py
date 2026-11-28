import csv
import io
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from fastapi import APIRouter, Query, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import selectinload

from app.deps import DB, CurrentUser, OrderManager, can_see_costs, get_shop_settings
from app.enums import SOURCE_LABELS, STATUS_LABELS, OrderSource, OrderStatus
from app.errors import not_found
from app.models import Order, OrderEvent, OrderItem
from app.schemas.common import Page
from app.schemas.orders import (
    Board,
    BoardColumn,
    OrderCreate,
    OrderEventIn,
    OrderListItem,
    OrderOut,
    OrderUpdate,
    StatusChangeIn,
)
from app.services import orders as svc
from app.services.stats import local_date, tz

router = APIRouter(prefix="/orders", tags=["Commandes"])

LOAD = (selectinload(Order.items), selectinload(Order.events).joinedload(OrderEvent.user))


# Visibilité : tous les comptes voient toutes les commandes (liste, Kanban, export, détail) ;
# un vendeur ayant le droit « gérer les commandes » peut traiter celles des autres vendeurs.
# Les coûts et marges restent réservés au gérant (can_see_costs).
def _load(db, order_id: int, lock: bool = False) -> Order:
    stmt = select(Order).where(Order.id == order_id).options(*LOAD)
    if lock:
        stmt = stmt.with_for_update(of=Order)
    o = db.scalar(stmt)
    if o is None:
        raise not_found("Commande")
    return o


def _filtered(
    user, status: list[OrderStatus] | None, q: str | None, seller_id: int | None, mine: bool,
    source: OrderSource | None, date_from: date | None, date_to: date | None,
):
    stmt = select(Order)
    if status:
        stmt = stmt.where(Order.status.in_(status))
    if q:
        term = q.strip().lstrip("#").upper().removeprefix("C-")
        like = f"%{q.strip()}%"
        conds = [Order.customer_name.ilike(like), Order.customer_phone.ilike(f"%{q.replace(' ', '')}%"),
                 Order.city.ilike(like),
                 Order.id.in_(select(OrderItem.order_id).where(OrderItem.product_name.ilike(like)))]
        if term.isdigit():
            conds.append(Order.number == int(term))
        stmt = stmt.where(or_(*conds))
    if mine:
        stmt = stmt.where(Order.seller_id == user.id)
    elif seller_id is not None:
        stmt = stmt.where(Order.seller_id == seller_id)
    if source is not None:
        stmt = stmt.where(Order.source == source)
    if date_from:
        stmt = stmt.where(Order.created_at >= datetime.combine(date_from, time.min, tz()))
    if date_to:
        stmt = stmt.where(Order.created_at <= datetime.combine(date_to, time.max, tz()))
    return stmt


@router.get("", response_model=Page[OrderListItem], summary="Vue liste (tableau)")
def list_orders(
    db: DB,
    user: CurrentUser,
    status: list[OrderStatus] | None = Query(default=None),
    q: str | None = Query(default=None, description="Réf., client, téléphone, ville, produit"),
    seller_id: int | None = None,
    mine: bool = False,
    source: OrderSource | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
):
    stmt = _filtered(user, status, q, seller_id, mine, source, date_from, date_to)
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = db.scalars(
        stmt.order_by(Order.created_at.desc(), Order.id.desc())
        .offset((page - 1) * page_size).limit(page_size).options(*LOAD)
    ).all()
    return Page(items=[svc.to_list_item(o) for o in rows], total=total, page=page, page_size=page_size)


@router.get("/board", response_model=Board, summary="Vue Kanban (5 colonnes)")
def board(
    db: DB,
    user: CurrentUser,
    q: str | None = None,
    seller_id: int | None = None,
    mine: bool = False,
    per_column: int = Query(50, ge=1, le=200),
    days: int = Query(30, ge=1, le=365, description="Colonnes Livrée/Annulée/Retournée : derniers N jours"),
):
    columns = []
    since = datetime.now(tz()) - timedelta(days=days)
    for st in OrderStatus:
        stmt = _filtered(user, [st], q, seller_id, mine, None, None, None)
        if st in (OrderStatus.delivered, OrderStatus.cancelled, OrderStatus.returned):
            stmt = stmt.where(Order.updated_at >= since)
        sub = stmt.subquery()
        count, total = db.execute(
            select(func.count(), func.coalesce(func.sum(sub.c.total), 0)).select_from(sub)
        ).one()
        # En attente : les plus anciennes d'abord (à rappeler en priorité)
        order = Order.created_at.asc() if st == OrderStatus.pending else Order.updated_at.desc()
        rows = db.scalars(stmt.order_by(order, Order.id).limit(per_column).options(*LOAD)).all()
        columns.append(BoardColumn(status=st, label=STATUS_LABELS[st], count=count, total=Decimal(total),
                                   orders=[svc.to_list_item(o) for o in rows], has_more=count > len(rows)))
    return Board(columns=columns)


# Injection de formules (CSV ouvert dans Excel / LibreOffice) : une cellule texte qui commence par
# l'un de ces caractères est préfixée d'une apostrophe pour être lue comme du texte.
# Le téléphone n'est pas concerné : il est normalisé à l'enregistrement (« + » et chiffres).
_FORMULA_START = ("=", "+", "-", "@", "\t", "\r")


def _csv_text(value: str) -> str:
    return "'" + value if value.startswith(_FORMULA_START) else value


@router.get("/export", summary="Exporter en CSV (bouton « Exporter »)")
def export_orders(
    db: DB,
    user: CurrentUser,
    status: list[OrderStatus] | None = Query(default=None),
    q: str | None = None,
    seller_id: int | None = None,
    source: OrderSource | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
):
    show = can_see_costs(user)
    stmt = _filtered(user, status, q, seller_id, False, source, date_from, date_to)
    rows = db.scalars(stmt.order_by(Order.created_at.desc()).options(*LOAD)).all()
    buf = io.StringIO()
    buf.write("\ufeff")  # BOM : Excel ouvre correctement les accents
    w = csv.writer(buf, delimiter=";")
    header = ["Référence", "Date", "Statut", "Source", "Client", "Téléphone", "Ville", "Adresse",
              "Articles", "Sous-total", "Livraison", "Remise", "Total", "Vendeur"]
    if show:
        header.append("Marge")
    w.writerow(header)
    for o in rows:
        line = [_csv_text(o.ref), local_date(o.created_at),
                *map(_csv_text, [STATUS_LABELS[o.status], SOURCE_LABELS[o.source], o.customer_name]),
                o.customer_phone,
                *map(_csv_text, [o.city, o.address or "", svc.items_summary(o)]),
                o.subtotal, o.delivery_fee, o.discount, o.total,
                _csv_text(o.seller.full_name if o.seller else "")]
        if show:
            line.append(o.margin)
        w.writerow(line)
    filename = f"commandes-{date.today().isoformat()}.csv"
    return StreamingResponse(
        iter([buf.getvalue()]), media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{order_id}", response_model=OrderOut, summary="Panneau détail")
def get_order(order_id: int, db: DB, user: CurrentUser):
    return svc.to_out(_load(db, order_id), can_see_costs(user))


def _reload(db, order_id: int, user) -> OrderOut:
    db.expire_all()
    return svc.to_out(_load(db, order_id), can_see_costs(user))


@router.post("", response_model=OrderOut, status_code=201,
             summary="Créer une commande (« Enregistrer une vente »)")
def create_order(data: OrderCreate, db: DB, user: OrderManager):
    fee = get_shop_settings(db).default_delivery_fee
    o = svc.create_order(db, data, user, fee)
    db.commit()
    return _reload(db, o.id, user)


@router.patch("/{order_id}", response_model=OrderOut, summary="Modifier client / articles / frais")
def update_order(order_id: int, data: OrderUpdate, db: DB, user: OrderManager):
    o = _load(db, order_id, lock=True)
    svc.update_order(db, o, data, user)
    db.commit()
    return _reload(db, order_id, user)


@router.post("/{order_id}/status", response_model=OrderOut,
             summary="Changer le statut (Confirmer, Annuler, glisser-déposer Kanban…)")
def change_status(order_id: int, data: StatusChangeIn, db: DB, user: OrderManager):
    o = _load(db, order_id, lock=True)
    svc.change_status(db, o, data, user)
    db.commit()
    return _reload(db, order_id, user)


@router.delete("/{order_id}", status_code=204,
               summary="Supprimer une commande saisie par erreur (en attente ou annulée uniquement)")
def delete_order(order_id: int, db: DB, user: OrderManager):
    o = _load(db, order_id, lock=True)
    svc.delete_order(db, o, user)
    db.commit()
    return Response(status_code=204)


@router.post("/{order_id}/events", response_model=OrderOut, status_code=201,
             summary="Ajouter au suivi : appel sans réponse, appel programmé, note")
def add_event(order_id: int, data: OrderEventIn, db: DB, user: OrderManager):
    o = _load(db, order_id)
    svc.add_event(db, o, data, user)
    db.commit()
    return _reload(db, order_id, user)
