import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, File, Query, Response, UploadFile
from starlette.concurrency import run_in_threadpool
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from app.config import get_settings
from app.deps import DB, CurrentUser, ProductDeleter, ProductEditor, can_see_costs, get_shop_settings
from app.enums import StockReason
from app.errors import AppError, forbidden, not_found
from app.models import Category, Product, ProductImage, StockMovement, User, Variant
from app.schemas.common import Page
from app.schemas.products import (
    CategoryIn,
    CategoryOut,
    ImageOut,
    ProductCreate,
    ProductOut,
    ProductUpdate,
    StockAdjustIn,
    StockMovementOut,
)
from app.services.activity import log_activity
from app.services.images import normalize_photo
from app.services.products import image_url, move_stock, product_to_out, sync_variants

router = APIRouter(tags=["Produits"])


# ----------------------------------------------------------------- catégories
@router.get("/categories", response_model=list[CategoryOut], summary="Catégories (chips de filtre)")
def list_categories(db: DB, _: CurrentUser):
    counts = dict(
        db.execute(
            select(Product.category_id, func.count())
            .where(Product.deleted_at.is_(None))
            .group_by(Product.category_id)
        ).all()
    )
    cats = db.scalars(select(Category).order_by(Category.position, Category.name)).all()
    return [CategoryOut(id=c.id, name=c.name, position=c.position, product_count=counts.get(c.id, 0)) for c in cats]


@router.post("/categories", response_model=CategoryOut, status_code=201)
def create_category(data: CategoryIn, db: DB, _: ProductEditor):
    c = Category(name=data.name.strip(), position=data.position)
    db.add(c)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "category_exists", "Cette catégorie existe déjà.")
    return CategoryOut(id=c.id, name=c.name, position=c.position)


@router.patch("/categories/{category_id}", response_model=CategoryOut)
def update_category(category_id: int, data: CategoryIn, db: DB, _: ProductEditor):
    c = db.get(Category, category_id)
    if c is None:
        raise not_found("Catégorie")
    c.name, c.position = data.name.strip(), data.position
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "category_exists", "Cette catégorie existe déjà.")
    return CategoryOut(id=c.id, name=c.name, position=c.position)


@router.delete("/categories/{category_id}", status_code=204, summary="Supprimer (les produits deviennent sans catégorie)")
def delete_category(category_id: int, db: DB, _: ProductDeleter):
    c = db.get(Category, category_id)
    if c is None:
        raise not_found("Catégorie")
    db.delete(c)
    db.commit()
    return Response(status_code=204)


# ------------------------------------------------------------------- produits
def _load(db, product_id: int) -> Product:
    p = db.scalar(
        select(Product)
        .where(Product.id == product_id, Product.deleted_at.is_(None))
        .options(selectinload(Product.variants), selectinload(Product.images))
    )
    if p is None:
        raise not_found("Produit")
    return p


def _check_category(db, category_id: int | None):
    if category_id is not None and db.get(Category, category_id) is None:
        raise AppError(422, "invalid_category", "Catégorie introuvable.")


@router.get("/products", response_model=Page[ProductOut], summary="Catalogue (grille / liste)")
def list_products(
    db: DB,
    user: CurrentUser,
    category_id: int | None = None,
    q: str | None = Query(default=None, description="Recherche nom ou SKU"),
    stock_status: Literal["ok", "low", "out"] | None = None,
    sort: Literal["name", "-created_at", "stock", "-stock", "price", "-price"] = "name",
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
):
    threshold = get_shop_settings(db).low_stock_threshold
    stock = (
        select(Variant.product_id, func.coalesce(func.sum(Variant.stock), 0).label("stock"))
        .where(Variant.is_active)
        .group_by(Variant.product_id)
        .subquery()
    )
    stock_col = func.coalesce(stock.c.stock, 0)
    stmt = select(Product).outerjoin(stock, stock.c.product_id == Product.id).where(Product.deleted_at.is_(None))
    if category_id is not None:
        stmt = stmt.where(Product.category_id == category_id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Product.name.ilike(like), Product.sku.ilike(like)))
    if stock_status == "out":
        stmt = stmt.where(stock_col <= 0)
    elif stock_status == "low":
        stmt = stmt.where(stock_col > 0, stock_col <= threshold)
    elif stock_status == "ok":
        stmt = stmt.where(stock_col > threshold)
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    order = {
        "name": Product.name, "-created_at": Product.created_at.desc(), "stock": stock_col,
        "-stock": stock_col.desc(), "price": Product.sell_price, "-price": Product.sell_price.desc(),
    }[sort]
    rows = db.scalars(
        stmt.order_by(order, Product.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
        .options(selectinload(Product.variants), selectinload(Product.images))
    ).all()
    show = can_see_costs(user)
    return Page(items=[product_to_out(p, show, threshold) for p in rows], total=total, page=page, page_size=page_size)


@router.get("/products/{product_id}", response_model=ProductOut)
def get_product(product_id: int, db: DB, user: CurrentUser):
    return product_to_out(_load(db, product_id), can_see_costs(user), get_shop_settings(db).low_stock_threshold)


@router.post("/products", response_model=ProductOut, status_code=201, summary="Nouveau produit + variantes")
def create_product(data: ProductCreate, db: DB, user: ProductEditor):
    if data.buy_price is not None and not can_see_costs(user):
        raise forbidden("Vous n'avez pas accès aux prix d'achat.")
    _check_category(db, data.category_id)
    if data.sku and db.scalar(select(func.count()).where(Product.sku == data.sku)):
        raise AppError(409, "sku_taken", f"La référence {data.sku} existe déjà.")
    p = Product(
        name=data.name.strip(), sku=data.sku, category_id=data.category_id, description=data.description,
        buy_price=data.buy_price, sell_price=data.sell_price,
    )
    db.add(p)
    db.flush()
    sync_variants(db, p, data.variants, user)
    log_activity(db, user, "product.created", f"Produit créé — {p.name}", "product", p.id)
    db.commit()
    return get_product(p.id, db, user)


@router.patch("/products/{product_id}", response_model=ProductOut)
def update_product(product_id: int, data: ProductUpdate, db: DB, user: ProductEditor):
    p = _load(db, product_id)
    fields = data.model_dump(exclude_unset=True, exclude={"variants"})
    if "buy_price" in fields and not can_see_costs(user):
        raise forbidden("Vous n'avez pas accès aux prix d'achat.")
    if "category_id" in fields:
        _check_category(db, fields["category_id"])
    if fields.get("sku") and fields["sku"] != p.sku:
        if db.scalar(select(func.count()).where(Product.sku == fields["sku"])):
            raise AppError(409, "sku_taken", f"La référence {fields['sku']} existe déjà.")
    for k, v in fields.items():
        if v is None and k in ("name", "sell_price"):
            continue
        setattr(p, k, v)
    if data.variants is not None:
        sync_variants(db, p, data.variants, user)
    log_activity(db, user, "product.updated", f"Produit modifié — {p.name}", "product", p.id)
    db.commit()
    db.expire_all()
    return get_product(p.id, db, user)


@router.delete("/products/{product_id}", status_code=204, summary="Supprimer (archivage, l'historique est conservé)")
def delete_product(product_id: int, db: DB, user: ProductDeleter):
    p = _load(db, product_id)
    p.deleted_at = datetime.now(UTC)
    if p.sku:
        p.sku = f"{p.sku}~{p.id}"[:40]  # libère la référence pour un futur produit
    log_activity(db, user, "product.deleted", f"Produit supprimé — {p.name}", "product", p.id)
    db.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------------- stock
@router.post("/products/{product_id}/variants/{variant_id}/adjust", response_model=ProductOut,
             summary="Ajuster le stock d'une variante (réassort, casse…)")
def adjust_stock(product_id: int, variant_id: int, data: StockAdjustIn, db: DB, user: ProductEditor):
    p = _load(db, product_id)
    v = db.scalar(select(Variant).where(Variant.id == variant_id, Variant.product_id == p.id).with_for_update())
    if v is None:
        raise not_found("Variante")
    move_stock(db, v, data.delta, StockReason.adjustment, user, note=data.note)
    sign = f"+{data.delta}" if data.delta > 0 else str(data.delta)
    log_activity(db, user, "stock.adjusted", f"Stock ajusté — {p.name} {v.size}/{v.color} {sign}", "product", p.id)
    db.commit()
    db.expire_all()
    return get_product(p.id, db, user)


@router.get("/products/{product_id}/movements", response_model=list[StockMovementOut],
            summary="Historique des mouvements de stock")
def product_movements(product_id: int, db: DB, _: CurrentUser, limit: int = Query(100, le=500)):
    p = _load(db, product_id)
    rows = db.execute(
        select(StockMovement, Variant, User.full_name)
        .join(Variant, Variant.id == StockMovement.variant_id)
        .outerjoin(User, User.id == StockMovement.user_id)
        .where(Variant.product_id == p.id)
        .order_by(StockMovement.created_at.desc(), StockMovement.id.desc())
        .limit(limit)
    ).all()
    return [
        StockMovementOut(
            id=m.id, variant_id=v.id, size=v.size, color=v.color, delta=m.delta, stock_after=m.stock_after,
            reason=m.reason, order_id=m.order_id, user_name=name, note=m.note, created_at=m.created_at,
        )
        for m, v, name in rows
    ]


# --------------------------------------------------------------------- photos
@router.post("/products/{product_id}/images", response_model=ImageOut, status_code=201,
             summary="Ajouter une photo (photo de téléphone : JPG, PNG, WEBP, HEIC ; toutes tailles)")
async def upload_image(product_id: int, db: DB, user: ProductEditor, file: UploadFile = File(...)):
    s = get_settings()
    p = _load(db, product_id)
    # Lecture bornée : on ne charge pas plus que la limite en mémoire.
    raw = await file.read(s.image_max_mb * 1024 * 1024 + 1)
    if len(raw) > s.image_max_mb * 1024 * 1024:
        raise AppError(413, "image_too_large", f"Image trop lourde (max {s.image_max_mb} Mo).")
    # Redressée, réduite, sans métadonnées (GPS…) ; décodage hors de la boucle d'événements.
    data, ext = await run_in_threadpool(normalize_photo, raw, s.image_max_side)
    rel = f"products/{p.id}/{uuid.uuid4().hex}.{ext}"
    dest = Path(s.media_dir) / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    position = max((i.position for i in p.images), default=-1) + 1
    image = ProductImage(product_id=p.id, path=rel, position=position)
    db.add(image)
    db.commit()
    return ImageOut(id=image.id, url=image_url(rel), position=position)


@router.delete("/products/{product_id}/images/{image_id}", status_code=204)
def delete_image(product_id: int, image_id: int, db: DB, _: ProductEditor):
    image = db.scalar(select(ProductImage).where(ProductImage.id == image_id, ProductImage.product_id == product_id))
    if image is None:
        raise not_found("Photo")
    (Path(get_settings().media_dir) / image.path).unlink(missing_ok=True)
    db.delete(image)
    db.commit()
    return Response(status_code=204)
