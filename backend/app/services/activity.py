from sqlalchemy.orm import Session

from app.models import ActivityLog, User


def log_activity(
    db: Session,
    user: User | None,
    action: str,
    message: str,
    entity_type: str | None = None,
    entity_id: int | None = None,
) -> None:
    db.add(
        ActivityLog(
            user_id=user.id if user else None,
            action=action,
            message=message[:255],
            entity_type=entity_type,
            entity_id=entity_id,
        )
    )
