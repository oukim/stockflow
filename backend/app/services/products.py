from decimal import Decimal

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.enums import StockReason
from app.errors import AppError
from app.models import OrderItem, Order, Product, StockMovement, User, Variant
from app.schemas.products import ImageOut, ProductOut, VariantIn, VariantOut


# ----------------------------------------------------------------------- stock
def move_stock(
    db: Session,
    variant: Variant,
    delta: int,
    reason: StockReason,
    user: User | None = None,
    order: Order | None = None,
    note: str | None = None,
) -> None:
    """Seul point d'entrée pour modifier un stock : vérifie et journalise."""
    new_stock = variant.stock + delta
    if new_stock < 0:
        raise AppError(
            409,
            "insufficient_stock",
            f"Stock insuffisant pour {variant.product.name} ({variant.size} / {variant.color}) : "
            f"{variant.stock} disponible(s), {-delta} demandé(s).",
            {"variant_id": variant.id, "available": variant.stock, "requested": -delta},
        )
    variant.stock = new_stock
    db.add(
        StockMovement(
            variant_id=variant.id,
            delta=delta,
            stock_after=new_stock,
            reason=reason,
            order_id=order.id if order else None,
            user_id=user.id if user else None,
            note=note,
        )
    )


def lock_variants(db: Session, variant_ids: list[int]) -> dict[int, Variant]:
    """SELECT … FOR UPDATE (ordre stable pour éviter les interblocages)."""
    if not variant_ids:
        return {}
    rows = db.scalars(
        select(Variant).where(Variant.id.in_(sorted(set(variant_ids)))).order_by(Variant.id).with_for_update()
    ).all()
    return {v.id: v for v in rows}


# -------------------------------------------------------------------- variants
def sync_variants(db: Session, product: Product, wanted: list[VariantIn], user: User) -> None:
    """Aligne les variantes du produit sur la liste reçue du formulaire."""
    existing = {(v.size.lower(), v.color.lower()): v for v in product.variants}
    wanted_keys = set()
    for w in wanted:
        key = (w.size.lower(), w.color.lower())
        wanted_keys.add(key)
        v = existing.get(key)
        if v is None:
            v = Variant(size=w.size, color=w.color, color_hex=w.color_hex, stock=0)
            product.variants.append(v)
            db.flush()
            if w.stock:
                move_stock(db, v, w.stock, StockReason.initial, user)
        else:
            v.is_active = True
            v.color_hex = w.color_hex or v.color_hex
            if w.stock != v.stock:
                move_stock(db, v, w.stock - v.stock, StockReason.adjustment, user, note="Modification produit")

    for key, v in existing.items():
        if key in wanted_keys:
            continue
        used = db.scalar(select(exists().where(OrderItem.variant_id == v.id)))
        if used:
            v.is_active = False
        else:
            product.variants.remove(v)


# ------------------------------------------------------------------ sérialisation
def stock_status(total: int, threshold: int) -> str:
    if total <= 0:
        return "out"
    return "low" if total <= threshold else "ok"


def image_url(path: str) -> str:
    return f"{get_settings().media_url.rstrip('/')}/{path}"


def product_to_out(p: Product, show_costs: bool, threshold: int) -> ProductOut:
    active = [v for v in p.variants if v.is_active]
    sizes = list(dict.fromkeys(v.size for v in active))
    colors = list(dict.fromkeys(v.color for v in active))
    total = sum(v.stock for v in active)
    margin = margin_pct = buy = cost_missing = None
    if show_costs:
        buy = p.buy_price
        cost_missing = p.buy_price is None
        m = p.sell_price - (p.buy_price or Decimal(0))
        margin = m
        margin_pct = round(m / p.sell_price * 100) if p.sell_price else None
    return ProductOut(
        id=p.id,
        name=p.name,
        sku=p.sku,
        description=p.description,
        category=p.category,
        sell_price=p.sell_price,
        buy_price=buy,
        margin=margin,
        margin_pct=margin_pct,
        cost_missing=cost_missing,
        total_stock=total,
        stock_status=stock_status(total, threshold),
        sizes=sizes,
        colors=colors,
        variants_summary=f"{len(sizes)} taille{'s' if len(sizes) > 1 else ''} · {len(colors)} coul.",
        variants=[VariantOut.model_validate(v) for v in active],
        images=[ImageOut(id=i.id, url=image_url(i.path), position=i.position) for i in p.images],
        created_at=p.created_at,
        updated_at=p.updated_at,
    )
