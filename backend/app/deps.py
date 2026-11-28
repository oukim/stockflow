from typing import Annotated

import jwt
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.database import get_db
from app.errors import AppError, forbidden
from app.models import ShopSettings, User
from app.enums import UserStatus
from app.security import decode_token

bearer = HTTPBearer(auto_error=False)

DB = Annotated[Session, Depends(get_db)]


def get_authenticated_user(
    db: DB, creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
) -> User:
    """Jeton valide et compte actif, même si le mot de passe provisoire n'a pas encore été changé."""
    if creds is None:
        raise AppError(401, "unauthorized", "Authentification requise.")
    try:
        payload = decode_token(creds.credentials)
    except jwt.ExpiredSignatureError:
        raise AppError(401, "token_expired", "Session expirée, veuillez vous reconnecter.")
    except jwt.PyJWTError:
        raise AppError(401, "unauthorized", "Jeton invalide.")
    user = db.get(User, int(payload["sub"]))
    if user is None or user.token_version != payload.get("ver"):
        raise AppError(401, "unauthorized", "Session invalide, veuillez vous reconnecter.")
    if user.status == UserStatus.suspended:
        raise AppError(403, "account_suspended", "Ce compte est suspendu.")
    return user


# Seules routes ouvertes tant que le mot de passe provisoire n'est pas changé :
# GET /auth/me, POST /auth/change-password, POST /auth/logout-all.
PendingPasswordUser = Annotated[User, Depends(get_authenticated_user)]


def get_current_user(user: PendingPasswordUser) -> User:
    """Utilisateur connecté, tenu de changer son mot de passe provisoire avant toute autre action."""
    if user.must_change_password:
        raise AppError(
            403, "password_change_required",
            "Vous devez changer votre mot de passe provisoire avant de continuer.",
        )
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_manager(user: CurrentUser) -> User:
    if not user.is_manager:
        raise forbidden("Réservé au gérant.")
    return user


Manager = Annotated[User, Depends(require_manager)]


def require_perm(perm: str, message: str):
    def dep(user: CurrentUser) -> User:
        if not user.has(perm):
            raise forbidden(message)
        return user

    return dep


ProductEditor = Annotated[
    User, Depends(require_perm("can_edit_products", "Vous n'avez pas le droit de modifier les produits."))
]
ProductDeleter = Annotated[
    User, Depends(require_perm("can_delete_products", "Vous n'avez pas le droit de supprimer des produits."))
]
OrderManager = Annotated[
    User, Depends(require_perm("can_manage_orders", "Vous n'avez pas le droit de gérer les commandes."))
]


def get_shop_settings(db: Session) -> ShopSettings:
    s = db.get(ShopSettings, 1)
    if s is None:
        s = ShopSettings(id=1)
        db.add(s)
        db.flush()
    return s


def can_see_costs(user: User) -> bool:
    """Prix d'achat, coûts et marges : réservés au gérant."""
    return user.is_manager
