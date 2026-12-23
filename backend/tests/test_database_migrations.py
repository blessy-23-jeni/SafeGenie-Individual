import unittest

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session

from app.database.migrations import migrate_additive_columns
from app.models.company import Company
from app.models.lead import Lead


class AdditiveMigrationTests(unittest.TestCase):
    def test_existing_leads_are_preserved_and_linked_to_new_company_profiles(self) -> None:
        engine = create_engine("sqlite://")
        with engine.begin() as connection:
            connection.execute(
                text(
                    "CREATE TABLE companies ("
                    "id VARCHAR(36) PRIMARY KEY, company_name VARCHAR(255) NOT NULL "
                    "UNIQUE, industry VARCHAR(120), website VARCHAR(500), "
                    "company_size VARCHAR(100), location VARCHAR(255), "
                    "description TEXT, business_needs TEXT, created_at DATETIME)"
                )
            )
            connection.execute(
                text(
                    "CREATE TABLE leads ("
                    "id VARCHAR(36) PRIMARY KEY, first_name VARCHAR(100) NOT NULL, "
                    "last_name VARCHAR(100) NOT NULL, email VARCHAR(255) NOT NULL, "
                    "company_name VARCHAR(255) NOT NULL, job_title VARCHAR(150), "
                    "status VARCHAR(30) NOT NULL, notes TEXT, created_at DATETIME)"
                )
            )
            connection.execute(
                text(
                    "INSERT INTO companies (id, company_name) VALUES "
                    "('company-1', 'Northstar Data Works')"
                )
            )
            connection.execute(
                text(
                    "INSERT INTO leads (id, first_name, last_name, email, "
                    "company_name, status) VALUES "
                    "('legacy-1', 'Ari', 'Example', 'ari@example.com', "
                    "'Northstar Data Works', 'NEW'), "
                    "('legacy-2', 'Ren', 'Sample', 'ren@example.com', "
                    "'Northstar Data Works', 'QUALIFIED')"
                )
            )
            connection.execute(
                text(
                    "CREATE TABLE ai_artifacts ("
                    "id VARCHAR(36) PRIMARY KEY, lead_id VARCHAR(36), "
                    "artifact_type VARCHAR(40) NOT NULL, input_data JSON NOT NULL, "
                    "output_data JSON NOT NULL, created_at DATETIME NOT NULL)"
                )
            )

        migrate_additive_columns(engine)
        migrate_additive_columns(engine)

        lead_columns = {column["name"] for column in inspect(engine).get_columns("leads")}
        artifact_columns = {
            column["name"] for column in inspect(engine).get_columns("ai_artifacts")
        }
        self.assertIn("company_id", lead_columns)
        self.assertIn("phone", lead_columns)
        self.assertIn("deal_value", lead_columns)
        self.assertIn("first_response_at", lead_columns)
        self.assertIn("converted_at", lead_columns)
        company_columns = {
            column["name"] for column in inspect(engine).get_columns("companies")
        }
        self.assertTrue(
            {
                "contact_person",
                "email",
                "phone",
                "employee_count",
                "technologies",
                "status",
            }.issubset(company_columns)
        )
        self.assertIn("company_id", artifact_columns)
        with Session(engine) as db:
            leads = db.query(Lead).order_by(Lead.id).all()
            companies = db.query(Company).all()
            self.assertEqual(len(leads), 2)
            self.assertEqual(len(companies), 1)
            self.assertEqual(companies[0].id, "company-1")
            self.assertTrue(all(lead.company_id for lead in leads))
            self.assertTrue(all(lead.deal_value is None for lead in leads))
            self.assertTrue(all(lead.first_response_at is None for lead in leads))
            self.assertTrue(all(lead.converted_at is None for lead in leads))
            self.assertEqual({lead.company.company_name for lead in leads}, {"Northstar Data Works"})
        engine.dispose()


if __name__ == "__main__":
    unittest.main()
