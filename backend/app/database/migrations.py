from sqlalchemy import Engine, inspect, text
from sqlalchemy.orm import Session

from app.models.company import Company
from app.models.conversation import ConversationAttachment
from app.models.follow_up import FollowUp
from app.models.lead import Lead
from app.models.user import PasswordResetToken, RevokedToken, User


ADDITIVE_COLUMNS = {
    "users": {
        "tokens_valid_after": "TIMESTAMP WITH TIME ZONE",
    },
    "companies": {
        "contact_person": "VARCHAR(255)",
        "email": "VARCHAR(320)",
        "phone": "VARCHAR(50)",
        "employee_count": "INTEGER",
        "technologies": "TEXT",
        "status": "VARCHAR(50)",
        "hubspot_id": "VARCHAR(64)",
        "hubspot_synced_at": "TIMESTAMP",
    },
    "leads": {
        "phone": "VARCHAR(50)",
        "hubspot_id": "VARCHAR(64)",
        "hubspot_synced_at": "TIMESTAMP",
        "deal_value": "DOUBLE PRECISION",
        "first_response_at": "TIMESTAMP",
        "converted_at": "TIMESTAMP",
    },
}


TENANT_SCOPED_TABLES = (
    "companies",
    "leads",
    "conversations",
    "ai_artifacts",
    "notifications",
    "uploaded_sales_datasets",
)


def _replace_global_unique_with_per_user(
    engine: Engine,
    inspector,
    table_name: str,
    column_name: str,
    non_unique_index_name: str,
    composite_index_name: str,
    lower_unique_index_name: str,
) -> None:
    dialect_name = engine.dialect.name
    if dialect_name == "postgresql":
        for constraint in inspector.get_unique_constraints(table_name):
            if constraint.get("column_names") == [column_name] and constraint.get("name"):
                cname = str(constraint["name"]).replace('"', '""')
                with engine.begin() as connection:
                    connection.execute(
                        text(f'ALTER TABLE {table_name} DROP CONSTRAINT IF EXISTS "{cname}"')
                    )

    for index in inspector.get_indexes(table_name):
        if index.get("unique") and index.get("column_names") == [column_name]:
            idx_name = index.get("name")
            if idx_name:
                safe_idx = str(idx_name).replace('"', '""')
                with engine.begin() as connection:
                    connection.execute(text(f'DROP INDEX IF EXISTS "{safe_idx}"'))

    with engine.begin() as connection:
        connection.execute(
            text(
                f"CREATE INDEX IF NOT EXISTS {non_unique_index_name} "
                f"ON {table_name} ({column_name})"
            )
        )
        connection.execute(
            text(
                f"CREATE UNIQUE INDEX IF NOT EXISTS {composite_index_name} "
                f"ON {table_name} (user_id, {column_name})"
            )
        )
        if dialect_name == "postgresql":
            connection.execute(
                text(
                    f"CREATE UNIQUE INDEX IF NOT EXISTS {lower_unique_index_name} "
                    f"ON {table_name} (user_id, LOWER({column_name})) "
                    f"WHERE user_id IS NOT NULL"
                )
            )


def migrate_additive_columns(engine: Engine) -> None:
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    if "users" not in existing_tables:
        User.__table__.create(bind=engine, checkfirst=True)
    if "revoked_tokens" not in existing_tables:
        RevokedToken.__table__.create(bind=engine, checkfirst=True)
    if "password_reset_tokens" not in existing_tables:
        PasswordResetToken.__table__.create(bind=engine, checkfirst=True)
    if "follow_ups" not in existing_tables:
        FollowUp.__table__.create(bind=engine, checkfirst=True)
    if "conversation_attachments" not in existing_tables:
        ConversationAttachment.__table__.create(bind=engine, checkfirst=True)
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    for table_name, columns_to_add in ADDITIVE_COLUMNS.items():
        if table_name not in existing_tables:
            continue
        existing_columns = {
            column["name"] for column in inspector.get_columns(table_name)
        }
        for column_name, column_type in columns_to_add.items():
            if column_name not in existing_columns:
                with engine.begin() as connection:
                    connection.execute(
                        text(
                            f"ALTER TABLE {table_name} ADD COLUMN "
                            f"{column_name} {column_type}"
                        )
                    )

    if engine.dialect.name == "postgresql" and "users" in existing_tables:
        user_columns = {
            column["name"]: column for column in inspector.get_columns("users")
        }
        tva_col = user_columns.get("tokens_valid_after")
        if tva_col is not None and not getattr(tva_col["type"], "timezone", False):
            with engine.begin() as connection:
                connection.execute(
                    text(
                        "ALTER TABLE users "
                        "ALTER COLUMN tokens_valid_after TYPE TIMESTAMP WITH TIME ZONE"
                    )
                )

    for table_name in TENANT_SCOPED_TABLES:
        if table_name not in existing_tables:
            continue
        table_columns = {
            column["name"] for column in inspector.get_columns(table_name)
        }
        if "user_id" not in table_columns:
            with engine.begin() as connection:
                connection.execute(
                    text(
                        f"ALTER TABLE {table_name} ADD COLUMN user_id VARCHAR(36) "
                        "REFERENCES users(id) ON DELETE CASCADE"
                    )
                )
        with engine.begin() as connection:
            connection.execute(
                text(
                    f"CREATE INDEX IF NOT EXISTS ix_{table_name}_user_id "
                    f"ON {table_name} (user_id)"
                )
            )

    inspector = inspect(engine)
    if "companies" in existing_tables:
        _replace_global_unique_with_per_user(
            engine,
            inspector,
            "companies",
            "company_name",
            "ix_companies_company_name",
            "uq_companies_user_company_name",
            "uq_companies_user_lower_name",
        )
        with engine.begin() as connection:
            connection.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_companies_email "
                    "ON companies (email)"
                )
            )
            connection.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_companies_hubspot_id "
                    "ON companies (hubspot_id)"
                )
            )
    if "leads" in existing_tables:
        lead_columns = {column["name"] for column in inspector.get_columns("leads")}
        if "company_id" not in lead_columns:
            with engine.begin() as connection:
                connection.execute(
                    text(
                        "ALTER TABLE leads ADD COLUMN company_id VARCHAR(36) "
                        "REFERENCES companies(id) ON DELETE SET NULL"
                    )
                )
        _replace_global_unique_with_per_user(
            engine,
            inspector,
            "leads",
            "email",
            "ix_leads_email",
            "uq_leads_user_email",
            "uq_leads_user_lower_email",
        )
        with engine.begin() as connection:
            connection.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_leads_company_id "
                    "ON leads (company_id)"
                )
            )
            connection.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_leads_hubspot_id "
                    "ON leads (hubspot_id)"
                )
            )
    if "ai_artifacts" in existing_tables:
        artifact_columns = {
            column["name"] for column in inspector.get_columns("ai_artifacts")
        }
        if "company_id" not in artifact_columns:
            with engine.begin() as connection:
                connection.execute(
                    text(
                        "ALTER TABLE ai_artifacts ADD COLUMN company_id VARCHAR(36) "
                        "REFERENCES companies(id) ON DELETE CASCADE"
                    )
                )
        with engine.begin() as connection:
            connection.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_ai_artifacts_company_id "
                    "ON ai_artifacts (company_id)"
                )
            )

    if "conversations" in existing_tables:
        conv_columns = {
            column["name"] for column in inspector.get_columns("conversations")
        }
        with engine.begin() as connection:
            if {"user_id", "lead_id", "created_at"}.issubset(conv_columns):
                connection.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_conversations_user_lead_created "
                        "ON conversations (user_id, lead_id, created_at)"
                    )
                )
            if {"user_id", "company_id", "created_at"}.issubset(conv_columns):
                connection.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_conversations_user_company_created "
                        "ON conversations (user_id, company_id, created_at)"
                    )
                )

    if "companies" in existing_tables and "leads" in existing_tables:
        with Session(engine) as db:
            existing_companies = {
                (company.user_id, company.company_name.casefold()): company
                for company in db.query(Company).all()
            }
            unlinked_leads = (
                db.query(Lead)
                .filter(Lead.company_id.is_(None))
                .order_by(Lead.created_at.asc())
                .all()
            )
            for lead in unlinked_leads:
                normalized_name = lead.company_name.strip().casefold()
                company = existing_companies.get((lead.user_id, normalized_name))
                if company is None:
                    company = Company(
                        user_id=lead.user_id,
                        company_name=lead.company_name.strip(),
                    )
                    db.add(company)
                    db.flush()
                    existing_companies[(lead.user_id, normalized_name)] = company
                lead.company_id = company.id
            db.commit()
