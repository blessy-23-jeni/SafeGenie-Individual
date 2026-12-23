import io
import json
import unittest

from openpyxl import Workbook
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.models.lead import Lead
from app.services.lead_import import (
    LeadImportError,
    inspect_lead_dataset,
    parse_column_mapping,
    parse_lead_dataset,
)


class LeadImportTests(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Lead.__table__.create(self.engine)
        self.session = Session(self.engine)
        self.session.add(
            Lead(
                id="existing-lead",
                first_name="Existing",
                last_name="Lead",
                email="existing@example.com",
                company_name="Existing Company",
                status="NEW",
            )
        )
        self.session.commit()

    def tearDown(self) -> None:
        self.session.close()
        self.engine.dispose()

    def test_csv_preview_validates_rows_and_detects_existing_and_in_file_duplicates(self) -> None:
        csv_content = (
            "First Name,Last Name,Email,Company,Job Title,Status,Notes\n"
            "Ari,Existing,existing@example.com,Existing Co,Director,NEW,\n"
            "Sam,Valid,sam@example.com,Valid Co,VP,QUALIFIED,Asked for details\n"
            "Sam,Duplicate,SAM@EXAMPLE.COM,Other Co,,, \n"
            "Lee,Invalid,not-an-email,Invalid Co,,,\n"
        ).encode("utf-8")

        dataset = parse_lead_dataset("leads.csv", csv_content)
        mapping = parse_column_mapping("", dataset.columns)
        result = inspect_lead_dataset(self.session, dataset, mapping)

        self.assertEqual(result["total_rows"], 4)
        self.assertEqual(result["valid_count"], 1)
        self.assertEqual(result["failed_count"], 1)
        self.assertEqual(result["duplicate_count"], 2)
        self.assertEqual(
            {issue["kind"] for issue in result["issues"]},
            {"invalid", "duplicate"},
        )
        self.assertTrue(
            any("valid email address" in reason.lower()
                for issue in result["issues"]
                for reason in issue["reasons"])
        )

    def test_xlsx_formula_rows_are_rejected_without_hiding_valid_records(self) -> None:
        workbook = Workbook()
        sheet = workbook.active
        sheet.append(["First Name", "Last Name", "Email", "Company", "Notes"])
        sheet.append(["Taylor", "Valid", "taylor@example.com", "Example Co", "Prospect"])
        sheet.append(["Taylor", "Formula", "formula@example.com", "Example Co", "=1+1"])
        output = io.BytesIO()
        workbook.save(output)

        dataset = parse_lead_dataset("leads.xlsx", output.getvalue())
        result = inspect_lead_dataset(
            self.session,
            dataset,
            parse_column_mapping("", dataset.columns),
        )

        self.assertEqual(dataset.sheet_name, "Sheet")
        self.assertEqual(result["valid_count"], 1)
        self.assertEqual(result["failed_count"], 1)
        self.assertIn("Formula cells are not allowed.", result["issues"][0]["reasons"])

    def test_mapping_rejects_unknown_source_columns_and_unsupported_files(self) -> None:
        dataset = parse_lead_dataset(
            "leads.csv",
            b"First,Last,Email,Company\nA,B,a@example.com,Co\n",
        )

        with self.assertRaisesRegex(LeadImportError, "not in the uploaded file"):
            parse_column_mapping(
                '{"first_name":"Missing"}',
                dataset.columns,
            )
        with self.assertRaisesRegex(LeadImportError, "Only CSV and .xlsx"):
            parse_lead_dataset("leads.xls", b"not an Excel file")
        with self.assertRaisesRegex(LeadImportError, "not a valid .xlsx"):
            parse_lead_dataset("leads.xlsx", b"not an Excel file")

    def test_explicit_column_mapping_validates_custom_headers(self) -> None:
        dataset = parse_lead_dataset(
            "custom.csv",
            b"Given,Family,Work Email,Organization\n"
            b"Alex,Mapper,alex@example.com,Mapping Co\n",
        )
        mapping = parse_column_mapping(
            json.dumps(
                {
                    "first_name": "Given",
                    "last_name": "Family",
                    "email": "Work Email",
                    "company_name": "Organization",
                }
            ),
            dataset.columns,
        )

        result = inspect_lead_dataset(self.session, dataset, mapping)

        self.assertEqual(result["valid_count"], 1)
        self.assertEqual(result["failed_count"], 0)
        lead_row, lead = result["valid_records"][0]
        self.assertEqual(lead_row.row_number, 2)
        self.assertEqual(lead.first_name, "Alex")


if __name__ == "__main__":
    unittest.main()
