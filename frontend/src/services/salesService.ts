import { apiRequest } from "./leadService";

export interface SalesFilterOptions {
  products: string[];
  categories: string[];
  salespeople: string[];
  regions: string[];
}

export interface SalesDatasetCapabilities {
  units_available: boolean;
  revenue_available: boolean;
  profit_available: boolean;
  product_available: boolean;
  category_available: boolean;
  salesperson_available: boolean;
  region_available: boolean;
}

export interface SalesDateBounds {
  min_date: string | null;
  max_date: string | null;
}

export interface SalesUploadPreviewResponse {
  filename: string;
  file_format: string;
  sheet_name: string | null;
  columns: string[];
  detected_fields: Record<string, string>;
  capabilities: SalesDatasetCapabilities;
  total_rows: number;
  valid_rows: number;
  skipped_rows: number;
  date_bounds: SalesDateBounds;
  sample_rows: Record<string, string>[];
  warnings: string[];
}

export interface SalesTimeSeriesPoint {
  period: string;
  label: string;
  transactions: number;
  units_sold: number;
  revenue: number;
  cost: number | null;
  profit: number | null;
}

export interface ProductSalesMetric {
  product_name: string;
  product_category: string | null;
  transactions: number;
  units_sold: number;
  revenue: number;
  cost: number | null;
  profit: number | null;
  profit_margin_pct: number | null;
  revenue_share_pct: number;
}

export interface SalespersonPerformanceMetric {
  salesperson: string;
  transactions: number;
  units_sold: number;
  revenue: number;
  profit: number | null;
  avg_deal_value: number;
  revenue_share_pct: number;
}

export interface CategorySalesMetric {
  category: string;
  transactions: number;
  units_sold: number;
  revenue: number;
  profit: number | null;
  revenue_share_pct: number;
}

export interface RegionSalesMetric {
  region: string;
  transactions: number;
  units_sold: number;
  revenue: number;
  profit: number | null;
  revenue_share_pct: number;
}

export interface ScatterPlotPoint {
  label: string;
  units_sold: number;
  revenue: number;
  profit: number;
  category: string | null;
}

export interface HeatmapCell {
  month: string;
  month_label: string;
  category: string;
  revenue: number;
  profit: number | null;
  transactions: number;
}

export interface SalesHeatmapData {
  months: string[];
  month_labels: string[];
  categories: string[];
  max_revenue: number;
  cells: HeatmapCell[];
}

export interface SalesPerformanceSummary {
  latest_period: string | null;
  previous_period: string | null;
  latest_period_revenue: number | null;
  previous_period_revenue: number | null;
  revenue_growth_pct: number | null;
  top_product: string | null;
  top_product_revenue: number | null;
  top_salesperson: string | null;
  top_region: string | null;
  best_period: string | null;
  best_period_revenue: number | null;
}

export interface SalesDashboardResponse {
  uploaded: boolean;
  dataset_id: string | null;
  dataset_name: string | null;
  uploaded_at: string | null;
  total_records: number;
  valid_records: number;
  skipped_records: number;
  date_bounds: SalesDateBounds;
  active_date_start: string | null;
  active_date_end: string | null;
  granularity: "daily" | "monthly" | string;
  periods_covered: number;
  capabilities: SalesDatasetCapabilities;
  total_sales: number;
  total_units_sold: number | null;
  total_revenue: number | null;
  average_order_value: number | null;
  profit_available: boolean;
  total_cost: number | null;
  total_profit: number | null;
  profit_margin_pct: number | null;
  performance: SalesPerformanceSummary;
  product_breakdown: ProductSalesMetric[];
  salesperson_breakdown: SalespersonPerformanceMetric[];
  category_breakdown: CategorySalesMetric[];
  region_breakdown: RegionSalesMetric[];
  time_series: SalesTimeSeriesPoint[];
  scatter_points: ScatterPlotPoint[];
  heatmap: SalesHeatmapData | null;
  filters: SalesFilterOptions;
}

export interface SalesPredictionRequest {
  horizon_months: number;
  product_name?: string | null;
  product_category?: string | null;
  region?: string | null;
}

export interface TargetEvaluationMetrics {
  target: string;
  train_samples: number;
  test_samples: number;
  mae: number;
  rmse: number;
  mape_pct: number | null;
  r2_score: number | null;
  baseline_mae: number;
}

export interface ModelFeatureImportance {
  feature: string;
  revenue_coefficient: number;
  units_coefficient: number;
}

export interface HistoricalEvaluationPoint {
  month: string;
  label: string;
  split: "train" | "test" | string;
  actual_units: number;
  predicted_units: number;
  actual_revenue: number;
  predicted_revenue: number;
  actual_profit: number | null;
  predicted_profit: number | null;
}

export interface ForecastPoint {
  month: string;
  label: string;
  predicted_units: number;
  units_lower: number;
  units_upper: number;
  predicted_revenue: number;
  revenue_lower: number;
  revenue_upper: number;
  predicted_profit: number | null;
}

export interface SalesPredictionResponse {
  uploaded: boolean;
  dataset_name: string | null;
  supported: boolean;
  limitation_reason: string | null;
  algorithm: string;
  algorithm_rationale: string;
  horizon_months: number;
  applied_filters: Record<string, string | null>;
  months_analyzed: number;
  units_forecast_supported: boolean;
  profit_forecast_supported: boolean;
  total_predicted_units: number;
  total_predicted_revenue: number;
  total_predicted_profit: number | null;
  expected_monthly_growth_pct: number | null;
  evaluation: TargetEvaluationMetrics[];
  feature_weights: ModelFeatureImportance[];
  historical_series: HistoricalEvaluationPoint[];
  forecasts: ForecastPoint[];
  available_filters: SalesFilterOptions;
}

function buildFileFormData(file: File): FormData {
  const data = new FormData();
  data.append("file", file);
  return data;
}

export async function previewSalesDataset(
  file: File,
): Promise<SalesUploadPreviewResponse> {
  return apiRequest<SalesUploadPreviewResponse>("/api/sales/upload/preview", {
    method: "POST",
    body: buildFileFormData(file),
  });
}

export async function uploadSalesDataset(
  file: File,
): Promise<SalesDashboardResponse> {
  return apiRequest<SalesDashboardResponse>("/api/sales/upload", {
    method: "POST",
    body: buildFileFormData(file),
  });
}

export async function removeUploadedSalesDataset(): Promise<{ removed: boolean }> {
  return apiRequest<{ removed: boolean }>("/api/sales/uploaded", {
    method: "DELETE",
  });
}

export async function getSalesDashboard(filters?: {
  start_date?: string;
  end_date?: string;
  product_name?: string;
  product_category?: string;
  salesperson?: string;
  region?: string;
}): Promise<SalesDashboardResponse> {
  const params = new URLSearchParams();
  if (filters?.start_date) params.set("start_date", filters.start_date);
  if (filters?.end_date) params.set("end_date", filters.end_date);
  if (filters?.product_name) params.set("product_name", filters.product_name);
  if (filters?.product_category) {
    params.set("product_category", filters.product_category);
  }
  if (filters?.salesperson) params.set("salesperson", filters.salesperson);
  if (filters?.region) params.set("region", filters.region);
  const query = params.toString();
  return apiRequest<SalesDashboardResponse>(
    `/api/sales/dashboard${query ? `?${query}` : ""}`,
  );
}

export function formatCurrency(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatCompactCurrency(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(value);
}

export async function predictSales(
  payload: SalesPredictionRequest,
): Promise<SalesPredictionResponse> {
  return apiRequest<SalesPredictionResponse>("/api/sales/predict", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}
