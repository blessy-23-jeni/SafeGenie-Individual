"""Generate deterministic, clearly synthetic historical sales transactions for Milestone 4."""

import csv
import math
import random
from datetime import date, timedelta
from pathlib import Path

OUTPUT_DIR = Path(__file__).resolve().parent
SALES_CSV_PATH = OUTPUT_DIR / "sales_transactions_dataset.csv"
SEED = 20261210

SALES_COLUMNS = (
    "transaction_id",
    "sale_date",
    "product_name",
    "product_category",
    "salesperson",
    "region",
    "units_sold",
    "unit_price",
    "unit_cost",
    "revenue",
    "cost",
    "profit",
)

PRODUCTS = (
    # (product_name, product_category, unit_price, unit_cost, base_weight)
    ("CRM Core Suite", "Platform", 1200.0, 420.0, 1.35),
    ("AI Insights Add-on", "AI Modules", 850.0, 255.0, 1.15),
    ("Outreach Automation", "Automation", 640.0, 210.0, 1.25),
    ("Enterprise Sync", "Integrations", 1500.0, 615.0, 0.85),
    ("Analytics Pro", "Analytics", 980.0, 330.0, 1.05),
)

SALESPEOPLE = (
    ("Aarav Mehta", 1.22),
    ("Maya Lin", 1.16),
    ("Daniel Brooks", 1.05),
    ("Priya Nair", 1.12),
    ("Lucas Vance", 0.94),
    ("Elena Novak", 1.01),
)

REGIONS = (
    ("North America", 1.15),
    ("Europe", 1.00),
    ("APAC", 0.92),
    ("LATAM", 0.78),
)


def generate_rows() -> list[dict[str, str]]:
    """Build 24 complete months (Dec 2024 - Nov 2026) of deterministic synthetic sales records."""
    rng = random.Random(SEED)
    start_date = date(2024, 12, 1)
    end_date = date(2026, 11, 30)
    total_days = (end_date - start_date).days + 1

    rows: list[dict[str, str]] = []
    tx_index = 1

    for day_offset in range(total_days):
        current_date = start_date + timedelta(days=day_offset)
        # Skip some Sundays to create natural business-day cadence while keeping daily coverage
        if current_date.weekday() == 6 and rng.random() < 0.45:
            continue

        month_progress = (current_date.year - 2024) * 12 + (current_date.month - 12)
        # Smooth upward growth + annual seasonal cycle
        seasonal_factor = 1.0 + 0.16 * math.sin(2.0 * math.pi * (current_date.month - 2) / 12.0)
        trend_factor = 1.0 + 0.025 * month_progress

        tx_today = 1 if rng.random() < 0.55 else 2

        for _ in range(tx_today):
            product_name, product_category, unit_price, unit_cost, prod_weight = rng.choices(
                PRODUCTS,
                weights=[p[4] for p in PRODUCTS],
                k=1,
            )[0]
            salesperson, rep_factor = rng.choices(
                SALESPEOPLE,
                weights=[s[1] for s in SALESPEOPLE],
                k=1,
            )[0]
            region, region_factor = rng.choices(
                REGIONS,
                weights=[r[1] for r in REGIONS],
                k=1,
            )[0]

            raw_units = (
                2.1
                * trend_factor
                * seasonal_factor
                * prod_weight
                * rep_factor
                * region_factor
                * rng.uniform(0.68, 1.38)
            )
            units_sold = max(1, int(round(raw_units)))
            # Small deterministic discount / tier price variation around list price
            effective_price = round(unit_price * rng.uniform(0.94, 1.06), 2)
            effective_cost = round(unit_cost * rng.uniform(0.97, 1.03), 2)
            revenue = round(units_sold * effective_price, 2)
            cost = round(units_sold * effective_cost, 2)
            profit = round(revenue - cost, 2)

            rows.append(
                {
                    "transaction_id": f"SALE-{tx_index:04d}",
                    "sale_date": current_date.isoformat(),
                    "product_name": product_name,
                    "product_category": product_category,
                    "salesperson": salesperson,
                    "region": region,
                    "units_sold": str(units_sold),
                    "unit_price": f"{effective_price:.2f}",
                    "unit_cost": f"{effective_cost:.2f}",
                    "revenue": f"{revenue:.2f}",
                    "cost": f"{cost:.2f}",
                    "profit": f"{profit:.2f}",
                }
            )
            tx_index += 1

    return rows


def main() -> None:
    rows = generate_rows()
    with SALES_CSV_PATH.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=SALES_COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    print(f"Wrote {len(rows)} synthetic sales rows to {SALES_CSV_PATH}")


if __name__ == "__main__":
    main()
