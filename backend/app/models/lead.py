
import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.connection import Base
from app.models.company import Company


class Lead(Base):
    __tablename__ = "leads"
    __table_args__ = (
        UniqueConstraint("user_id", "email", name="uq_leads_user_email"),
    )

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )

    first_name: Mapped[str] = mapped_column(String(100))
    last_name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(
        String(255), index=True
    )
    phone: Mapped[str | None] = mapped_column(String(50), nullable=True)
    company_name: Mapped[str] = mapped_column(String(255))
    company_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("companies.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    job_title: Mapped[str | None] = mapped_column(
        String(150), nullable=True
    )
    status: Mapped[str] = mapped_column(
        String(30), default="NEW"
    )
    deal_value: Mapped[float | None] = mapped_column(
        nullable=True
    )
    notes: Mapped[str | None] = mapped_column(
        Text, nullable=True
    )
    hubspot_id: Mapped[str | None] = mapped_column(
        String(64), nullable=True, index=True
    )
    hubspot_synced_at: Mapped[datetime | None] = mapped_column(
        DateTime, nullable=True
    )
    first_response_at: Mapped[datetime | None] = mapped_column(
        DateTime, nullable=True
    )
    converted_at: Mapped[datetime | None] = mapped_column(
        DateTime, nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow
    )

    company: Mapped[Company | None] = relationship(back_populates="leads")
