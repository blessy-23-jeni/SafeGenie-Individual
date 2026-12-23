from sqlalchemy.orm import Session

from app.models.notification import Notification


def add_notification(
    db: Session,
    *,
    user_id: str | None = None,
    event_type: str,
    title: str,
    message: str,
    related_type: str | None = None,
    related_id: str | None = None,
) -> None:
    db.add(
        Notification(
            user_id=user_id,
            event_type=event_type,
            title=title,
            message=message,
            related_type=related_type,
            related_id=related_id,
        )
    )
