"""Modèles de données.

Choix notables :
- Montants en NUMERIC(12,2) (jamais de float pour de l'argent).
- Le stock est porté par la variante (taille × couleur), pas par le produit.
- Chaque ligne de commande fige le nom, la variante, le prix de vente et le prix
  d'achat au moment de la commande : les marges passées restent justes même si
  le produit est modifié ou supprimé ensuite.
- Les produits sont supprimés « en douceur » (deleted_at) pour garder l'historique.
- Enums stockés en VARCHAR + contrainte CHECK (native_enum=False) : plus simple
  à faire évoluer avec Alembic qu'un type ENUM PostgreSQL.
"""
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    Numeric,
    Sequence,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.enums import (
    OrderEventType,
    OrderSource,
    OrderStatus,
    Role,
    StockReason,
    UserStatus,
)

Money = Numeric(12, 2)


def _enum(e):
    return Enum(e, native_enum=False, length=20, validate_strings=True)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


# --------------------------------------------------------------------------- users
class User(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    full_name: Mapped[str] = mapped_column(String(120))
    username: Mapped[str] = mapped_column(String(60), unique=True, index=True)
    phone: Mapped[str | None] = mapped_column(String(30))
    password_hash: Mapped[str] = mapped_column(String(100))
    role: Mapped[Role] = mapped_column(_enum(Role), default=Role.seller)
    status: Mapped[UserStatus] = mapped_column(_enum(UserStatus), default=UserStatus.active)

    # Droits vendeur (écran « Ajouter un vendeur »). Ignorés pour le gérant.
    can_edit_products: Mapped[bool] = mapped_column(Boolean, default=True)
    can_manage_orders: Mapped[bool] = mapped_column(Boolean, default=True)
    can_delete_products: Mapped[bool] = mapped_column(Boolean, default=False)

    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False)
    # Incrémenté pour invalider tous les jetons (reset mot de passe, suspension)
    token_version: Mapped[int] = mapped_column(Integer, default=0)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Limitation des connexions : échecs consécutifs, et blocage temporaire du compte
    failed_login_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def is_manager(self) -> bool:
        return self.role == Role.manager

    def has(self, perm: str) -> bool:
        return self.is_manager or bool(getattr(self, perm))


# ------------------------------------------------------------------------ settings
class ShopSettings(Base):
    """Ligne unique (id = 1)."""

    __tablename__ = "shop_settings"

    id: Mapped[int] = mapped_column(primary_key=True, default=1)
    shop_name: Mapped[str] = mapped_column(String(120), default="StockFlow")
    currency: Mapped[str] = mapped_column(String(3), default="MAD")
    low_stock_threshold: Mapped[int] = mapped_column(Integer, default=10)
    default_delivery_fee: Mapped[Decimal] = mapped_column(Money, default=Decimal("30"))

    __table_args__ = (
        CheckConstraint("id = 1", name="single_row"),
        CheckConstraint("low_stock_threshold BETWEEN 1 AND 500", name="threshold_range"),
    )


# ------------------------------------------------------------------------ catalogue
class Category(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(60), unique=True)
    position: Mapped[int] = mapped_column(Integer, default=0)


class Product(TimestampMixin, Base):
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(160), index=True)
    # Facultative ; unique quand elle est renseignée (PostgreSQL accepte plusieurs NULL dans l'index unique)
    sku: Mapped[str | None] = mapped_column(String(40), unique=True, index=True)
    description: Mapped[str | None] = mapped_column(Text)
    category_id: Mapped[int | None] = mapped_column(ForeignKey("categories.id", ondelete="SET NULL"))
    # NULL = prix d'achat non renseigné (produit créé par un vendeur sans accès
    # aux coûts). Compté 0 dans les marges et signalé au gérant (cost_missing).
    buy_price: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    sell_price: Mapped[Decimal] = mapped_column(Money)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)

    category: Mapped[Category | None] = relationship(lazy="joined")
    variants: Mapped[list["Variant"]] = relationship(
        back_populates="product", cascade="all, delete-orphan", order_by="Variant.id"
    )
    images: Mapped[list["ProductImage"]] = relationship(
        back_populates="product", cascade="all, delete-orphan", order_by="ProductImage.position"
    )

    __table_args__ = (
        CheckConstraint("buy_price >= 0", name="buy_price_positive"),
        CheckConstraint("sell_price >= 0", name="sell_price_positive"),
    )

    @property
    def total_stock(self) -> int:
        return sum(v.stock for v in self.variants if v.is_active)


class Variant(Base):
    __tablename__ = "variants"

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    size: Mapped[str] = mapped_column(String(20))
    color: Mapped[str] = mapped_column(String(40))
    color_hex: Mapped[str | None] = mapped_column(String(7))
    stock: Mapped[int] = mapped_column(Integer, default=0)
    # Une variante retirée du formulaire est désactivée (pas supprimée) si des
    # commandes la référencent déjà.
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    product: Mapped[Product] = relationship(back_populates="variants")

    __table_args__ = (
        UniqueConstraint("product_id", "size", "color", name="uq_variant_combo"),
        CheckConstraint("stock >= 0", name="stock_non_negative"),
    )


class ProductImage(Base):
    __tablename__ = "product_images"

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    path: Mapped[str] = mapped_column(String(255))
    position: Mapped[int] = mapped_column(Integer, default=0)

    product: Mapped[Product] = relationship(back_populates="images")


class StockMovement(Base):
    """Journal de chaque variation de stock (traçabilité, audit)."""

    __tablename__ = "stock_movements"

    id: Mapped[int] = mapped_column(primary_key=True)
    variant_id: Mapped[int] = mapped_column(ForeignKey("variants.id", ondelete="CASCADE"), index=True)
    delta: Mapped[int] = mapped_column(Integer)
    stock_after: Mapped[int] = mapped_column(Integer)
    reason: Mapped[StockReason] = mapped_column(_enum(StockReason))
    order_id: Mapped[int | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    note: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    variant: Mapped[Variant] = relationship()


# -------------------------------------------------------------------------- orders
order_number_seq = Sequence("order_number_seq", start=4001)


class Order(TimestampMixin, Base):
    __tablename__ = "orders"

    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[int] = mapped_column(
        Integer, order_number_seq, server_default=order_number_seq.next_value(), unique=True
    )
    status: Mapped[OrderStatus] = mapped_column(_enum(OrderStatus), default=OrderStatus.pending, index=True)
    source: Mapped[OrderSource] = mapped_column(_enum(OrderSource), default=OrderSource.other)

    customer_name: Mapped[str] = mapped_column(String(120))
    customer_phone: Mapped[str] = mapped_column(String(30), index=True)
    city: Mapped[str] = mapped_column(String(80))
    address: Mapped[str | None] = mapped_column(String(255))
    notes: Mapped[str | None] = mapped_column(Text)

    subtotal: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"))
    delivery_fee: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"))
    discount: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"))
    total: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"))
    cost_total: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"))

    seller_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    # Qui a fait passer la commande de « En attente » à « Confirmée » ou « Annulée »
    # (NULL : annulation automatique, ou commande en attente). Sert au partage du taux de confirmation.
    processed_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)

    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    returned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_reason: Mapped[str | None] = mapped_column(String(255))

    seller: Mapped[User | None] = relationship(lazy="joined", foreign_keys=[seller_id])
    processed_by: Mapped[User | None] = relationship(foreign_keys=[processed_by_id])
    items: Mapped[list["OrderItem"]] = relationship(
        back_populates="order", cascade="all, delete-orphan", order_by="OrderItem.id"
    )
    events: Mapped[list["OrderEvent"]] = relationship(
        back_populates="order", cascade="all, delete-orphan", order_by="OrderEvent.created_at"
    )

    __table_args__ = (
        CheckConstraint("discount >= 0", name="discount_positive"),
        CheckConstraint("delivery_fee >= 0", name="delivery_fee_positive"),
    )

    @property
    def ref(self) -> str:
        return f"#C-{self.number}"

    @property
    def margin(self) -> Decimal:
        """Marge = (ventes articles − coût d'achat) − remise.

        Les frais de livraison encaissés sont considérés reversés au livreur.
        """
        return self.subtotal - self.cost_total - self.discount


class OrderItem(Base):
    __tablename__ = "order_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), index=True)
    variant_id: Mapped[int | None] = mapped_column(ForeignKey("variants.id", ondelete="SET NULL"), index=True)
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id", ondelete="SET NULL"), index=True)
    # Instantané au moment de la commande
    product_name: Mapped[str] = mapped_column(String(160))
    size: Mapped[str] = mapped_column(String(20))
    color: Mapped[str] = mapped_column(String(40))
    quantity: Mapped[int] = mapped_column(Integer)
    unit_price: Mapped[Decimal] = mapped_column(Money)
    unit_cost: Mapped[Decimal] = mapped_column(Money)

    order: Mapped[Order] = relationship(back_populates="items")

    __table_args__ = (CheckConstraint("quantity > 0", name="quantity_positive"),)

    @property
    def line_total(self) -> Decimal:
        return self.unit_price * self.quantity

    @property
    def line_margin(self) -> Decimal:
        return (self.unit_price - self.unit_cost) * self.quantity


class OrderEvent(Base):
    """Timeline « Suivi » du panneau commande."""

    __tablename__ = "order_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), index=True)
    type: Mapped[OrderEventType] = mapped_column(_enum(OrderEventType))
    label: Mapped[str] = mapped_column(String(255))
    from_status: Mapped[str | None] = mapped_column(String(20))
    to_status: Mapped[str | None] = mapped_column(String(20))
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)

    order: Mapped[Order] = relationship(back_populates="events")
    user: Mapped[User | None] = relationship(lazy="joined")


# ------------------------------------------------------------------------ activité
class ActivityLog(Base):
    """« Journal d'activité » de l'écran Équipe."""

    __tablename__ = "activity_logs"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    action: Mapped[str] = mapped_column(String(40), index=True)   # ex. order.confirmed
    message: Mapped[str] = mapped_column(String(255))
    entity_type: Mapped[str | None] = mapped_column(String(30))
    entity_id: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)

    user: Mapped[User | None] = relationship(lazy="joined")
