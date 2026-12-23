import csv
import io
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from openpyxl import Workbook
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.security import get_current_user
from app.database.connection import Base, get_db
from app.models.sales_dataset import UploadedSalesDataset  # noqa: F401
from app.models.user import User
from app.routers.sales import router as sales_router
from app.schemas.sales import SalesPredictionRequest
from app.services.sales_analytics import (
    SalesDatasetError,
    build_sales_dashboard,
    generate_sales_prediction,
    parse_uploaded_file,
)

SAMPLE_CSV_PATH = (
    Path(__file__).resolve().parents[1] / "datasets" / "sales_transactions_dataset.csv"
)


class SalesDashboardUploadAndPredictionTests(unittest.TestCase):
    def setUp(self) -> None:
        env_patcher = patch.dict(os.environ, {"HUBSPOT_ACCESS_TOKEN": ""})
        env_patcher.start()
        self.addCleanup(env_patcher.stop)

        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.app = FastAPI()
        self.app.include_router(sales_router)

        def override_get_db():
            with Session(self.engine) as db:
                yield db

        self.app.dependency_overrides[get_db] = override_get_db
        self.app.dependency_overrides[get_current_user] = lambda: User(
            id="test-user",
            full_name="Test User",
            email="test@example.com",
            password_hash="scrypt$unused",
            is_active=True,
        )
        self.client = TestClient(self.app)

    def tearDown(self) -> None:
        self.client.close()
        self.engine.dispose()

    def test_initial_state_has_no_auto_loaded_dataset(self) -> None:
        dash = self.client.get("/api/sales/dashboard")
        self.assertEqual(dash.status_code, 200, dash.text)
        body = dash.json()
        self.assertFalse(body["uploaded"])
        self.assertEqual(body["total_sales"], 0)
        self.assertIsNone(body["total_revenue"])
        self.assertEqual(body["time_series"], [])

        pred = self.client.post("/api/sales/predict", json={"horizon_months": 6})
        self.assertEqual(pred.status_code, 200, pred.text)
        pred_body = pred.json()
        self.assertFalse(pred_body["uploaded"])
        self.assertFalse(pred_body["supported"])
        self.assertIn("Upload", pred_body["limitation_reason"] or "")

    def test_csv_preview_upload_filters_charts_prediction_and_remove(self) -> None:
        csv_bytes = SAMPLE_CSV_PATH.read_bytes()
        raw_rows = list(csv.DictReader(io.StringIO(csv_bytes.decode("utf-8"))))
        expected_revenue = round(sum(float(r["revenue"]) for r in raw_rows), 2)
        expected_profit = round(sum(float(r["profit"]) for r in raw_rows), 2)

        preview = self.client.post(
            "/api/sales/upload/preview",
            files={"file": ("sales.csv", csv_bytes, "text/csv")},
        )
        self.assertEqual(preview.status_code, 200, preview.text)
        prev_json = preview.json()
        self.assertEqual(prev_json["file_format"], "CSV")
        self.assertEqual(prev_json["valid_rows"], len(raw_rows))
        self.assertTrue(prev_json["capabilities"]["profit_available"])
        self.assertTrue(prev_json["capabilities"]["category_available"])

        uploaded = self.client.post(
            "/api/sales/upload",
            files={"file": ("sales.csv", csv_bytes, "text/csv")},
        )
        self.assertEqual(uploaded.status_code, 200, uploaded.text)
        up_json = uploaded.json()
        self.assertTrue(up_json["uploaded"])
        self.assertEqual(up_json["total_sales"], len(raw_rows))
        self.assertAlmostEqual(up_json["total_revenue"], expected_revenue, places=2)
        self.assertAlmostEqual(up_json["total_profit"], expected_profit, places=2)
        self.assertGreater(len(up_json["scatter_points"]), 0)
        self.assertIsNotNone(up_json["heatmap"])

        # Filter by date range and region
        filtered = self.client.get(
            "/api/sales/dashboard",
            params={
                "start_date": "2026-01-01",
                "end_date": "2026-06-30",
                "region": "North America",
            },
        )
        self.assertEqual(filtered.status_code, 200, filtered.text)
        filt_json = filtered.json()
        self.assertLess(filt_json["total_sales"], up_json["total_sales"])
        self.assertGreater(filt_json["total_sales"], 0)

        # ML prediction uses uploaded dataset
        pred = self.client.post("/api/sales/predict", json={"horizon_months": 6})
        self.assertEqual(pred.status_code, 200, pred.text)
        pred_json = pred.json()
        self.assertTrue(pred_json["uploaded"])
        self.assertTrue(pred_json["supported"])
        self.assertEqual(len(pred_json["forecasts"]), 6)
        eval_map = {e["target"]: e for e in pred_json["evaluation"]}
        self.assertLess(eval_map["revenue"]["mae"], eval_map["revenue"]["baseline_mae"])

        # Remove uploaded dataset returns dashboard to empty state
        removed = self.client.delete("/api/sales/uploaded")
        self.assertEqual(removed.status_code, 200)
        self.assertTrue(removed.json()["removed"])

        after = self.client.get("/api/sales/dashboard").json()
        self.assertFalse(after["uploaded"])

    def test_xlsx_upload_with_aliases_and_missing_optional_columns(self) -> None:
        wb = Workbook()
        ws = wb.active
        ws.title = "SalesQ1"
        ws.append(["Order Date", "Item", "Sales Amount"])
        ws.append(["2026-01-04", "CRM Suite", "1200"])
        ws.append(["2026-01-10", "Analytics Pro", "900"])
        ws.append(["2026-01-15", "CRM Suite", "1800"])

        buf = io.BytesIO()
        wb.save(buf)
        xlsx_bytes = buf.getvalue()

        upload_resp = self.client.post(
            "/api/sales/upload",
            files={
                "file": (
                    "q1_sales.xlsx",
                    xlsx_bytes,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
            },
        )
        self.assertEqual(upload_resp.status_code, 200, upload_resp.text)
        body = upload_resp.json()
        self.assertTrue(body["uploaded"])
        self.assertEqual(body["total_sales"], 3)
        self.assertEqual(body["total_revenue"], 3900.0)
        self.assertEqual(body["granularity"], "daily")
        self.assertFalse(body["profit_available"])
        self.assertIsNone(body["total_profit"])
        self.assertFalse(body["capabilities"]["units_available"])
        self.assertIsNone(body["total_units_sold"])
        self.assertFalse(body["capabilities"]["category_available"])
        self.assertFalse(body["capabilities"]["salesperson_available"])
        self.assertEqual(body["scatter_points"], [])
        self.assertIsNone(body["heatmap"])

    def test_rejects_invalid_format_and_missing_required_columns(self) -> None:
        bad_ext = self.client.post(
            "/api/sales/upload/preview",
            files={"file": ("notes.txt", b"hello", "text/plain")},
        )
        self.assertEqual(bad_ext.status_code, 400)
        self.assertIn("Unsupported file format", bad_ext.json()["detail"])

        missing_cols = self.client.post(
            "/api/sales/upload/preview",
            files={"file": ("bad.csv", b"foo,bar\n1,2\n", "text/csv")},
        )
        self.assertEqual(missing_cols.status_code, 400)
        self.assertIn("missing required sales fields", missing_cols.json()["detail"])

        with self.assertRaises(SalesDatasetError):
            parse_uploaded_file("empty.csv", b"")

    def test_direct_service_helper_with_path_argument(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            p = Path(tmp_dir) / "mini.csv"
            p.write_text(
                "sale_date,product_name,units_sold,revenue,cost\n"
                "2026-01-01,CRM,2,2000,700\n",
                encoding="utf-8",
            )
            dash = build_sales_dashboard(dataset_path=p)
            self.assertEqual(dash.total_profit, 1300.0)
            pred = generate_sales_prediction(
                SalesPredictionRequest(horizon_months=3),
                dataset_path=p,
            )
            self.assertFalse(pred.supported)
