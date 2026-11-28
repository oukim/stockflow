"""Écran « Équipe » — réservé au gérant."""
from fastapi import APIRouter
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.deps import DB, Manager
from app.enums import Role, UserStatus
from app.errors import AppError, not_found
from app.models import User
from app.schemas.users import SellerCreate, SellerCreated, SellerUpdate, UserOut
from app.security import generate_temp_password, hash_password
from app.services.activity import log_activity
from app.services.notifications import get_sms_sender

router = APIRouter(prefix="/users", tags=["Équipe"])


def _get_seller(db, user_id: int) -> User:
    u = db.get(User, user_id)
    if u is None or u.role != Role.seller:
        raise not_found("Vendeur")
    return u


@router.get("", response_model=list[UserOut], summary="Lister les comptes")
def list_users(db: DB, _: Manager):
    users = db.scalars(select(User).order_by(User.role, User.full_name)).all()
    return [UserOut.from_user(u) for u in users]


@router.post("", response_model=SellerCreated, status_code=201, summary="Créer un compte vendeur")
def create_seller(data: SellerCreate, db: DB, manager: Manager):
    if db.scalar(select(func.count()).where(User.username == data.username)):
        raise AppError(409, "username_taken", "Cet identifiant est déjà utilisé.")
    temp = generate_temp_password()
    u = User(
        full_name=data.full_name.strip(), phone=data.phone, username=data.username, role=Role.seller,
        status=UserStatus.active, password_hash=hash_password(temp), must_change_password=True,
        **data.permissions.model_dump(),
    )
    db.add(u)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise AppError(409, "username_taken", "Cet identifiant est déjà utilisé.")
    sent = False
    if u.phone:
        sent = get_sms_sender().send(
            u.phone, f"Votre accès StockFlow : identifiant {u.username}, mot de passe {temp}"
        )
    log_activity(db, manager, "user.created", f"Compte vendeur créé — {u.full_name}", "user", u.id)
    db.commit()
    return SellerCreated(user=UserOut.from_user(u), temporary_password=temp, sms_sent=sent)


@router.get("/{user_id}", response_model=UserOut)
def get_user(user_id: int, db: DB, _: Manager):
    u = db.get(User, user_id)
    if u is None:
        raise not_found("Utilisateur")
    return UserOut.from_user(u)


@router.patch("/{user_id}", response_model=UserOut, summary="Modifier un vendeur (droits, suspension…)")
def update_seller(user_id: int, data: SellerUpdate, db: DB, manager: Manager):
    u = _get_seller(db, user_id)
    if data.full_name is not None:
        u.full_name = data.full_name.strip()
    if "phone" in data.model_fields_set:
        u.phone = data.phone
    if data.permissions is not None:
        for k, v in data.permissions.model_dump().items():
            setattr(u, k, v)
        log_activity(db, manager, "user.permissions", f"Droits modifiés — {u.full_name}", "user", u.id)
    if data.status is not None and data.status != u.status:
        u.status = data.status
        if data.status == UserStatus.suspended:
            u.token_version += 1  # coupe les sessions en cours
        label = "suspendu" if data.status == UserStatus.suspended else "réactivé"
        log_activity(db, manager, f"user.{data.status.value}", f"Compte {label} — {u.full_name}", "user", u.id)
    db.commit()
    return UserOut.from_user(u)


@router.post("/{user_id}/reset-password", response_model=SellerCreated,
             summary="Réinitialiser le mot de passe d'un vendeur (« Mot de passe oublié »)")
def reset_password(user_id: int, db: DB, manager: Manager):
    u = _get_seller(db, user_id)
    temp = generate_temp_password()
    u.password_hash = hash_password(temp)
    u.must_change_password = True
    u.token_version += 1
    sent = bool(u.phone) and get_sms_sender().send(u.phone, f"Nouveau mot de passe StockFlow : {temp}")
    log_activity(db, manager, "user.password_reset", f"Mot de passe réinitialisé — {u.full_name}", "user", u.id)
    db.commit()
    return SellerCreated(user=UserOut.from_user(u), temporary_password=temp, sms_sent=sent)
