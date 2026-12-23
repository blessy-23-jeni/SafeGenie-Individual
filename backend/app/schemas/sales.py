from pydantic import BaseModel, Field


class SalesFilterOptions(BaseModel):
    products: list[str]
    categories: list[str]
    salespeople: list[str]
    regions: list[str]


class SalesDatasetCapabilities(BaseModel):
    units_available: bool
    revenue_available: bool
    profit_available: bool
    product_available: bool
    category_available: bool
    salesperson_available: bool
    region_available: bool


class SalesDateBounds(BaseModel):
    min_date: str | None = None
    max_date: str | None = None


class SalesUploadPreviewResponse(BaseModel):
    filename: str
    file_format: str
    sheet_name: str | None = None
    columns: list[str]
    detected_fields: dict[str, str]
    capabilities: SalesDatasetCapabilities
    total_rows: int = Field(ge=0)
    valid_rows: int = Field(ge=0)
    skipped_rows: int = Field(ge=0)
    date_bounds: SalesDateBounds
    sample_rows: list[dict[str, str]]
    warnings: list[str] = Field(default_factory=list)


class SalesTimeSeriesPoint(BaseModel):
    period: str
    label: str
    transactions: int = Field(ge=0)
    units_sold: int = Field(ge=0)
    revenue: float
    cost: float | None = None
    profit: float | None = None


class ProductSalesMetric(BaseModel):
    product_name: str
    product_category: str | None = None
    transactions: int = Field(ge=0)
    units_sold: int = Field(ge=0)
    revenue: float
    cost: float | None = None
    profit: float | None = None
    profit_margin_pct: float | None = None
    revenue_share_pct: float


class SalespersonPerformanceMetric(BaseModel):
    salesperson: str
    transactions: int = Field(ge=0)
    units_sold: int = Field(ge=0)
    revenue: float
    profit: float | None = None
    avg_deal_value: float
    revenue_share_pct: float


class CategorySalesMetric(BaseModel):
    category: str
    transactions: int = Field(ge=0)
    units_sold: int = Field(ge=0)
    revenue: float
    profit: float | None = None
    revenue_share_pct: float


class RegionSalesMetric(BaseModel):
    region: str
    transactions: int = Field(ge=0)
    units_sold: int = Field(ge=0)
    revenue: float
    profit: float | None = None
    revenue_share_pct: float


class ScatterPlotPoint(BaseModel):
    label: str
    units_sold: int = Field(ge=0)
    revenue: float
    profit: float
    category: str | None = None


class HeatmapCell(BaseModel):
    month: str
    month_label: str
    category: str
    revenue: float
    profit: float | None = None
    transactions: int = Field(ge=0)


class SalesHeatmapData(BaseModel):
    months: list[str]
    month_labels: list[str]
    categories: list[str]
    max_revenue: float
    cells: list[HeatmapCell]


class SalesPerformanceSummary(BaseModel):
    latest_period: str | None = None
    previous_period: str | None = None
    latest_period_revenue: float | None = None
    previous_period_revenue: float | None = None
    revenue_growth_pct: float | None = None
    top_product: str | None = None
    top_product_revenue: float | None = None
    top_salesperson: str | None = None
    top_region: str | None = None
    best_period: str | None = None
    best_period_revenue: float | None = None


class SalesDashboardResponse(BaseModel):
    uploaded: bool
    dataset_id: str | None = None
    dataset_name: str | None = None
    uploaded_at: str | None = None
    total_records: int = Field(ge=0)
    valid_records: int = Field(ge=0)
    skipped_records: int = Field(ge=0)
    date_bounds: SalesDateBounds
    active_date_start: str | None = None
    active_date_end: str | None = None
    granularity: str = "monthly"
    periods_covered: int = Field(ge=0)
    capabilities: SalesDatasetCapabilities
    total_sales: int = Field(ge=0)
    total_units_sold: int | None = None
    total_revenue: float | None = None
    average_order_value: float | None = None
    profit_available: bool
    total_cost: float | None = None
    total_profit: float | None = None
    profit_margin_pct: float | None = None
    performance: SalesPerformanceSummary
    product_breakdown: list[ProductSalesMetric]
    salesperson_breakdown: list[SalespersonPerformanceMetric]
    category_breakdown: list[CategorySalesMetric]
    region_breakdown: list[RegionSalesMetric]
    time_series: list[SalesTimeSeriesPoint]
    scatter_points: list[ScatterPlotPoint]
    heatmap: SalesHeatmapData | None = None
    filters: SalesFilterOptions


class SalesPredictionRequest(BaseModel):
    horizon_months: int = Field(default=6, ge=1, le=12)
    product_name: str | None = Field(default=None, max_length=120)
    product_category: str | None = Field(default=None, max_length=120)
    region: str | None = Field(default=None, max_length=120)


class TargetEvaluationMetrics(BaseModel):
    target: str
    train_samples: int = Field(ge=0)
    test_samples: int = Field(ge=0)
    mae: float
    rmse: float
    mape_pct: float | None = None
    r2_score: float | None = None
    baseline_mae: float


class ModelFeatureImportance(BaseModel):
    feature: str
    revenue_coefficient: float
    units_coefficient: float


class HistoricalEvaluationPoint(BaseModel):
    month: str
    label: str
    split: str
    actual_units: int
    predicted_units: float
    actual_revenue: float
    predicted_revenue: float
    actual_profit: float | None = None
    predicted_profit: float | None = None


class ForecastPoint(BaseModel):
    month: str
    label: str
    predicted_units: int
    units_lower: int
    units_upper: int
    predicted_revenue: float
    revenue_lower: float
    revenue_upper: float
    predicted_profit: float | None = None


class SalesPredictionResponse(BaseModel):
    uploaded: bool
    dataset_name: str | None = None
    supported: bool
    limitation_reason: str | None = None
    algorithm: str
    algorithm_rationale: str
    horizon_months: int = Field(ge=1, le=12)
    applied_filters: dict[str, str | None]
    months_analyzed: int = Field(ge=0)
    units_forecast_supported: bool = False
    profit_forecast_supported: bool = False
    total_predicted_units: int = Field(ge=0)
    total_predicted_revenue: float
    total_predicted_profit: float | None = None
    expected_monthly_growth_pct: float | None = None
    evaluation: list[TargetEvaluationMetrics]
    feature_weights: list[ModelFeatureImportance]
    historical_series: list[HistoricalEvaluationPoint]
    forecasts: list[ForecastPoint]
    available_filters: SalesFilterOptions
