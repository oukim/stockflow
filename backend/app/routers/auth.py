import secrets
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Request
from sqlalchemy import select

from app.deps import DB, PendingPasswordUser
from app.enums import UserStatus
from app.errors import AppError
from app.models import User
from app.schemas.common import Message
from app.schemas.users import ChangePasswordIn, LoginIn, TokenOut, UserOut
from app.security import create_access_token, hash_password, verify_password
from app.services import login_throttle as throttle
from app.services.activity import log_activity

router = APIRouter(prefix="/auth", tags=["Auth"])


# Hash factice : un identifiant inconnu coûte le même temps de vérification qu'un vrai compte.
_DUMMY_HASH = hash_password(secrets.token_urlsafe(16))


def _invalid_credentials() -> AppError:
    return AppError(401, "invalid_credentials", "Identifiant ou mot de passe incorrect.")


@router.post(
    "/login", response_model=TokenOut, summary="Connexion (gérant ou vendeur)",
    responses={429: {"description": "Trop de tentatives (`too_many_attempts`, en-tête Retry-After)"}},
)
def login(data: LoginIn, request: Request, db: DB):
    throttle.check_ip(request.client.host if request.client else "inconnue")
    username = data.username.strip().lower()
    # Verrou de ligne : les échecs concurrents sur un même compte sont comptés un par un.
    user = db.scalar(select(User).where(User.username == username).with_for_update())
    now = datetime.now(UTC)

    if user is None:
        throttle.check_unknown(username)
        verify_password(data.password, _DUMMY_HASH)
        throttle.fail_unknown(username)
        raise _invalid_credentials()

    if user.locked_until is not None:
        if user.locked_until > now:
            raise throttle.too_many_attempts((user.locked_until - now).total_seconds())
        user.locked_until = None  # blocage expiré : nouveau départ
        user.failed_login_count = 0

    if not verify_password(data.password, user.password_hash):
        user.failed_login_count += 1
        if user.failed_login_count >= throttle.MAX_FAILURES:
            user.locked_until = now + timedelta(seconds=throttle.LOCK_SECONDS)
        db.commit()
        raise _invalid_credentials()

    if user.status == UserStatus.suspended:
        raise AppError(403, "account_suspended", "Ce compte est suspendu. Contactez le gérant.")
    user.failed_login_count = 0
    user.last_login_at = now
    token, expires = create_access_token(user.id, user.token_version, data.remember)
    log_activity(db, user, "auth.login", "Connexion", "user", user.id)
    db.commit()
    return TokenOut(access_token=token, expires_at=expires, user=UserOut.from_user(user))


@router.get("/me", response_model=UserOut, summary="Utilisateur connecté et ses droits")
def me(user: PendingPasswordUser):
    return UserOut.from_user(user)


@router.post("/change-password", response_model=Message)
def change_password(data: ChangePasswordIn, user: PendingPasswordUser, db: DB):
    if not verify_password(data.current_password, user.password_hash):
        raise AppError(400, "invalid_password", "Mot de passe actuel incorrect.")
    user.password_hash = hash_password(data.new_password)
    user.must_change_password = False
    db.commit()
    return Message(message="Mot de passe modifié.")


@router.post("/logout-all", response_model=Message, summary="Déconnecter toutes les sessions")
def logout_all(user: PendingPasswordUser, db: DB):
    user.token_version += 1
    db.commit()
    return Message(message="Toutes les sessions ont été fermées.")
