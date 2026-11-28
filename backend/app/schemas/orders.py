import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.enums import OrderEventType, OrderSource, OrderStatus
from app.schemas.common import ORM, Money, MoneyIn


def normalize_phone(v: str) -> str:
    v = v.strip()
    digits = re.sub(r"\D", "", v)
    if not 9 <= len(digits) <= 15:
        raise ValueError("Numéro de téléphone invalide")
    return ("+" if v.startswith("+") else "") + digits


class OrderItemIn(BaseModel):
    variant_id: int
    quantity: int = Field(ge=1, le=999)
    unit_price: MoneyIn | None = Field(
        default=None, description="Prix unitaire négocié ; par défaut le prix de vente du produit"
    )


class _CustomerFields(BaseModel):
    customer_name: str = Field(min_length=2, max_length=120)
    customer_phone: str = Field(max_length=30)
    city: str = Field(min_length=2, max_length=80)
    address: str | None = Field(default=None, max_length=255)

    @field_validator("customer_phone")
    @classmethod
    def _phone(cls, v: str) -> str:
        return normalize_phone(v)


class OrderCreate(_CustomerFields):
    source: OrderSource = OrderSource.other
    notes: str | None = None
    delivery_fee: MoneyIn | None = Field(default=None, description="Par défaut : réglage boutique")
    discount: MoneyIn = 0
    items: list[OrderItemIn] = Field(min_length=1)


class OrderUpdate(BaseModel):
    customer_name: str | None = Field(default=None, min_length=2, max_length=120)
    customer_phone: str | None = Field(default=None, max_length=30)
    city: str | None = Field(default=None, min_length=2, max_length=80)
    address: str | None = Field(default=None, max_length=255)
    source: OrderSource | None = None
    notes: str | None = None
    delivery_fee: MoneyIn | None = None
    discount: MoneyIn | None = None
    items: list[OrderItemIn] | None = Field(
        default=None, min_length=1, description="Remplace les articles — uniquement si « En attente »"
    )

    @field_validator("customer_phone")
    @classmethod
    def _phone(cls, v):
        return normalize_phone(v) if v else v


class StatusChangeIn(BaseModel):
    status: OrderStatus
    note: str | None = Field(default=None, max_length=255)
    cancel_reason: str | None = Field(default=None, max_length=255)
    restock: bool = Field(default=True, description="Retour : remettre les articles en stock")


class OrderEventIn(BaseModel):
    type: Literal[OrderEventType.call_no_answer, OrderEventType.call_scheduled, OrderEventType.note]
    note: str | None = Field(default=None, max_length=255)
    scheduled_at: datetime | None = None

    @model_validator(mode="after")
    def _check(self):
        if self.type == OrderEventType.call_scheduled and not self.scheduled_at:
            raise ValueError("scheduled_at est requis pour un appel programmé")
        if self.type == OrderEventType.note and not self.note:
            raise ValueError("Le texte de la note est requis")
        return self


class SellerRef(ORM):
    id: int
    full_name: str


class OrderItemOut(BaseModel):
    id: int
    variant_id: int | None
    product_id: int | None
    product_name: str
    size: str
    color: str
    quantity: int
    unit_price: Money
    line_total: Money
    unit_cost: Money | None
    line_margin: Money | None


class OrderEventOut(BaseModel):
    id: int
    type: OrderEventType
    label: str
    from_status: OrderStatus | None
    to_status: OrderStatus | None
    scheduled_at: datetime | None
    user_name: str | None
    created_at: datetime


class OrderListItem(BaseModel):
    """Carte Kanban / ligne du tableau."""

    id: int
    ref: str
    status: OrderStatus
    status_label: str
    source: OrderSource
    customer_name: str
    customer_phone: str
    city: str
    items_summary: str
    items_count: int
    total: Money
    seller: SellerRef | None
    next_call_at: datetime | None
    expires_at: datetime | None = Field(
        description="En attente : annulation automatique prévue à cette heure (24 h, ou 2 h après le dernier rappel programmé)"
    )
    created_at: datetime
    updated_at: datetime


class OrderOut(OrderListItem):
    address: str | None
    notes: str | None
    items: list[OrderItemOut]
    subtotal: Money
    delivery_fee: Money
    discount: Money
    margin: Money | None
    cancel_reason: str | None
    confirmed_at: datetime | None
    delivered_at: datetime | None
    cancelled_at: datetime | None
    returned_at: datetime | None
    allowed_transitions: list[OrderStatus]
    events: list[OrderEventOut]


class BoardColumn(BaseModel):
    status: OrderStatus
    label: str
    count: int
    total: Money
    orders: list[OrderListItem]
    has_more: bool


class Board(BaseModel):
    columns: list[BoardColumn]
