from fastapi import APIRouter

from app.deps import DB, CurrentUser, Manager, get_shop_settings
from app.schemas.users import SettingsOut, SettingsUpdate
from app.services.activity import log_activity

router = APIRouter(prefix="/settings", tags=["Réglages"])


@router.get("", response_model=SettingsOut, summary="Réglages boutique (devise, seuil de stock…)")
def get_settings_(db: DB, _: CurrentUser):
    s = get_shop_settings(db)
    db.commit()
    return s


@router.patch("", response_model=SettingsOut)
def update_settings(data: SettingsUpdate, db: DB, manager: Manager):
    s = get_shop_settings(db)
    for k, v in data.model_dump(exclude_unset=True, exclude_none=True).items():
        setattr(s, k, v)
    log_activity(db, manager, "settings.updated", "Réglages de la boutique modifiés")
    db.commit()
    return s
