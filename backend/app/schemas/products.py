from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.common import ORM, Money, MoneyIn

StockStatus = Literal["ok", "low", "out"]


class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    position: int = 0


class CategoryOut(ORM):
    id: int
    name: str
    position: int
    product_count: int = 0


class CategoryRef(ORM):
    id: int
    name: str


class VariantIn(BaseModel):
    size: str = Field(min_length=1, max_length=20)
    color: str = Field(min_length=1, max_length=40)
    color_hex: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")
    stock: int = Field(default=0, ge=0)

    @field_validator("size", "color")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()


class VariantOut(ORM):
    id: int
    size: str
    color: str
    color_hex: str | None
    stock: int
    is_active: bool


def _check_unique_variants(variants: list[VariantIn] | None):
    if not variants:
        return
    seen = set()
    for v in variants:
        key = (v.size.lower(), v.color.lower())
        if key in seen:
            raise ValueError(f"Variante en double : {v.size} / {v.color}")
        seen.add(key)


def _clean_sku(v):
    """Référence facultative : vide ou espaces → NULL ; sinon sans espaces autour, en majuscules."""
    if isinstance(v, str):
        v = v.strip().upper()
        return v or None
    return v


class ProductCreate(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    sku: str | None = Field(
        default=None, min_length=2, max_length=40,
        description="Référence facultative, ex. SF-HOO-014 (vide → aucune référence)",
    )
    category_id: int | None = None
    description: str | None = None
    buy_price: MoneyIn | None = Field(
        default=None, description="Ignoré/refusé si l'utilisateur n'a pas accès aux coûts"
    )
    sell_price: MoneyIn
    variants: list[VariantIn] = Field(min_length=1)

    _sku = field_validator("sku", mode="before")(_clean_sku)

    @model_validator(mode="after")
    def _check(self):
        _check_unique_variants(self.variants)
        return self


class ProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    sku: str | None = Field(
        default=None, min_length=2, max_length=40, description="null ou vide : supprime la référence"
    )
    category_id: int | None = None
    description: str | None = None
    buy_price: MoneyIn | None = None
    sell_price: MoneyIn | None = None
    variants: list[VariantIn] | None = Field(
        default=None,
        description=(
            "Liste COMPLÈTE des variantes souhaitées. Les combinaisons absentes sont supprimées "
            "(ou désactivées si déjà utilisées dans des commandes). Les écarts de stock sont "
            "journalisés comme ajustements."
        ),
    )

    _sku = field_validator("sku", mode="before")(_clean_sku)

    @model_validator(mode="after")
    def _check(self):
        _check_unique_variants(self.variants)
        return self


class StockAdjustIn(BaseModel):
    delta: int = Field(description="Positif = entrée, négatif = sortie (casse, perte…)")
    note: str | None = Field(default=None, max_length=255)

    @field_validator("delta")
    @classmethod
    def _nz(cls, v):
        if v == 0:
            raise ValueError("Le delta ne peut pas être nul")
        return v


class ImageOut(ORM):
    id: int
    url: str
    position: int


class ProductOut(BaseModel):
    id: int
    name: str
    sku: str | None
    description: str | None
    category: CategoryRef | None
    sell_price: Money
    # null si l'utilisateur n'a pas le droit « Voir les marges et prix d'achat »
    buy_price: Money | None
    margin: Money | None
    margin_pct: int | None
    cost_missing: bool | None
    total_stock: int
    stock_status: StockStatus
    sizes: list[str]
    colors: list[str]
    variants_summary: str
    variants: list[VariantOut]
    images: list[ImageOut]
    created_at: datetime
    updated_at: datetime


class StockMovementOut(ORM):
    id: int
    variant_id: int
    size: str
    color: str
    delta: int
    stock_after: int
    reason: str
    order_id: int | None
    user_name: str | None
    note: str | None
    created_at: datetime
