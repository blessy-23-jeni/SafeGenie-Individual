"""Dataset upload parsing (.csv/.xlsx/.xls), preprocessing, analytics, and Ridge forecasting."""

from __future__ import annotations

import csv
import io
import math
import os
import re
import zipfile
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from xml.etree.ElementTree import ParseError

from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException
from sqlalchemy.orm import Session

from app.models.sales_dataset import UploadedSalesDataset
from app.schemas.sales import (
    CategorySalesMetric,
    ForecastPoint,
    HeatmapCell,
    HistoricalEvaluationPoint,
    ModelFeatureImportance,
    ProductSalesMetric,
    RegionSalesMetric,
    SalesDashboardResponse,
    SalesDatasetCapabilities,
    SalesDateBounds,
    SalesFilterOptions,
    SalesHeatmapData,
    SalesPerformanceSummary,
    SalesPredictionRequest,
    SalesPredictionResponse,
    SalesTimeSeriesPoint,
    SalesUploadPreviewResponse,
    SalespersonPerformanceMetric,
    ScatterPlotPoint,
    TargetEvaluationMetrics,
)

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_UNCOMPRESSED_XLSX_BYTES = 25 * 1024 * 1024
MAX_ROWS = 10_000
MAX_COLUMNS = 200
SAMPLE_PREVIEW_ROWS = 8
MAX_SCATTER_POINTS = 240
MIN_MONTHS_FOR_PREDICTION = 6

ALGORITHM_NAME = "Ridge Time-Series Regression (L2-Regularized OLS)"
ALGORITHM_RATIONALE = (
    "Ridge linear regression with time trend, annual Fourier seasonality (sin/cos), "
    "previous-month lag, and 3-month rolling mean extrapolates multi-month sales and "
    "revenue trends reliably on monthly series while L2 regularization guards against "
    "overfitting small historical sample sizes."
)

FEATURE_NAMES = (
    "time_index",
    "season_sin",
    "season_cos",
    "lag_1",
    "rolling_3",
)

MONTH_ABBR = (
    "",
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
)

HEADER_ALIASES: dict[str, set[str]] = {
    "transaction_id": {
        "transactionid",
        "txid",
        "orderid",
        "dealid",
        "id",
        "invoiceno",
        "invoicenumber",
        "saleid",
    },
    "sale_date": {
        "saledate",
        "date",
        "orderdate",
        "transactiondate",
        "dealdate",
        "closedate",
        "invoicedate",
        "createdat",
    },
    "product_name": {
        "productname",
        "product",
        "item",
        "itemname",
        "sku",
        "servicename",
        "plan",
    },
    "product_category": {
        "productcategory",
        "category",
        "segment",
        "productline",
        "line",
        "department",
    },
    "salesperson": {
        "salesperson",
        "rep",
        "salesrep",
        "salesrepresentative",
        "owner",
        "accountexecutive",
        "seller",
        "agent",
    },
    "region": {
        "region",
        "territory",
        "area",
        "country",
        "market",
        "location",
    },
    "units_sold": {
        "unitssold",
        "units",
        "quantity",
        "qty",
        "volume",
        "itemssold",
        "count",
    },
    "unit_price": {
        "unitprice",
        "price",
        "sellingprice",
        "rate",
    },
    "unit_cost": {
        "unitcost",
        "costperunit",
    },
    "revenue": {
        "revenue",
        "sales",
        "totalsales",
        "totalrevenue",
        "amount",
        "salesamount",
        "grosssales",
        "total",
        "priceamount",
    },
    "cost": {
        "cost",
        "totalcost",
        "cogs",
        "expense",
        "costofgoods",
    },
    "profit": {
        "profit",
        "grossprofit",
        "netprofit",
        "marginamount",
    },
}


class SalesDatasetError(ValueError):
    """Raised when an uploaded sales dataset cannot be parsed or lacks required fields."""


@dataclass(frozen=True)
class RawParsedTable:
    filename: str
    file_format: str
    sheet_name: str | None
    columns: list[str]
    rows: list[dict[str, str]]
    ignored_blank_rows: int


@dataclass(frozen=True)
class SalesRecord:
    transaction_id: str
    sale_date: date
    product_name: str | None
    product_category: str | None
    salesperson: str | None
    region: str | None
    units_sold: int | None
    unit_price: float | None
    revenue: float
    cost: float | None
    profit: float | None


@dataclass(frozen=True)
class ProcessedSalesDataset:
    dataset_name: str
    file_format: str
    sheet_name: str | None
    columns: tuple[str, ...]
    detected_fields: dict[str, str]
    total_records: int
    skipped_records: int
    capabilities: SalesDatasetCapabilities
    records: tuple[SalesRecord, ...]
    sample_rows: list[dict[str, str]]
    warnings: list[str]
    filters: SalesFilterOptions
    date_bounds: SalesDateBounds


@dataclass(frozen=True)
class _RidgeModel:
    intercept: float
    weights: tuple[float, ...]
    means: tuple[float, ...]
    stds: tuple[float, ...]
    residual_std: float


def _normalize_header(header: str) -> str:
    return re.sub(r"[^a-z0-9]", "", header.strip().casefold())


def _safe_filename(filename: str) -> str:
    return os.path.basename((filename or "dataset").replace("\\", "/"))


def _cell_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return str(value).strip()


def _parse_float(raw: str | None) -> float | None:
    if raw is None:
        return None
    cleaned = raw.strip().replace(",", "").replace("$", "")
    if not cleaned:
        return None
    try:
        value = float(cleaned)
    except ValueError:
        return None
    if not math.isfinite(value):
        return None
    return value


def _parse_int(raw: str | None) -> int | None:
    parsed = _parse_float(raw)
    if parsed is None:
        return None
    rounded = int(round(parsed))
    if abs(parsed - rounded) > 1e-6:
        return None
    return rounded


def _parse_date(raw: str | None) -> date | None:
    if raw is None:
        return None
    text = raw.strip()
    if not text:
        return None
    if "T" in text:
        try:
            return datetime.fromisoformat(text.replace("Z", "+00:00")).date()
        except ValueError:
            pass
    for fmt in (
        "%Y-%m-%d",
        "%Y/%m/%d",
        "%d/%m/%Y",
        "%m/%d/%Y",
        "%d-%m-%Y",
        "%m-%d-%Y",
        "%Y-%m-%d %H:%M:%S",
    ):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _validate_headers(raw_headers: list[Any]) -> list[str]:
    if not raw_headers:
        raise SalesDatasetError("The uploaded file does not contain a header row.")
    trimmed = [_cell_text(value) for value in raw_headers]
    while trimmed and not trimmed[-1]:
        trimmed.pop()
    if not trimmed:
        raise SalesDatasetError("The uploaded file does not contain column headers.")
    if len(trimmed) > MAX_COLUMNS:
        raise SalesDatasetError(f"Files may contain at most {MAX_COLUMNS} columns.")
    if any(not header for header in trimmed):
        raise SalesDatasetError("Every source column must have a non-empty header.")
    normalized = [header.casefold() for header in trimmed]
    if len(set(normalized)) != len(normalized):
        raise SalesDatasetError("Column headers must be unique (case-insensitive).")
    return trimmed


def _parse_csv_bytes(filename: str, content: bytes) -> RawParsedTable:
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise SalesDatasetError("CSV files must use UTF-8 encoding.") from error

    try:
        reader = csv.reader(io.StringIO(text, newline=""))
        raw_headers = next(reader, None)
        columns = _validate_headers(raw_headers or [])
        rows: list[dict[str, str]] = []
        ignored_blank = 0

        for row_idx, values in enumerate(reader, start=2):
            if row_idx - 1 > MAX_ROWS:
                raise SalesDatasetError(f"Files may contain at most {MAX_ROWS} data rows.")
            if not any(v.strip() for v in values):
                ignored_blank += 1
                continue
            padded = [v.strip() for v in (values + [""] * len(columns))[: len(columns)]]
            rows.append(dict(zip(columns, padded)))

        return RawParsedTable(
            filename=_safe_filename(filename),
            file_format="CSV",
            sheet_name=None,
            columns=columns,
            rows=rows,
            ignored_blank_rows=ignored_blank,
        )
    except csv.Error as error:
        raise SalesDatasetError("The CSV file could not be parsed cleanly.") from error


def _parse_xlsx_bytes(filename: str, content: bytes) -> RawParsedTable:
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            entries = archive.infolist()
            if len(entries) > 1_000:
                raise SalesDatasetError("The Excel workbook contains too many internal files.")
            if sum(entry.file_size for entry in entries) > MAX_UNCOMPRESSED_XLSX_BYTES:
                raise SalesDatasetError("The expanded Excel workbook exceeds the size limit.")
            names = set(archive.namelist())
            if "[Content_Types].xml" not in names or "xl/workbook.xml" not in names:
                raise SalesDatasetError("The uploaded file is not a valid .xlsx workbook.")

        workbook = load_workbook(
            io.BytesIO(content),
            read_only=True,
            data_only=True,
            keep_links=False,
        )
        try:
            if not workbook.worksheets:
                raise SalesDatasetError("The Excel workbook does not contain a worksheet.")
            worksheet = workbook.worksheets[0]
            row_iterator = worksheet.iter_rows()
            header_cells = next(row_iterator, None)
            if header_cells is None:
                raise SalesDatasetError("The Excel worksheet is empty.")
            columns = _validate_headers([cell.value for cell in header_cells])
            rows: list[dict[str, str]] = []
            ignored_blank = 0

            for row_idx, cells in enumerate(row_iterator, start=2):
                if row_idx - 1 > MAX_ROWS:
                    raise SalesDatasetError(f"Files may contain at most {MAX_ROWS} data rows.")
                raw_vals = [_cell_text(cell.value) for cell in cells[: len(columns)]]
                if not any(raw_vals):
                    ignored_blank += 1
                    continue
                padded = (raw_vals + [""] * len(columns))[: len(columns)]
                rows.append(dict(zip(columns, padded)))

            return RawParsedTable(
                filename=_safe_filename(filename),
                file_format="XLSX",
                sheet_name=worksheet.title,
                columns=columns,
                rows=rows,
                ignored_blank_rows=ignored_blank,
            )
        finally:
            workbook.close()
    except SalesDatasetError:
        raise
    except (
        InvalidFileException,
        KeyError,
        OSError,
        RuntimeError,
        ValueError,
        zipfile.BadZipFile,
        ParseError,
    ) as error:
        raise SalesDatasetError("The .xlsx file could not be read.") from error


def _parse_xls_bytes(filename: str, content: bytes) -> RawParsedTable:
    try:
        import xlrd
    except ImportError as error:
        raise SalesDatasetError(
            "Legacy .xls parsing requires the 'xlrd' package. Install backend dependencies or upload .xlsx/.csv."
        ) from error
    try:
        workbook = xlrd.open_workbook(file_contents=content)
        if workbook.nsheets == 0:
            raise SalesDatasetError("The .xls workbook does not contain any sheets.")
        sheet = workbook.sheet_by_index(0)
        if sheet.nrows == 0:
            raise SalesDatasetError("The .xls worksheet is empty.")

        raw_headers = [sheet.cell_value(0, c) for c in range(sheet.ncols)]
        columns = _validate_headers(raw_headers)
        rows: list[dict[str, str]] = []
        ignored_blank = 0

        for r_idx in range(1, sheet.nrows):
            if r_idx > MAX_ROWS:
                raise SalesDatasetError(f"Files may contain at most {MAX_ROWS} data rows.")
            row_vals: list[str] = []
            for c_idx in range(len(columns)):
                if c_idx >= sheet.ncols:
                    row_vals.append("")
                    continue
                cell_type = sheet.cell_type(r_idx, c_idx)
                cell_val = sheet.cell_value(r_idx, c_idx)
                if cell_type == xlrd.XL_CELL_DATE:
                    dt_tuple = xlrd.xldate_as_tuple(cell_val, workbook.datemode)
                    row_vals.append(date(dt_tuple[0], dt_tuple[1], dt_tuple[2]).isoformat())
                elif cell_type == xlrd.XL_CELL_NUMBER and float(cell_val).is_integer():
                    row_vals.append(str(int(cell_val)))
                else:
                    row_vals.append(_cell_text(cell_val))

            if not any(row_vals):
                ignored_blank += 1
                continue
            rows.append(dict(zip(columns, row_vals)))

        return RawParsedTable(
            filename=_safe_filename(filename),
            file_format="XLS",
            sheet_name=sheet.name,
            columns=columns,
            rows=rows,
            ignored_blank_rows=ignored_blank,
        )
    except SalesDatasetError:
        raise
    except Exception as error:
        raise SalesDatasetError(
            "The .xls file could not be parsed. Please upload a valid .xls, .xlsx, or .csv file."
        ) from error


def parse_uploaded_file(filename: str, content: bytes) -> RawParsedTable:
    """Validate extension & size and parse .csv, .xlsx, or .xls content."""
    safe_name = _safe_filename(filename)
    if not content:
        raise SalesDatasetError("The uploaded file is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise SalesDatasetError("Files may not exceed 10 MB.")

    ext = Path(safe_name).suffix.lower()
    if ext == ".csv":
        return _parse_csv_bytes(safe_name, content)
    if ext == ".xlsx":
        return _parse_xlsx_bytes(safe_name, content)
    if ext == ".xls":
        return _parse_xls_bytes(safe_name, content)
    raise SalesDatasetError(
        "Unsupported file format. Please upload a .csv, .xlsx, or .xls file."
    )


def _detect_field_mapping(columns: list[str]) -> dict[str, str]:
    mapping: dict[str, str] = {}
    used_cols: set[str] = set()
    normalized_cols = [(col, _normalize_header(col)) for col in columns]

    # Exact canonical name matches first, then alias matches
    for canonical, aliases in HEADER_ALIASES.items():
        for col, norm in normalized_cols:
            if col not in used_cols and norm == _normalize_header(canonical):
                mapping[canonical] = col
                used_cols.add(col)
                break
        if canonical in mapping:
            continue
        for col, norm in normalized_cols:
            if col not in used_cols and norm in aliases:
                mapping[canonical] = col
                used_cols.add(col)
                break
    return mapping


def _process_raw_table(table: RawParsedTable) -> ProcessedSalesDataset:
    detected = _detect_field_mapping(table.columns)

    missing_reasons: list[str] = []
    if "sale_date" not in detected:
        missing_reasons.append("a date column (e.g. sale_date, order_date, date)")
    has_rev_col = "revenue" in detected
    has_price_units = "unit_price" in detected and "units_sold" in detected
    if not (has_rev_col or has_price_units):
        missing_reasons.append(
            "a revenue/amount column (e.g. revenue, sales, amount) or both unit_price and units_sold"
        )
    if missing_reasons:
        raise SalesDatasetError(
            "Uploaded dataset is missing required sales fields: "
            + "; ".join(missing_reasons)
            + "."
        )

    date_col = detected["sale_date"]
    tx_col = detected.get("transaction_id")
    prod_col = detected.get("product_name")
    cat_col = detected.get("product_category")
    rep_col = detected.get("salesperson")
    reg_col = detected.get("region")
    units_col = detected.get("units_sold")
    price_col = detected.get("unit_price")
    rev_col = detected.get("revenue")
    cost_col = detected.get("cost")
    unit_cost_col = detected.get("unit_cost")
    profit_col = detected.get("profit")

    has_cost_info = any(col is not None for col in (cost_col, unit_cost_col, profit_col))

    records: list[SalesRecord] = []
    seen_ids: set[str] = set()
    total_records = len(table.rows)
    skipped_records = 0

    for idx, row in enumerate(table.rows, start=1):
        sale_dt = _parse_date(row.get(date_col))
        if sale_dt is None:
            skipped_records += 1
            continue

        tx_id = (row.get(tx_col) or "").strip() if tx_col else ""
        if not tx_id:
            tx_id = f"ROW-{idx}"
        elif tx_id in seen_ids:
            skipped_records += 1
            continue
        seen_ids.add(tx_id)

        units = _parse_int(row.get(units_col)) if units_col else None
        if units_col and (units is None or units <= 0):
            skipped_records += 1
            continue

        unit_price = _parse_float(row.get(price_col)) if price_col else None
        revenue = _parse_float(row.get(rev_col)) if rev_col else None
        if revenue is None and unit_price is not None and units is not None:
            revenue = round(units * unit_price, 2)
        elif unit_price is None and revenue is not None and units is not None and units > 0:
            unit_price = round(revenue / units, 2)

        if revenue is None or revenue < 0 or (unit_price is not None and unit_price < 0):
            skipped_records += 1
            continue

        cost_val: float | None = None
        profit_val: float | None = None
        if has_cost_info:
            parsed_cost = _parse_float(row.get(cost_col)) if cost_col else None
            parsed_unit_cost = _parse_float(row.get(unit_cost_col)) if unit_cost_col else None
            parsed_profit = _parse_float(row.get(profit_col)) if profit_col else None
            if parsed_cost is not None:
                cost_val = round(parsed_cost, 2)
            elif parsed_unit_cost is not None and units is not None:
                cost_val = round(units * parsed_unit_cost, 2)
            elif parsed_profit is not None:
                cost_val = round(revenue - parsed_profit, 2)

            if cost_val is not None:
                profit_val = round(revenue - cost_val, 2)

        prod_val = (row.get(prod_col) or "").strip() if prod_col else ""
        cat_val = (row.get(cat_col) or "").strip() if cat_col else ""
        rep_val = (row.get(rep_col) or "").strip() if rep_col else ""
        reg_val = (row.get(reg_col) or "").strip() if reg_col else ""

        records.append(
            SalesRecord(
                transaction_id=tx_id,
                sale_date=sale_dt,
                product_name=prod_val or None,
                product_category=cat_val or None,
                salesperson=rep_val or None,
                region=reg_val or None,
                units_sold=units,
                unit_price=unit_price,
                revenue=round(revenue, 2),
                cost=cost_val,
                profit=profit_val,
            )
        )

    if not records:
        raise SalesDatasetError(
            "No valid sales records remained after parsing dates and numeric revenue/units."
        )

    records.sort(key=lambda item: (item.sale_date, item.transaction_id))

    units_available = units_col is not None and all(r.units_sold is not None for r in records)
    profit_available = has_cost_info and all(r.profit is not None for r in records)
    product_values = sorted({r.product_name for r in records if r.product_name})
    category_values = sorted({r.product_category for r in records if r.product_category})
    salesperson_values = sorted({r.salesperson for r in records if r.salesperson})
    region_values = sorted({r.region for r in records if r.region})

    capabilities = SalesDatasetCapabilities(
        units_available=units_available,
        revenue_available=True,
        profit_available=profit_available,
        product_available=bool(product_values),
        category_available=bool(category_values),
        salesperson_available=bool(salesperson_values),
        region_available=bool(region_values),
    )

    warnings: list[str] = []
    if skipped_records > 0:
        warnings.append(
            f"{skipped_records} row(s) skipped due to invalid dates, duplicate IDs, or non-numeric values."
        )
    if not profit_available:
        warnings.append(
            "No complete cost or profit column detected; Total Profit and Profit Scatter Plot will stay hidden."
        )
    if not capabilities.category_available:
        warnings.append(
            "No category column detected; Category Donut Chart and Month × Category Heatmap will stay hidden."
        )
    if not capabilities.salesperson_available:
        warnings.append(
            "No salesperson column detected; Salesperson Horizontal Bar Chart will stay hidden."
        )

    return ProcessedSalesDataset(
        dataset_name=table.filename,
        file_format=table.file_format,
        sheet_name=table.sheet_name,
        columns=tuple(table.columns),
        detected_fields=detected,
        total_records=total_records,
        skipped_records=skipped_records,
        capabilities=capabilities,
        records=tuple(records),
        sample_rows=table.rows[:SAMPLE_PREVIEW_ROWS],
        warnings=warnings,
        filters=SalesFilterOptions(
            products=product_values,
            categories=category_values,
            salespeople=salesperson_values,
            regions=region_values,
        ),
        date_bounds=SalesDateBounds(
            min_date=records[0].sale_date.isoformat(),
            max_date=records[-1].sale_date.isoformat(),
        ),
    )


def preview_uploaded_sales_file(
    filename: str,
    content: bytes,
) -> SalesUploadPreviewResponse:
    """Parse and validate an uploaded CSV/Excel file without persisting it."""
    raw = parse_uploaded_file(filename, content)
    processed = _process_raw_table(raw)
    return SalesUploadPreviewResponse(
        filename=processed.dataset_name,
        file_format=processed.file_format,
        sheet_name=processed.sheet_name,
        columns=list(processed.columns),
        detected_fields=processed.detected_fields,
        capabilities=processed.capabilities,
        total_rows=processed.total_records,
        valid_rows=len(processed.records),
        skipped_rows=processed.skipped_records,
        date_bounds=processed.date_bounds,
        sample_rows=processed.sample_rows,
        warnings=processed.warnings,
    )


def save_uploaded_sales_file(
    db: Session,
    filename: str,
    content: bytes,
    *,
    user_id: str | None = None,
) -> SalesDashboardResponse:
    """Parse, validate, persist the uploaded dataset in PostgreSQL, and compute analytics."""
    raw = parse_uploaded_file(filename, content)
    processed = _process_raw_table(raw)

    user_filter = (
        UploadedSalesDataset.user_id == user_id
        if user_id is not None
        else UploadedSalesDataset.user_id.is_(None)
    )
    db.query(UploadedSalesDataset).filter(user_filter).delete(synchronize_session=False)
    stored = UploadedSalesDataset(
        user_id=user_id,
        filename=processed.dataset_name,
        sheet_name=processed.sheet_name,
        columns=list(processed.columns),
        rows=raw.rows,
    )
    db.add(stored)
    db.commit()
    db.refresh(stored)

    return _build_dashboard_from_processed(
        processed,
        dataset_id=stored.id,
        uploaded_at=stored.uploaded_at.isoformat(),
    )


def delete_uploaded_sales_dataset(
    db: Session,
    *,
    user_id: str | None = None,
) -> bool:
    """Delete any persisted uploaded sales dataset for the specified user."""
    user_filter = (
        UploadedSalesDataset.user_id == user_id
        if user_id is not None
        else UploadedSalesDataset.user_id.is_(None)
    )
    deleted = (
        db.query(UploadedSalesDataset)
        .filter(user_filter)
        .delete(synchronize_session=False)
    )
    db.commit()
    return deleted > 0


def _load_active_processed_dataset(
    db: Session | None = None,
    dataset_path: Path | None = None,
    *,
    user_id: str | None = None,
) -> tuple[ProcessedSalesDataset | None, str | None, str | None]:
    if dataset_path is not None:
        content = dataset_path.read_bytes()
        raw = parse_uploaded_file(dataset_path.name, content)
        return _process_raw_table(raw), None, None

    if db is None:
        return None, None, None

    user_filter = (
        UploadedSalesDataset.user_id == user_id
        if user_id is not None
        else UploadedSalesDataset.user_id.is_(None)
    )
    stored = (
        db.query(UploadedSalesDataset)
        .filter(user_filter)
        .order_by(UploadedSalesDataset.uploaded_at.desc())
        .first()
    )
    if stored is None:
        return None, None, None

    raw = RawParsedTable(
        filename=stored.filename,
        file_format=Path(stored.filename).suffix.lstrip(".").upper() or "CSV",
        sheet_name=stored.sheet_name,
        columns=list(stored.columns),
        rows=[
            {str(k): _cell_text(v) for k, v in row.items()}
            for row in (stored.rows or [])
            if isinstance(row, dict)
        ],
        ignored_blank_rows=0,
    )
    return _process_raw_table(raw), stored.id, stored.uploaded_at.isoformat()


def _month_label(year: int, month: int) -> str:
    return f"{MONTH_ABBR[month]} {year}"


def _next_month(year: int, month: int) -> tuple[int, int]:
    if month == 12:
        return year + 1, 1
    return year, month + 1


def _month_sequence(start: date, end: date) -> list[tuple[int, int]]:
    months: list[tuple[int, int]] = []
    cur_year, cur_month = start.year, start.month
    while (cur_year, cur_month) <= (end.year, end.month):
        months.append((cur_year, cur_month))
        cur_year, cur_month = _next_month(cur_year, cur_month)
    return months


def _day_sequence(start: date, end: date) -> list[date]:
    days: list[date] = []
    cur = start
    while cur <= end:
        days.append(cur)
        cur += timedelta(days=1)
    return days


def _pct_change(current: float, previous: float) -> float | None:
    if previous == 0:
        return None
    return round(((current - previous) / abs(previous)) * 100.0, 1)


def _filter_records(
    records: tuple[SalesRecord, ...],
    *,
    start_date: str | None = None,
    end_date: str | None = None,
    product_name: str | None = None,
    product_category: str | None = None,
    salesperson: str | None = None,
    region: str | None = None,
) -> list[SalesRecord]:
    start_dt = _parse_date(start_date) if start_date else None
    end_dt = _parse_date(end_date) if end_date else None
    prod_norm = product_name.strip().casefold() if product_name and product_name.strip() else None
    cat_norm = (
        product_category.strip().casefold()
        if product_category and product_category.strip()
        else None
    )
    rep_norm = salesperson.strip().casefold() if salesperson and salesperson.strip() else None
    reg_norm = region.strip().casefold() if region and region.strip() else None

    return [
        r
        for r in records
        if (start_dt is None or r.sale_date >= start_dt)
        and (end_dt is None or r.sale_date <= end_dt)
        and (prod_norm is None or (r.product_name or "").casefold() == prod_norm)
        and (cat_norm is None or (r.product_category or "").casefold() == cat_norm)
        and (rep_norm is None or (r.salesperson or "").casefold() == rep_norm)
        and (reg_norm is None or (r.region or "").casefold() == reg_norm)
    ]


def _aggregate_time_series(
    records: list[SalesRecord],
    profit_available: bool,
) -> tuple[str, list[SalesTimeSeriesPoint]]:
    if not records:
        return "monthly", []
    first_dt = min(r.sale_date for r in records)
    last_dt = max(r.sale_date for r in records)
    span_days = (last_dt - first_dt).days

    if span_days <= 45 and len({r.sale_date for r in records}) >= 2:
        buckets: dict[date, list[SalesRecord]] = defaultdict(list)
        for rec in records:
            buckets[rec.sale_date].append(rec)
        points: list[SalesTimeSeriesPoint] = []
        for day in _day_sequence(first_dt, last_dt):
            rows = buckets.get(day, [])
            points.append(
                SalesTimeSeriesPoint(
                    period=day.isoformat(),
                    label=f"{day.day:02d} {MONTH_ABBR[day.month]}",
                    transactions=len(rows),
                    units_sold=sum(r.units_sold or 0 for r in rows),
                    revenue=round(sum(r.revenue for r in rows), 2),
                    cost=(
                        round(sum(r.cost for r in rows if r.cost is not None), 2)
                        if profit_available
                        else None
                    ),
                    profit=(
                        round(sum(r.profit for r in rows if r.profit is not None), 2)
                        if profit_available
                        else None
                    ),
                )
            )
        return "daily", points

    month_buckets: dict[tuple[int, int], list[SalesRecord]] = defaultdict(list)
    for rec in records:
        month_buckets[(rec.sale_date.year, rec.sale_date.month)].append(rec)

    monthly_points: list[SalesTimeSeriesPoint] = []
    for yr, mo in _month_sequence(first_dt, last_dt):
        rows = month_buckets.get((yr, mo), [])
        monthly_points.append(
            SalesTimeSeriesPoint(
                period=f"{yr:04d}-{mo:02d}",
                label=_month_label(yr, mo),
                transactions=len(rows),
                units_sold=sum(r.units_sold or 0 for r in rows),
                revenue=round(sum(r.revenue for r in rows), 2),
                cost=(
                    round(sum(r.cost for r in rows if r.cost is not None), 2)
                    if profit_available
                    else None
                ),
                profit=(
                    round(sum(r.profit for r in rows if r.profit is not None), 2)
                    if profit_available
                    else None
                ),
            )
        )
    return "monthly", monthly_points


def _build_empty_dashboard() -> SalesDashboardResponse:
    empty_caps = SalesDatasetCapabilities(
        units_available=False,
        revenue_available=False,
        profit_available=False,
        product_available=False,
        category_available=False,
        salesperson_available=False,
        region_available=False,
    )
    return SalesDashboardResponse(
        uploaded=False,
        dataset_id=None,
        dataset_name=None,
        uploaded_at=None,
        total_records=0,
        valid_records=0,
        skipped_records=0,
        date_bounds=SalesDateBounds(),
        active_date_start=None,
        active_date_end=None,
        granularity="monthly",
        periods_covered=0,
        capabilities=empty_caps,
        total_sales=0,
        total_units_sold=None,
        total_revenue=None,
        average_order_value=None,
        profit_available=False,
        total_cost=None,
        total_profit=None,
        profit_margin_pct=None,
        performance=SalesPerformanceSummary(),
        product_breakdown=[],
        salesperson_breakdown=[],
        category_breakdown=[],
        region_breakdown=[],
        time_series=[],
        scatter_points=[],
        heatmap=None,
        filters=SalesFilterOptions(
            products=[],
            categories=[],
            salespeople=[],
            regions=[],
        ),
    )


def _build_dashboard_from_processed(
    loaded: ProcessedSalesDataset,
    *,
    dataset_id: str | None = None,
    uploaded_at: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    product_name: str | None = None,
    product_category: str | None = None,
    salesperson: str | None = None,
    region: str | None = None,
) -> SalesDashboardResponse:
    filtered = _filter_records(
        loaded.records,
        start_date=start_date,
        end_date=end_date,
        product_name=product_name,
        product_category=product_category,
        salesperson=salesperson,
        region=region,
    )

    caps = loaded.capabilities
    total_sales = len(filtered)
    total_units = (
        sum(r.units_sold or 0 for r in filtered) if caps.units_available else None
    )
    total_revenue = round(sum(r.revenue for r in filtered), 2)
    avg_order = round(total_revenue / total_sales, 2) if total_sales else None

    profit_available = caps.profit_available
    total_cost = (
        round(sum(r.cost for r in filtered if r.cost is not None), 2)
        if profit_available
        else None
    )
    total_profit = (
        round(sum(r.profit for r in filtered if r.profit is not None), 2)
        if profit_available
        else None
    )
    profit_margin_pct = (
        round((total_profit / total_revenue) * 100.0, 1)
        if profit_available and total_profit is not None and total_revenue > 0
        else None
    )

    granularity, time_series = _aggregate_time_series(filtered, profit_available)

    # Product-wise breakdown (only if dataset contains product names)
    product_breakdown: list[ProductSalesMetric] = []
    if caps.product_available:
        by_product: dict[str, list[SalesRecord]] = defaultdict(list)
        for r in filtered:
            if r.product_name:
                by_product[r.product_name].append(r)
        for p_name, rows in by_product.items():
            p_rev = round(sum(r.revenue for r in rows), 2)
            p_cost = (
                round(sum(r.cost for r in rows if r.cost is not None), 2)
                if profit_available
                else None
            )
            p_profit = (
                round(sum(r.profit for r in rows if r.profit is not None), 2)
                if profit_available
                else None
            )
            p_margin = (
                round((p_profit / p_rev) * 100.0, 1)
                if profit_available and p_profit is not None and p_rev > 0
                else None
            )
            cat_for_prod = next((r.product_category for r in rows if r.product_category), None)
            product_breakdown.append(
                ProductSalesMetric(
                    product_name=p_name,
                    product_category=cat_for_prod,
                    transactions=len(rows),
                    units_sold=sum(r.units_sold or 0 for r in rows),
                    revenue=p_rev,
                    cost=p_cost,
                    profit=p_profit,
                    profit_margin_pct=p_margin,
                    revenue_share_pct=(
                        round((p_rev / total_revenue) * 100.0, 1)
                        if total_revenue > 0
                        else 0.0
                    ),
                )
            )
        product_breakdown.sort(key=lambda item: (-item.revenue, item.product_name))

    # Salesperson-wise breakdown (only if dataset contains salesperson names)
    salesperson_breakdown: list[SalespersonPerformanceMetric] = []
    if caps.salesperson_available:
        by_rep: dict[str, list[SalesRecord]] = defaultdict(list)
        for r in filtered:
            if r.salesperson:
                by_rep[r.salesperson].append(r)
        for rep, rows in by_rep.items():
            r_rev = round(sum(r.revenue for r in rows), 2)
            r_profit = (
                round(sum(r.profit for r in rows if r.profit is not None), 2)
                if profit_available
                else None
            )
            salesperson_breakdown.append(
                SalespersonPerformanceMetric(
                    salesperson=rep,
                    transactions=len(rows),
                    units_sold=sum(r.units_sold or 0 for r in rows),
                    revenue=r_rev,
                    profit=r_profit,
                    avg_deal_value=round(r_rev / len(rows), 2),
                    revenue_share_pct=(
                        round((r_rev / total_revenue) * 100.0, 1)
                        if total_revenue > 0
                        else 0.0
                    ),
                )
            )
        salesperson_breakdown.sort(key=lambda item: (-item.revenue, item.salesperson))

    # Category breakdown (for Donut chart)
    category_breakdown: list[CategorySalesMetric] = []
    if caps.category_available:
        by_cat: dict[str, list[SalesRecord]] = defaultdict(list)
        for r in filtered:
            if r.product_category:
                by_cat[r.product_category].append(r)
        for cat, rows in by_cat.items():
            c_rev = round(sum(r.revenue for r in rows), 2)
            c_profit = (
                round(sum(r.profit for r in rows if r.profit is not None), 2)
                if profit_available
                else None
            )
            category_breakdown.append(
                CategorySalesMetric(
                    category=cat,
                    transactions=len(rows),
                    units_sold=sum(r.units_sold or 0 for r in rows),
                    revenue=c_rev,
                    profit=c_profit,
                    revenue_share_pct=(
                        round((c_rev / total_revenue) * 100.0, 1)
                        if total_revenue > 0
                        else 0.0
                    ),
                )
            )
        category_breakdown.sort(key=lambda item: (-item.revenue, item.category))

    # Region breakdown
    region_breakdown: list[RegionSalesMetric] = []
    if caps.region_available:
        by_reg: dict[str, list[SalesRecord]] = defaultdict(list)
        for r in filtered:
            if r.region:
                by_reg[r.region].append(r)
        for reg, rows in by_reg.items():
            reg_rev = round(sum(r.revenue for r in rows), 2)
            reg_profit = (
                round(sum(r.profit for r in rows if r.profit is not None), 2)
                if profit_available
                else None
            )
            region_breakdown.append(
                RegionSalesMetric(
                    region=reg,
                    transactions=len(rows),
                    units_sold=sum(r.units_sold or 0 for r in rows),
                    revenue=reg_rev,
                    profit=reg_profit,
                    revenue_share_pct=(
                        round((reg_rev / total_revenue) * 100.0, 1)
                        if total_revenue > 0
                        else 0.0
                    ),
                )
            )
        region_breakdown.sort(key=lambda item: (-item.revenue, item.region))

    # Scatter plot points (Sales vs Profit, only when profit is available)
    scatter_points: list[ScatterPlotPoint] = []
    if profit_available and filtered:
        step = max(1, math.ceil(len(filtered) / MAX_SCATTER_POINTS))
        for rec in filtered[::step][:MAX_SCATTER_POINTS]:
            scatter_points.append(
                ScatterPlotPoint(
                    label=f"{rec.product_name or rec.transaction_id} ({rec.sale_date.isoformat()})",
                    units_sold=rec.units_sold or 1,
                    revenue=rec.revenue,
                    profit=rec.profit or 0.0,
                    category=rec.product_category,
                )
            )

    # Month × Category Heatmap (when category available and >= 2 months present)
    heatmap: SalesHeatmapData | None = None
    if caps.category_available and filtered:
        first_dt = min(r.sale_date for r in filtered)
        last_dt = max(r.sale_date for r in filtered)
        month_seq = _month_sequence(first_dt, last_dt)
        active_categories = [c.category for c in category_breakdown]
        if len(month_seq) >= 2 and active_categories:
            heat_buckets: dict[tuple[str, str], list[SalesRecord]] = defaultdict(list)
            for r in filtered:
                if r.product_category:
                    m_key = f"{r.sale_date.year:04d}-{r.sale_date.month:02d}"
                    heat_buckets[(m_key, r.product_category)].append(r)

            months_keys = [f"{y:04d}-{m:02d}" for y, m in month_seq]
            month_labels = [_month_label(y, m) for y, m in month_seq]
            cells: list[HeatmapCell] = []
            max_cell_rev = 0.0
            for (y, m), m_key, m_lbl in zip(month_seq, months_keys, month_labels):
                for cat in active_categories:
                    cell_rows = heat_buckets.get((m_key, cat), [])
                    c_rev = round(sum(r.revenue for r in cell_rows), 2)
                    c_prof = (
                        round(sum(r.profit for r in cell_rows if r.profit is not None), 2)
                        if profit_available
                        else None
                    )
                    max_cell_rev = max(max_cell_rev, c_rev)
                    cells.append(
                        HeatmapCell(
                            month=m_key,
                            month_label=m_lbl,
                            category=cat,
                            revenue=c_rev,
                            profit=c_prof,
                            transactions=len(cell_rows),
                        )
                    )
            heatmap = SalesHeatmapData(
                months=months_keys,
                month_labels=month_labels,
                categories=active_categories,
                max_revenue=max_cell_rev,
                cells=cells,
            )

    latest_pt = time_series[-1] if time_series else None
    prev_pt = time_series[-2] if len(time_series) >= 2 else None
    best_pt = max(time_series, key=lambda p: p.revenue) if time_series else None

    performance = SalesPerformanceSummary(
        latest_period=latest_pt.label if latest_pt else None,
        previous_period=prev_pt.label if prev_pt else None,
        latest_period_revenue=latest_pt.revenue if latest_pt else None,
        previous_period_revenue=prev_pt.revenue if prev_pt else None,
        revenue_growth_pct=(
            _pct_change(latest_pt.revenue, prev_pt.revenue)
            if latest_pt and prev_pt
            else None
        ),
        top_product=product_breakdown[0].product_name if product_breakdown else None,
        top_product_revenue=product_breakdown[0].revenue if product_breakdown else None,
        top_salesperson=(
            salesperson_breakdown[0].salesperson if salesperson_breakdown else None
        ),
        top_region=region_breakdown[0].region if region_breakdown else None,
        best_period=best_pt.label if best_pt else None,
        best_period_revenue=best_pt.revenue if best_pt else None,
    )

    active_start = filtered[0].sale_date.isoformat() if filtered else None
    active_end = filtered[-1].sale_date.isoformat() if filtered else None

    return SalesDashboardResponse(
        uploaded=True,
        dataset_id=dataset_id,
        dataset_name=loaded.dataset_name,
        uploaded_at=uploaded_at,
        total_records=loaded.total_records,
        valid_records=len(filtered),
        skipped_records=loaded.skipped_records,
        date_bounds=loaded.date_bounds,
        active_date_start=active_start,
        active_date_end=active_end,
        granularity=granularity,
        periods_covered=len(time_series),
        capabilities=caps,
        total_sales=total_sales,
        total_units_sold=total_units,
        total_revenue=total_revenue,
        average_order_value=avg_order,
        profit_available=profit_available,
        total_cost=total_cost,
        total_profit=total_profit,
        profit_margin_pct=profit_margin_pct,
        performance=performance,
        product_breakdown=product_breakdown,
        salesperson_breakdown=salesperson_breakdown,
        category_breakdown=category_breakdown,
        region_breakdown=region_breakdown,
        time_series=time_series,
        scatter_points=scatter_points,
        heatmap=heatmap,
        filters=loaded.filters,
    )


def build_sales_dashboard(
    *,
    db: Session | None = None,
    user_id: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    product_name: str | None = None,
    product_category: str | None = None,
    salesperson: str | None = None,
    region: str | None = None,
    dataset_path: Path | None = None,
) -> SalesDashboardResponse:
    """Compute dashboard analytics strictly from the user-uploaded dataset (or empty state)."""
    loaded, dataset_id, uploaded_at = _load_active_processed_dataset(
        db=db,
        dataset_path=dataset_path,
        user_id=user_id,
    )
    if loaded is None:
        return _build_empty_dashboard()
    return _build_dashboard_from_processed(
        loaded,
        dataset_id=dataset_id,
        uploaded_at=uploaded_at,
        start_date=start_date,
        end_date=end_date,
        product_name=product_name,
        product_category=product_category,
        salesperson=salesperson,
        region=region,
    )


def _solve_linear_system(matrix: list[list[float]], rhs: list[float]) -> list[float]:
    n = len(rhs)
    aug = [row[:] + [rhs[i]] for i, row in enumerate(matrix)]

    for col in range(n):
        pivot_row = max(range(col, n), key=lambda r: abs(aug[r][col]))
        if abs(aug[pivot_row][col]) < 1e-12:
            raise SalesDatasetError("Singular design matrix encountered during model training.")
        aug[col], aug[pivot_row] = aug[pivot_row], aug[col]

        pivot_val = aug[col][col]
        for j in range(col, n + 1):
            aug[col][j] /= pivot_val

        for r in range(n):
            if r == col:
                continue
            factor = aug[r][col]
            if factor == 0.0:
                continue
            for j in range(col, n + 1):
                aug[r][j] -= factor * aug[col][j]

    return [aug[i][n] for i in range(n)]


def _build_lag_features(
    month_tuples: list[tuple[int, int]],
    targets: list[float],
) -> tuple[list[list[float]], list[float]]:
    features: list[list[float]] = []
    y_out: list[float] = []
    for idx in range(1, len(targets)):
        _, mo = month_tuples[idx]
        angle = (2.0 * math.pi * mo) / 12.0
        lag_1 = targets[idx - 1]
        window = targets[max(0, idx - 3) : idx]
        rolling_3 = sum(window) / len(window)
        features.append(
            [
                float(idx),
                math.sin(angle),
                math.cos(angle),
                lag_1,
                rolling_3,
            ]
        )
        y_out.append(targets[idx])
    return features, y_out


def _fit_ridge(
    X_train: list[list[float]],
    y_train: list[float],
    alpha: float = 1.0,
) -> _RidgeModel:
    n_samples = len(X_train)
    n_features = len(X_train[0])

    means: list[float] = []
    stds: list[float] = []
    for col in range(n_features):
        col_vals = [row[col] for row in X_train]
        mu = sum(col_vals) / n_samples
        var = sum((val - mu) ** 2 for val in col_vals) / max(1, n_samples)
        sd = math.sqrt(var)
        means.append(mu)
        stds.append(sd if sd > 1e-9 else 1.0)

    Z = [
        [1.0] + [(row[j] - means[j]) / stds[j] for j in range(n_features)]
        for row in X_train
    ]

    dim = n_features + 1
    XtX = [[0.0 for _ in range(dim)] for _ in range(dim)]
    Xty = [0.0 for _ in range(dim)]

    for i, z_row in enumerate(Z):
        yi = y_train[i]
        for r in range(dim):
            Xty[r] += z_row[r] * yi
            for c in range(dim):
                XtX[r][c] += z_row[r] * z_row[c]

    for k in range(1, dim):
        XtX[k][k] += alpha

    params = _solve_linear_system(XtX, Xty)
    intercept = params[0]
    weights = tuple(params[1:])

    residuals = [
        y_train[i] - (intercept + sum(weights[j] * Z[i][j + 1] for j in range(n_features)))
        for i in range(n_samples)
    ]
    dof = max(1, n_samples - dim)
    residual_std = math.sqrt(sum(err ** 2 for err in residuals) / dof)

    return _RidgeModel(
        intercept=intercept,
        weights=weights,
        means=tuple(means),
        stds=tuple(stds),
        residual_std=residual_std,
    )


def _predict_single(model: _RidgeModel, raw_features: list[float]) -> float:
    pred = model.intercept
    for j, val in enumerate(raw_features):
        z = (val - model.means[j]) / model.stds[j]
        pred += model.weights[j] * z
    return max(0.0, pred)


def _compute_metrics(
    target_name: str,
    y_train: list[float],
    y_test: list[float],
    y_pred: list[float],
) -> TargetEvaluationMetrics:
    n_test = len(y_test)
    abs_errors = [abs(a - p) for a, p in zip(y_test, y_pred)]
    sq_errors = [(a - p) ** 2 for a, p in zip(y_test, y_pred)]

    mae = round(sum(abs_errors) / n_test, 2)
    rmse = round(math.sqrt(sum(sq_errors) / n_test), 2)

    non_zero_pct_errors = [
        abs(a - p) / abs(a) * 100.0 for a, p in zip(y_test, y_pred) if abs(a) > 1e-9
    ]
    mape = (
        round(sum(non_zero_pct_errors) / len(non_zero_pct_errors), 2)
        if non_zero_pct_errors
        else None
    )

    mean_actual = sum(y_test) / n_test
    ss_tot = sum((a - mean_actual) ** 2 for a in y_test)
    ss_res = sum(sq_errors)
    r2 = round(1.0 - (ss_res / ss_tot), 3) if ss_tot > 1e-9 else None

    train_mean = sum(y_train) / len(y_train)
    baseline_mae = round(sum(abs(a - train_mean) for a in y_test) / n_test, 2)

    return TargetEvaluationMetrics(
        target=target_name,
        train_samples=len(y_train),
        test_samples=n_test,
        mae=mae,
        rmse=rmse,
        mape_pct=mape,
        r2_score=r2,
        baseline_mae=baseline_mae,
    )


def _iterative_forecast(
    model: _RidgeModel,
    history_targets: list[float],
    last_year: int,
    last_month: int,
    horizon_months: int,
    start_time_index: int,
) -> list[tuple[float, float, float]]:
    rolling_series = list(history_targets)
    cur_year, cur_month = last_year, last_month
    results: list[tuple[float, float, float]] = []

    for step in range(horizon_months):
        cur_year, cur_month = _next_month(cur_year, cur_month)
        t_idx = start_time_index + step
        angle = (2.0 * math.pi * cur_month) / 12.0
        lag_1 = rolling_series[-1]
        rolling_3 = sum(rolling_series[-3:]) / len(rolling_series[-3:])

        pred = _predict_single(
            model,
            [float(t_idx), math.sin(angle), math.cos(angle), lag_1, rolling_3],
        )
        margin = 1.96 * model.residual_std * math.sqrt(1.0 + 0.08 * step)
        lower = max(0.0, pred - margin)
        upper = max(pred, pred + margin)

        results.append((pred, lower, upper))
        rolling_series.append(pred)

    return results


def _aggregate_monthly_for_ml(
    records: list[SalesRecord],
    profit_available: bool,
) -> list[SalesTimeSeriesPoint]:
    if not records:
        return []
    first_dt = min(r.sale_date for r in records)
    last_dt = max(r.sale_date for r in records)
    buckets: dict[tuple[int, int], list[SalesRecord]] = defaultdict(list)
    for rec in records:
        buckets[(rec.sale_date.year, rec.sale_date.month)].append(rec)
    series: list[SalesTimeSeriesPoint] = []
    for yr, mo in _month_sequence(first_dt, last_dt):
        rows = buckets.get((yr, mo), [])
        series.append(
            SalesTimeSeriesPoint(
                period=f"{yr:04d}-{mo:02d}",
                label=_month_label(yr, mo),
                transactions=len(rows),
                units_sold=sum(r.units_sold or 0 for r in rows),
                revenue=round(sum(r.revenue for r in rows), 2),
                cost=None,
                profit=(
                    round(sum(r.profit for r in rows if r.profit is not None), 2)
                    if profit_available
                    else None
                ),
            )
        )
    return series


def generate_sales_prediction(
    request: SalesPredictionRequest,
    *,
    db: Session | None = None,
    user_id: str | None = None,
    dataset_path: Path | None = None,
) -> SalesPredictionResponse:
    """Train and evaluate Ridge ML models strictly on the active uploaded sales dataset."""
    loaded, _, _ = _load_active_processed_dataset(
        db=db,
        dataset_path=dataset_path,
        user_id=user_id,
    )
    applied_filters = {
        "product_name": request.product_name or None,
        "product_category": request.product_category or None,
        "region": request.region or None,
    }

    if loaded is None:
        return SalesPredictionResponse(
            uploaded=False,
            dataset_name=None,
            supported=False,
            limitation_reason=(
                "No sales dataset has been uploaded yet. Upload a CSV or Excel (.xlsx/.xls) "
                "dataset on the Dashboard to run sales and revenue predictions."
            ),
            algorithm=ALGORITHM_NAME,
            algorithm_rationale=ALGORITHM_RATIONALE,
            horizon_months=request.horizon_months,
            applied_filters=applied_filters,
            months_analyzed=0,
            units_forecast_supported=False,
            profit_forecast_supported=False,
            total_predicted_units=0,
            total_predicted_revenue=0.0,
            total_predicted_profit=None,
            expected_monthly_growth_pct=None,
            evaluation=[],
            feature_weights=[],
            historical_series=[],
            forecasts=[],
            available_filters=SalesFilterOptions(
                products=[], categories=[], salespeople=[], regions=[]
            ),
        )

    filtered = _filter_records(
        loaded.records,
        product_name=request.product_name,
        product_category=request.product_category,
        region=request.region,
    )
    monthly = _aggregate_monthly_for_ml(filtered, loaded.capabilities.profit_available)

    if len(monthly) < MIN_MONTHS_FOR_PREDICTION:
        reason = (
            f"Only {len(monthly)} historical month(s) found for this selection "
            f"(minimum {MIN_MONTHS_FOR_PREDICTION} monthly periods required to train and evaluate "
            "the time-series regression model cleanly without misleading extrapolation)."
        )
        return SalesPredictionResponse(
            uploaded=True,
            dataset_name=loaded.dataset_name,
            supported=False,
            limitation_reason=reason,
            algorithm=ALGORITHM_NAME,
            algorithm_rationale=ALGORITHM_RATIONALE,
            horizon_months=request.horizon_months,
            applied_filters=applied_filters,
            months_analyzed=len(monthly),
            units_forecast_supported=loaded.capabilities.units_available,
            profit_forecast_supported=loaded.capabilities.profit_available,
            total_predicted_units=0,
            total_predicted_revenue=0.0,
            total_predicted_profit=None,
            expected_monthly_growth_pct=None,
            evaluation=[],
            feature_weights=[],
            historical_series=[],
            forecasts=[],
            available_filters=loaded.filters,
        )

    month_tuples = [(int(p.period[:4]), int(p.period[5:7])) for p in monthly]
    units_supported = loaded.capabilities.units_available
    volume_targets = [
        float(p.units_sold if units_supported else p.transactions) for p in monthly
    ]
    volume_label = "units_sold" if units_supported else "sales_deals"
    revenue_targets = [float(p.revenue) for p in monthly]
    profit_targets = (
        [float(p.profit or 0.0) for p in monthly]
        if loaded.capabilities.profit_available
        else None
    )

    X_vol, y_vol = _build_lag_features(month_tuples, volume_targets)
    X_rev, y_rev = _build_lag_features(month_tuples, revenue_targets)

    n_samples = len(y_rev)
    test_count = max(2, min(6, round(n_samples * 0.25))) if n_samples >= 8 else 1
    split_idx = n_samples - test_count

    vol_eval_model = _fit_ridge(X_vol[:split_idx], y_vol[:split_idx], alpha=1.0)
    rev_eval_model = _fit_ridge(X_rev[:split_idx], y_rev[:split_idx], alpha=1.0)

    vol_test_preds = [_predict_single(vol_eval_model, x) for x in X_vol[split_idx:]]
    rev_test_preds = [_predict_single(rev_eval_model, x) for x in X_rev[split_idx:]]

    evaluations = [
        _compute_metrics(volume_label, y_vol[:split_idx], y_vol[split_idx:], vol_test_preds),
        _compute_metrics("revenue", y_rev[:split_idx], y_rev[split_idx:], rev_test_preds),
    ]

    profit_eval_model: _RidgeModel | None = None
    X_profit: list[list[float]] = []
    y_profit: list[float] = []
    if profit_targets is not None:
        X_profit, y_profit = _build_lag_features(month_tuples, profit_targets)
        profit_eval_model = _fit_ridge(X_profit[:split_idx], y_profit[:split_idx], alpha=1.0)
        profit_test_preds = [_predict_single(profit_eval_model, x) for x in X_profit[split_idx:]]
        evaluations.append(
            _compute_metrics(
                "profit",
                y_profit[:split_idx],
                y_profit[split_idx:],
                profit_test_preds,
            )
        )

    historical_series: list[HistoricalEvaluationPoint] = [
        HistoricalEvaluationPoint(
            month=monthly[0].period,
            label=monthly[0].label,
            split="train",
            actual_units=int(volume_targets[0]),
            predicted_units=float(volume_targets[0]),
            actual_revenue=monthly[0].revenue,
            predicted_revenue=monthly[0].revenue,
            actual_profit=monthly[0].profit,
            predicted_profit=monthly[0].profit,
        )
    ]
    for sample_idx in range(n_samples):
        pt = monthly[sample_idx + 1]
        is_test = sample_idx >= split_idx
        pred_v = _predict_single(vol_eval_model, X_vol[sample_idx])
        pred_r = _predict_single(rev_eval_model, X_rev[sample_idx])
        pred_p = (
            round(_predict_single(profit_eval_model, X_profit[sample_idx]), 2)
            if profit_eval_model is not None
            else None
        )
        historical_series.append(
            HistoricalEvaluationPoint(
                month=pt.period,
                label=pt.label,
                split="test" if is_test else "train",
                actual_units=int(volume_targets[sample_idx + 1]),
                predicted_units=round(pred_v, 1),
                actual_revenue=pt.revenue,
                predicted_revenue=round(pred_r, 2),
                actual_profit=pt.profit,
                predicted_profit=pred_p,
            )
        )

    full_vol_model = _fit_ridge(X_vol, y_vol, alpha=1.0)
    full_rev_model = _fit_ridge(X_rev, y_rev, alpha=1.0)
    full_profit_model = (
        _fit_ridge(X_profit, y_profit, alpha=1.0) if profit_targets is not None else None
    )

    last_year, last_month = month_tuples[-1]
    start_t = len(month_tuples)

    vol_fc = _iterative_forecast(
        full_vol_model,
        volume_targets,
        last_year,
        last_month,
        request.horizon_months,
        start_t,
    )
    rev_fc = _iterative_forecast(
        full_rev_model,
        revenue_targets,
        last_year,
        last_month,
        request.horizon_months,
        start_t,
    )
    profit_fc = (
        _iterative_forecast(
            full_profit_model,
            profit_targets,
            last_year,
            last_month,
            request.horizon_months,
            start_t,
        )
        if full_profit_model is not None and profit_targets is not None
        else None
    )

    forecasts: list[ForecastPoint] = []
    cur_y, cur_m = last_year, last_month
    for step in range(request.horizon_months):
        cur_y, cur_m = _next_month(cur_y, cur_m)
        u_pred, u_lo, u_hi = vol_fc[step]
        r_pred, r_lo, r_hi = rev_fc[step]
        p_pred = round(profit_fc[step][0], 2) if profit_fc is not None else None
        forecasts.append(
            ForecastPoint(
                month=f"{cur_y:04d}-{cur_m:02d}",
                label=_month_label(cur_y, cur_m),
                predicted_units=int(round(u_pred)),
                units_lower=int(round(u_lo)),
                units_upper=int(round(u_hi)),
                predicted_revenue=round(r_pred, 2),
                revenue_lower=round(r_lo, 2),
                revenue_upper=round(r_hi, 2),
                predicted_profit=p_pred,
            )
        )

    feature_weights = [
        ModelFeatureImportance(
            feature=FEATURE_NAMES[idx],
            revenue_coefficient=round(full_rev_model.weights[idx], 2),
            units_coefficient=round(full_vol_model.weights[idx], 2),
        )
        for idx in range(len(FEATURE_NAMES))
    ]

    total_pred_units = sum(item.predicted_units for item in forecasts)
    total_pred_rev = round(sum(item.predicted_revenue for item in forecasts), 2)
    total_pred_profit = (
        round(sum(item.predicted_profit or 0.0 for item in forecasts), 2)
        if profit_fc is not None
        else None
    )

    avg_fc_rev = total_pred_rev / len(forecasts)
    latest_actual_rev = monthly[-1].revenue
    expected_growth = _pct_change(avg_fc_rev, latest_actual_rev)

    return SalesPredictionResponse(
        uploaded=True,
        dataset_name=loaded.dataset_name,
        supported=True,
        limitation_reason=None,
        algorithm=ALGORITHM_NAME,
        algorithm_rationale=ALGORITHM_RATIONALE,
        horizon_months=request.horizon_months,
        applied_filters=applied_filters,
        months_analyzed=len(monthly),
        units_forecast_supported=units_supported,
        profit_forecast_supported=profit_fc is not None,
        total_predicted_units=total_pred_units,
        total_predicted_revenue=total_pred_rev,
        total_predicted_profit=total_pred_profit,
        expected_monthly_growth_pct=expected_growth,
        evaluation=evaluations,
        feature_weights=feature_weights,
        historical_series=historical_series,
        forecasts=forecasts,
        available_filters=loaded.filters,
    )
