"""Règles métier des commandes COD.

Cycle de vie :  En attente → Confirmée → Livrée → Retournée
                     ↓            ↓ ↘
                  Annulée ←───────┘   Retournée (colis refusé à la livraison)
                  Annulée → En attente (réouverture) ; Confirmée → En attente possible

Stock :
- créer une commande ne touche PAS au stock (« Le stock est décrémenté à la confirmation ») ;
- En attente → Confirmée : décrément (409 insufficient_stock si impossible) ;
- Confirmée → Annulée / En attente : réintégration ;
- Confirmée/Livrée → Retournée : réintégration si restock=True (article revendable).

Expiration : « En attente » depuis 24 h → annulée automatiquement (voir expire_pending_orders).

Suppression (commande saisie par erreur) : seulement « En attente » ou « Annulée », qui n'ont ni stock
sorti ni chiffre d'affaires. Une commande confirmée doit d'abord être annulée (le stock revient).
"""
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.enums import (
    EVENT_LABELS,
    ORDER_TRANSITIONS,
    SOURCE_LABELS,
    STATUS_LABELS,
    STOCK_OUT_STATUSES,
    OrderEventType,
    OrderStatus,
    StockReason,
)
from app.errors import AppError, forbidden
from app.models import Order, OrderEvent, OrderItem, Product, User, Variant
from app.schemas.orders import (
    OrderCreate,
    OrderEventIn,
    OrderEventOut,
    OrderItemIn,
    OrderItemOut,
    OrderListItem,
    OrderOut,
    OrderUpdate,
    SellerRef,
    StatusChangeIn,
)
from app.services.activity import log_activity
from app.services.products import lock_variants, move_stock

STATUS_TIMESTAMP = {
    OrderStatus.confirmed: "confirmed_at",
    OrderStatus.delivered: "delivered_at",
    OrderStatus.cancelled: "cancelled_at",
    OrderStatus.returned: "returned_at",
}


def _now() -> datetime:
    return datetime.now(UTC)


def _add_event(db: Session, order: Order, type_: OrderEventType, label: str, user: User | None, **kw) -> None:
    order.events.append(OrderEvent(type=type_, label=label, user_id=user.id if user else None, **kw))


def _build_items(db: Session, order: Order, items_in: list[OrderItemIn]) -> None:
    ids = [i.variant_id for i in items_in]
    variants = {
        v.id: v
        for v in db.scalars(select(Variant).where(Variant.id.in_(ids))).all()
    }
    order.items.clear()
    subtotal = cost = Decimal(0)
    merged: dict[tuple[int, Decimal | None], int] = {}
    for it in items_in:
        merged[(it.variant_id, it.unit_price)] = merged.get((it.variant_id, it.unit_price), 0) + it.quantity
    for (vid, price_override), qty in merged.items():
        v = variants.get(vid)
        if v is None or not v.is_active:
            raise AppError(422, "invalid_variant", f"Variante {vid} introuvable ou inactive.", {"variant_id": vid})
        p: Product = v.product
        if p.deleted_at is not None:
            raise AppError(422, "invalid_variant", f"Le produit « {p.name} » a été supprimé.", {"variant_id": vid})
        unit_price = price_override if price_override is not None else p.sell_price
        unit_cost = p.buy_price or Decimal(0)
        order.items.append(
            OrderItem(
                variant_id=v.id, product_id=p.id, product_name=p.name, size=v.size, color=v.color,
                quantity=qty, unit_price=unit_price, unit_cost=unit_cost,
            )
        )
        subtotal += unit_price * qty
        cost += unit_cost * qty
    order.subtotal = subtotal
    order.cost_total = cost


def _recompute_total(order: Order) -> None:
    if order.discount > order.subtotal + order.delivery_fee:
        raise AppError(422, "invalid_discount", "La remise dépasse le montant de la commande.")
    order.total = order.subtotal + order.delivery_fee - order.discount


def _check_can_touch(user: User) -> None:
    if not user.has("can_manage_orders"):
        raise forbidden("Vous n'avez pas le droit de gérer les commandes.")


# ---------------------------------------------------------------------- actions
def create_order(db: Session, data: OrderCreate, user: User, default_fee: Decimal) -> Order:
    _check_can_touch(user)
    order = Order(
        status=OrderStatus.pending,
        source=data.source,
        customer_name=data.customer_name.strip(),
        customer_phone=data.customer_phone,
        city=data.city.strip(),
        address=data.address,
        notes=data.notes,
        delivery_fee=data.delivery_fee if data.delivery_fee is not None else default_fee,
        discount=data.discount,
        seller_id=user.id,
    )
    db.add(order)
    _build_items(db, order, data.items)
    _recompute_total(order)
    _add_event(db, order, OrderEventType.created,
               f"{EVENT_LABELS[OrderEventType.created]} — {SOURCE_LABELS[data.source]}", user,
               to_status=OrderStatus.pending)
    db.flush()
    log_activity(db, user, "order.created",
                 f"Commande {order.ref} créée — {order.customer_name} ({order.total:.0f})", "order", order.id)
    return order


def update_order(db: Session, order: Order, data: OrderUpdate, user: User) -> Order:
    _check_can_touch(user)
    if order.status in (OrderStatus.delivered, OrderStatus.returned):
        raise AppError(409, "order_locked", "Une commande livrée ou retournée ne peut plus être modifiée.")
    fields = data.model_dump(exclude_unset=True, exclude={"items"})
    if data.items is not None:
        if order.status != OrderStatus.pending:
            raise AppError(409, "order_locked",
                           "Les articles ne sont modifiables que pour une commande en attente.")
        _build_items(db, order, data.items)
    for k, v in fields.items():
        if v is None and k in ("customer_name", "customer_phone", "city", "source", "delivery_fee", "discount"):
            continue
        setattr(order, k, v)
    _recompute_total(order)
    _add_event(db, order, OrderEventType.edited, EVENT_LABELS[OrderEventType.edited], user)
    return order


def change_status(db: Session, order: Order, data: StatusChangeIn, user: User) -> Order:
    _check_can_touch(user)
    src, dst = order.status, data.status
    if src == dst:
        return order
    if dst not in ORDER_TRANSITIONS[src]:
        raise AppError(
            409, "invalid_transition",
            f"Impossible de passer de « {STATUS_LABELS[src]} » à « {STATUS_LABELS[dst]} ».",
            {"from": src, "to": dst, "allowed": sorted(ORDER_TRANSITIONS[src])},
        )

    # --- effets sur le stock
    variant_ids = [i.variant_id for i in order.items if i.variant_id]
    if src not in STOCK_OUT_STATUSES and dst in STOCK_OUT_STATUSES:
        locked = lock_variants(db, variant_ids)
        for it in order.items:
            v = locked.get(it.variant_id)
            if v is None:
                raise AppError(409, "invalid_variant",
                               f"La variante de « {it.product_name} » n'existe plus.")
            move_stock(db, v, -it.quantity, StockReason.order_confirmed, user, order)
    elif src in STOCK_OUT_STATUSES and dst not in STOCK_OUT_STATUSES:
        restock = data.restock if dst == OrderStatus.returned else True
        if restock:
            locked = lock_variants(db, variant_ids)
            reason = StockReason.order_returned if dst == OrderStatus.returned else StockReason.order_released
            for it in order.items:
                if (v := locked.get(it.variant_id)) is not None:
                    move_stock(db, v, it.quantity, reason, user, order)

    # --- statut + horodatage
    order.status = dst
    if attr := STATUS_TIMESTAMP.get(dst):
        setattr(order, attr, _now())
    if dst == OrderStatus.pending:
        order.confirmed_at = order.cancelled_at = None
        order.processed_by_id = None  # sera de nouveau traitée
    elif src == OrderStatus.pending:
        order.processed_by_id = user.id  # confirmée ou annulée depuis « En attente »
    if dst == OrderStatus.cancelled:
        order.cancel_reason = data.cancel_reason or data.note
    label = f"{STATUS_LABELS[dst]}"
    if data.note:
        label += f" — {data.note}"
    _add_event(db, order, OrderEventType.status_change, label, user, from_status=src, to_status=dst)
    extra = f" ({order.cancel_reason})" if dst == OrderStatus.cancelled and order.cancel_reason else ""
    log_activity(db, user, f"order.{dst.value}",
                 f"Commande {order.ref} {STATUS_LABELS[dst].lower()}{extra}", "order", order.id)
    return order


DELETABLE_STATUSES = {OrderStatus.pending, OrderStatus.cancelled}


def delete_order(db: Session, order: Order, user: User) -> None:
    """Suppression définitive (articles et suivi compris). Les mouvements de stock passés sont conservés
    (order_id → NULL) ; la suppression est tracée dans le journal d'activité."""
    _check_can_touch(user)
    if order.status not in DELETABLE_STATUSES:
        raise AppError(
            409, "order_not_deletable",
            f"Une commande « {STATUS_LABELS[order.status]} » ne peut pas être supprimée. "
            "Seules les commandes en attente ou annulées peuvent l'être : annulez-la d'abord.",
            {"status": order.status},
        )
    log_activity(db, user, "order.deleted",
                 f"Commande {order.ref} supprimée — {order.customer_name} ({order.total:.0f})", "order", order.id)
    db.delete(order)


def add_event(db: Session, order: Order, data: OrderEventIn, user: User) -> OrderEvent:
    _check_can_touch(user)
    label = EVENT_LABELS[data.type]
    if data.note:
        label = data.note if data.type == OrderEventType.note else f"{label} — {data.note}"
    ev = OrderEvent(type=data.type, label=label, scheduled_at=data.scheduled_at, user_id=user.id)
    order.events.append(ev)
    order.updated_at = _now()
    return ev


# ---------------------------------------------------------------- sérialisation
def items_summary(order: Order) -> str:
    return ", ".join(f"{i.product_name} × {i.quantity}" for i in order.items)


def next_call_at(order: Order) -> datetime | None:
    if order.status != OrderStatus.pending:
        return None
    now = _now()
    upcoming = [e.scheduled_at for e in order.events
                if e.type == OrderEventType.call_scheduled and e.scheduled_at and e.scheduled_at >= now]
    return min(upcoming) if upcoming else None


# ------------------------------------------------------- expiration automatique
# Une commande restée « En attente » 24 h est annulée automatiquement. Si un rappel est programmé
# plus tard, on l'attend : annulation CALL_GRACE après l'heure du rappel.
PENDING_TTL = timedelta(hours=24)
CALL_GRACE = timedelta(hours=2)
EXPIRED_REASON = "Non confirmée sous 24 h"


def pending_since(order: Order) -> datetime:
    """Entrée dans « En attente » : création, ou dernière réouverture."""
    times = [e.created_at for e in order.events if e.to_status == OrderStatus.pending and e.created_at]
    return max(times, default=order.created_at)


def expires_at(order: Order) -> datetime | None:
    if order.status != OrderStatus.pending or order.created_at is None:
        return None
    since = pending_since(order)
    deadline = since + PENDING_TTL
    calls = [e.scheduled_at for e in order.events
             if e.type == OrderEventType.call_scheduled and e.scheduled_at and e.scheduled_at >= since]
    if calls:
        deadline = max(deadline, max(calls) + CALL_GRACE)
    return deadline


def expire_pending_orders(db: Session, now: datetime | None = None) -> list[str]:
    """Annule les commandes en attente arrivées à échéance. Renvoie leurs références.

    Verrouille chaque commande (SKIP LOCKED) : une commande qu'un vendeur est en train de confirmer
    est laissée de côté et revue au passage suivant. Aucun effet sur le stock : une commande en
    attente n'en a pas encore retiré.
    """
    now = now or _now()
    candidates = db.scalars(
        select(Order)
        .where(Order.status == OrderStatus.pending, Order.created_at <= now - PENDING_TTL)
        .order_by(Order.id)
        .with_for_update(of=Order, skip_locked=True)
    ).all()
    expired = []
    for order in candidates:
        deadline = expires_at(order)
        if deadline is None or deadline > now:
            continue
        order.status = OrderStatus.cancelled
        order.cancelled_at = now
        order.cancel_reason = EXPIRED_REASON
        _add_event(db, order, OrderEventType.status_change, f"{STATUS_LABELS[OrderStatus.cancelled]} — "
                   f"{EXPIRED_REASON} (automatique)", None,
                   from_status=OrderStatus.pending, to_status=OrderStatus.cancelled)
        log_activity(db, None, "order.expired",
                     f"Commande {order.ref} annulée automatiquement ({EXPIRED_REASON.lower()})", "order", order.id)
        expired.append(order.ref)
    return expired


def to_list_item(o: Order) -> OrderListItem:
    return OrderListItem(
        id=o.id, ref=o.ref, status=o.status, status_label=STATUS_LABELS[o.status], source=o.source,
        customer_name=o.customer_name, customer_phone=o.customer_phone, city=o.city,
        items_summary=items_summary(o), items_count=sum(i.quantity for i in o.items), total=o.total,
        seller=SellerRef.model_validate(o.seller) if o.seller else None,
        next_call_at=next_call_at(o), expires_at=expires_at(o),
        created_at=o.created_at, updated_at=o.updated_at,
    )


def to_out(o: Order, show_costs: bool) -> OrderOut:
    base = to_list_item(o).model_dump()
    return OrderOut(
        **base,
        address=o.address, notes=o.notes,
        items=[
            OrderItemOut(
                id=i.id, variant_id=i.variant_id, product_id=i.product_id, product_name=i.product_name,
                size=i.size, color=i.color, quantity=i.quantity, unit_price=i.unit_price,
                line_total=i.line_total,
                unit_cost=i.unit_cost if show_costs else None,
                line_margin=i.line_margin if show_costs else None,
            )
            for i in o.items
        ],
        subtotal=o.subtotal, delivery_fee=o.delivery_fee, discount=o.discount,
        margin=o.margin if show_costs else None,
        cancel_reason=o.cancel_reason, confirmed_at=o.confirmed_at, delivered_at=o.delivered_at,
        cancelled_at=o.cancelled_at, returned_at=o.returned_at,
        allowed_transitions=sorted(ORDER_TRANSITIONS[o.status]),
        events=[
            OrderEventOut(
                id=e.id, type=e.type, label=e.label, from_status=e.from_status, to_status=e.to_status,
                scheduled_at=e.scheduled_at, user_name=e.user.full_name if e.user else None,
                created_at=e.created_at,
            )
            for e in o.events
        ],
    )
