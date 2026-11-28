from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.common import Money

Segment = Literal["new", "returning", "no_delivery"]
CustomerPeriod = Literal["7d", "30d", "90d", "all"]
CustomerSort = Literal["-revenue", "-orders", "-last_order", "name"]


class CustomerRow(BaseModel):
    """Un client = un numéro de téléphone normalisé (chiffres seuls, préfixe 212 → 0).

    Il n'y a pas de fiche client : nom, téléphone et ville sont ceux de sa commande la plus récente.
    """

    key: str = Field(description="Téléphone normalisé, identifiant du client")
    name: str
    phone: str = Field(description="Téléphone tel que saisi sur la dernière commande")
    city: str
    orders: int = Field(description="Toutes commandes, tous statuts")
    delivered: int
    cancelled: int
    returned: int
    revenue: Money = Field(description="Somme des commandes livrées")
    average_basket: Money | None = Field(description="CA / commandes livrées, null sans livraison")
    first_order_at: datetime
    last_order_at: datetime
    segment: Segment = Field(description="new : 1 livraison, returning : 2 et plus, no_delivery : aucune")


class CustomerCity(BaseModel):
    city: str = Field(description="Orthographe la plus fréquente")
    customers: int
