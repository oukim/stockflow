from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.enums import CURRENCIES, Role, UserStatus
from app.schemas.common import ORM, Money, MoneyIn


class Permissions(BaseModel):
    # Les marges et prix d'achat ne sont pas un droit : ils sont réservés au gérant.
    can_edit_products: bool = True       # « Voir et modifier les produits » (sans prix d'achat)
    can_manage_orders: bool = True       # « Créer et confirmer des commandes »
    can_delete_products: bool = False    # « Supprimer des produits » (sensible)


class UserOut(ORM):
    id: int
    full_name: str
    username: str
    phone: str | None
    role: Role
    status: UserStatus
    permissions: Permissions
    must_change_password: bool
    last_login_at: datetime | None
    created_at: datetime

    @classmethod
    def from_user(cls, u) -> "UserOut":
        if u.is_manager:
            perms = Permissions(
                can_edit_products=True, can_manage_orders=True, can_delete_products=True
            )
        else:
            perms = Permissions(
                can_edit_products=u.can_edit_products,
                can_manage_orders=u.can_manage_orders,
                can_delete_products=u.can_delete_products,
            )
        return cls(
            id=u.id, full_name=u.full_name, username=u.username, phone=u.phone, role=u.role,
            status=u.status, permissions=perms, must_change_password=u.must_change_password,
            last_login_at=u.last_login_at, created_at=u.created_at,
        )


# ------------------------------------------------------------------------- auth
class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=60)
    password: str = Field(min_length=1, max_length=128)
    remember: bool = True  # case « Rester connecté »


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: datetime
    user: UserOut


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)


# ------------------------------------------------------------------------ équipe
_USERNAME = r"^[a-z0-9][a-z0-9._-]{2,59}$"


class SellerCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=30)
    username: str = Field(pattern=_USERNAME, description="Identifiant de connexion, ex. sara.idrissi")
    permissions: Permissions = Permissions()

    @field_validator("username", mode="before")
    @classmethod
    def _lower(cls, v: str) -> str:
        return v.strip().lower() if isinstance(v, str) else v


class SellerUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=30)
    status: UserStatus | None = None
    permissions: Permissions | None = None


class SellerCreated(BaseModel):
    user: UserOut
    temporary_password: str = Field(
        description="Affiché une seule fois. À transmettre au vendeur (SMS non branché par défaut)."
    )
    sms_sent: bool


# ---------------------------------------------------------------------- réglages
class SettingsOut(ORM):
    shop_name: str
    currency: str
    low_stock_threshold: int
    default_delivery_fee: Money


class SettingsUpdate(BaseModel):
    shop_name: str | None = Field(default=None, min_length=1, max_length=120)
    currency: str | None = None
    low_stock_threshold: int | None = Field(default=None, ge=1, le=500)
    default_delivery_fee: MoneyIn | None = None

    @field_validator("currency")
    @classmethod
    def _cur(cls, v):
        if v is not None and v not in CURRENCIES:
            raise ValueError(f"Devise non supportée ({', '.join(CURRENCIES)})")
        return v
