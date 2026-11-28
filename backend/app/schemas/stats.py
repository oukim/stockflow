from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.common import Money
from app.schemas.orders import OrderListItem

Period = Literal["7d", "30d", "month", "all"]


class Kpi(BaseModel):
    key: str
    label: str
    value: float
    previous: float
    delta_pct: float | None = None      # variation relative (%)
    delta_points: float | None = None   # variation en points (pour les taux)
    unit: Literal["money", "count", "percent"]


class MonthPoint(BaseModel):
    month: str          # "2026-09"
    label: str          # "Sept"
    revenue: Money
    margin: Money | None
    delivered: int


class ConfirmationStats(BaseModel):
    processed: int
    confirmed: int
    cancelled: int
    rate: float         # 0–100


class LowStockItem(BaseModel):
    product_id: int
    name: str
    category: str | None
    total_stock: int
    status: Literal["low", "out"]


class TopProduct(BaseModel):
    rank: int
    product_id: int | None
    name: str
    quantity: int
    revenue: Money


class TopCustomer(BaseModel):
    rank: int
    name: str = Field(description="Dernier nom saisi pour ce client")
    phone: str = Field(description="Dernier téléphone saisi (tel qu'il a été tapé)")
    orders: int = Field(description="Commandes livrées dans le mois")
    revenue: Money


class TopCity(BaseModel):
    rank: int
    city: str = Field(description="Orthographe la plus fréquente (villes regroupées sans tenir compte de la casse)")
    orders: int = Field(description="Commandes livrées dans le mois")
    revenue: Money


class CustomerStats(BaseModel):
    """Clients du mois (commandes livrées).

    Un client = un numéro de téléphone normalisé (chiffres seuls, préfixe 212 → 0).
    """

    clients: int = Field(description="Clients distincts livrés dans le mois")
    new_clients: int = Field(description="Première livraison de leur historique dans le mois")
    returning_clients: int = Field(description="Déjà livrés avant le début du mois")
    returning_rate: float | None = Field(description="Part de clients fidèles (%), null sans client")
    top_customers: list[TopCustomer]
    top_cities: list[TopCity]


class DateRange(BaseModel):
    from_: date = Field(alias="from")
    to: date

    model_config = {"populate_by_name": True}


class Dashboard(BaseModel):
    month: str
    compared_to: DateRange = Field(description="Période de référence des variations (même durée le mois précédent)")
    kpis: list[Kpi]
    monthly: list[MonthPoint]
    confirmation: ConfirmationStats
    low_stock: list[LowStockItem]
    top_products: list[TopProduct]
    customers: CustomerStats
    pending_orders: list[OrderListItem]
    pending_count: int


class SaleRow(BaseModel):
    """Une ligne = un article d'une commande livrée (écran « Historique des ventes »)."""

    order_id: int
    order_ref: str
    customer_name: str
    date: datetime
    product_id: int | None
    product_name: str
    size: str
    color: str
    quantity: int
    amount: Money
    margin: Money | None
    source: str
    source_label: str
    seller_name: str | None


class SalesSummary(BaseModel):
    period: Period
    date_from: date | None
    delivered_orders: int
    # Réservés au gérant : null pour un vendeur
    revenue: Money | None
    margin: Money | None
    average_basket: Money | None


class SellerStats(BaseModel):
    user_id: int
    full_name: str
    username: str
    status: str
    orders: int
    confirmed: float = Field(description="Crédits : 0,5 si un autre vendeur l'a confirmée (ou l'a créée)")
    cancelled: float = Field(description="Crédits, même règle que confirmed")
    delivered: int
    revenue: Money
    confirmation_rate: float | None


class TeamStats(BaseModel):
    period: Period
    active_sellers: int
    total_sellers: int
    processed_orders: int
    team_revenue: Money
    best_confirmation_rate: float | None
    sellers: list[SellerStats]


class ActivityOut(BaseModel):
    id: int
    action: str
    message: str
    entity_type: str | None
    entity_id: int | None
    user_id: int | None
    user_name: str | None
    created_at: datetime


class SearchHit(BaseModel):
    type: Literal["product", "order"]
    id: int
    title: str
    subtitle: str | None = Field(description="Produit : sa référence (null si elle n'en a pas)")


class SearchResults(BaseModel):
    products: list[SearchHit]
    orders: list[SearchHit]
