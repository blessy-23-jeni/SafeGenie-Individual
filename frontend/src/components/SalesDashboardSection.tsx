import {
  AlertCircle,
  ArrowRight,
  Award,
  BarChart3,
  Calendar,
  CheckCircle2,
  DollarSign,
  FileSpreadsheet,
  LoaderCircle,
  Package,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import {
  formatCompactCurrency,
  formatCurrency,
  getSalesDashboard,
  previewSalesDataset,
  removeUploadedSalesDataset,
  uploadSalesDataset,
  type SalesDashboardResponse,
  type SalesUploadPreviewResponse,
} from "../services/salesService";
import {
  CategoryDonutChart,
  MonthCategoryHeatmap,
  ProductBarChart,
  RevenueAreaChart,
  SalesLineChart,
  SalesProfitScatterPlot,
  SalespersonHorizontalBars,
} from "./SalesCharts";

interface SalesDashboardSectionProps {
  onOpenPrediction?: () => void;
}

const SUPPORTED_EXTENSIONS = [".csv", ".xlsx", ".xls"];
const MAX_CLIENT_BYTES = 10 * 1024 * 1024;

const filterInputClasses =
  "violet-dusk-input h-9 w-full min-w-0 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-2.5 text-xs text-[#2B1D2B] outline-none focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]";

function formatGrowth(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return "—";
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

function ChartCard({
  title,
  subtitle,
  badge,
  children,
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex h-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-[15px] font-semibold text-[#2B1D2B]">
            {title}
          </h4>
          {subtitle && (
            <p className="mt-0.5 truncate text-xs text-[#765F76]">{subtitle}</p>
          )}
        </div>
        {badge && (
          <span
            title={badge}
            className="max-w-[160px] shrink-0 truncate rounded-full bg-[#EADBE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#502D55]"
          >
            {badge}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </section>
  );
}

export default function SalesDashboardSection({
  onOpenPrediction,
}: SalesDashboardSectionProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [salesData, setSalesData] = useState<SalesDashboardResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [showDropzone, setShowDropzone] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<SalesUploadPreviewResponse | null>(
    null,
  );
  const [previewLoading, setPreviewLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [expandedKpis, setExpandedKpis] = useState<Record<string, boolean>>({});

  function toggleKpiCard(key: string) {
    setExpandedKpis((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  // Dynamic dataset filters
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [productFilter, setProductFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [salespersonFilter, setSalespersonFilter] = useState("");
  const [regionFilter, setRegionFilter] = useState("");

  const loadSalesAnalytics = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await getSalesDashboard({
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        product_name: productFilter || undefined,
        product_category: categoryFilter || undefined,
        salesperson: salespersonFilter || undefined,
        region: regionFilter || undefined,
      });
      setSalesData(response);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load sales dataset analytics.",
      );
    } finally {
      setLoading(false);
    }
  }, [
    startDate,
    endDate,
    productFilter,
    categoryFilter,
    salespersonFilter,
    regionFilter,
  ]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      void loadSalesAnalytics();
    });
    return () => {
      active = false;
    };
  }, [loadSalesAnalytics]);

  function resetFilters() {
    setStartDate("");
    setEndDate("");
    setProductFilter("");
    setCategoryFilter("");
    setSalespersonFilter("");
    setRegionFilter("");
  }

  async function handleFileSelected(file?: File) {
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    const validExt = SUPPORTED_EXTENSIONS.some((ext) =>
      lowerName.endsWith(ext),
    );
    if (!validExt) {
      setUploadError(
        "Unsupported file type. Please choose a .csv, .xlsx, or .xls file.",
      );
      setPreview(null);
      setSelectedFile(null);
      return;
    }
    if (file.size === 0) {
      setUploadError("The selected file is empty.");
      setPreview(null);
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_CLIENT_BYTES) {
      setUploadError("Files may not exceed 10 MB.");
      setPreview(null);
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
    setPreview(null);
    setUploadError("");
    setPreviewLoading(true);
    try {
      const nextPreview = await previewSalesDataset(file);
      setPreview(nextPreview);
      setShowDropzone(true);
    } catch (err) {
      setSelectedFile(null);
      setPreview(null);
      setUploadError(
        err instanceof Error
          ? err.message
          : "Unable to parse the uploaded sales dataset.",
      );
    } finally {
      setPreviewLoading(false);
    }
  }

  function onInputChange(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    void handleFileSelected(chosen);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void handleFileSelected(event.dataTransfer.files[0]);
  }

  async function confirmProcessDataset() {
    if (!selectedFile) return;
    setUploading(true);
    setUploadError("");
    try {
      const dashboard = await uploadSalesDataset(selectedFile);
      resetFilters();
      setSalesData(dashboard);
      setSelectedFile(null);
      setPreview(null);
      setShowDropzone(false);
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : "Unable to process and save the uploaded dataset.",
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleRemoveDataset() {
    setRemoving(true);
    setUploadError("");
    try {
      await removeUploadedSalesDataset();
      resetFilters();
      setSelectedFile(null);
      setPreview(null);
      setShowDropzone(false);
      await loadSalesAnalytics();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to remove the uploaded dataset.",
      );
    } finally {
      setRemoving(false);
    }
  }

  const hasFilters = Boolean(
    startDate ||
      endDate ||
      productFilter ||
      categoryFilter ||
      salespersonFilter ||
      regionFilter,
  );

  // Dynamic KPI cards built strictly from available dataset metrics
  const kpiCards: {
    key: string;
    label: string;
    value: string;
    fullValue: string;
    subtext: string;
    expandedSubtext: string;
    badge: string;
    fullBadge?: string;
    badgeClass: string;
    icon: typeof ShoppingBag;
    tint: string;
    gradientClass: string;
    waveColor: string;
  }[] = salesData?.uploaded
    ? [
        {
          key: "total-sales",
          label: "Total Sales",
          value: salesData.total_sales.toLocaleString(),
          fullValue: `${salesData.total_sales.toLocaleString()} transactions`,
          subtext: `${salesData.valid_records.toLocaleString()} dataset records`,
          expandedSubtext: `${salesData.periods_covered} periods covered`,
          badge: salesData.performance.latest_period ?? "Transactions",
          badgeClass: "bg-[#EADBE7]/85 text-[#502D55]",
          icon: ShoppingBag,
          tint: "bg-[#EADBE7] text-[#502D55]",
          gradientClass: "from-transparent via-transparent to-[#EADBE7]/35",
          waveColor: "#EADBE7",
        },
        ...(salesData.capabilities.revenue_available &&
        salesData.total_revenue !== null
          ? [
              {
                key: "total-revenue",
                label: "Total Revenue",
                value: formatCompactCurrency(salesData.total_revenue),
                fullValue: formatCurrency(salesData.total_revenue),
                subtext: salesData.performance.best_period
                  ? `Peak: ${salesData.performance.best_period}`
                  : "Dataset gross revenue",
                expandedSubtext: "Full recorded revenue",
                badge:
                  salesData.performance.revenue_growth_pct !== null
                    ? `Period ${formatGrowth(salesData.performance.revenue_growth_pct)}`
                    : "Gross",
                badgeClass:
                  salesData.performance.revenue_growth_pct !== null &&
                  salesData.performance.revenue_growth_pct < 0
                    ? "bg-[#F3DDE9] text-[#7A355B]"
                    : "bg-[#EADBE7]/85 text-[#502D55]",
                icon: DollarSign,
                tint: "bg-[#F6DBC0] text-[#502D55]",
                gradientClass:
                  "from-transparent via-transparent to-[#F6DBC0]/40",
                waveColor: "#F6DBC0",
              },
            ]
          : []),
        ...(salesData.profit_available && salesData.total_profit !== null
          ? [
              {
                key: "total-profit",
                label: "Total Profit",
                value: formatCompactCurrency(salesData.total_profit),
                fullValue: formatCurrency(salesData.total_profit),
                subtext:
                  salesData.profit_margin_pct !== null
                    ? `${salesData.profit_margin_pct}% net profit margin`
                    : "Dataset net profit",
                expandedSubtext: "Full recorded profit",
                badge:
                  salesData.profit_margin_pct !== null
                    ? `${salesData.profit_margin_pct}% margin`
                    : "Net",
                badgeClass:
                  salesData.profit_margin_pct !== null &&
                  salesData.profit_margin_pct > 0
                    ? "bg-[#E2EFE6] text-[#265A3A]"
                    : "bg-[#EADBE7]/85 text-[#502D55]",
                icon: TrendingUp,
                tint: "bg-[#EADBE7] text-[#502D55]",
                gradientClass:
                  "from-transparent via-transparent to-[#EADBE7]/35",
                waveColor: "#E4D3DF",
              },
            ]
          : []),
        ...(salesData.capabilities.units_available &&
        salesData.total_units_sold !== null
          ? [
              {
                key: "total-units",
                label: "Total Units Sold",
                value: salesData.total_units_sold.toLocaleString(),
                fullValue: `${salesData.total_units_sold.toLocaleString()} units`,
                subtext: `${
                  salesData.granularity === "daily" ? "Daily" : "Monthly"
                } volume tracked`,
                expandedSubtext: `${salesData.valid_records.toLocaleString()} valid rows`,
                badge: `${salesData.periods_covered} periods`,
                badgeClass: "bg-[#EADBE7]/85 text-[#502D55]",
                icon: Package,
                tint: "bg-[#F6DBC0] text-[#502D55]",
                gradientClass:
                  "from-transparent via-transparent to-[#F6DBC0]/40",
                waveColor: "#F6DBC0",
              },
            ]
          : []),
        ...(salesData.average_order_value !== null
          ? [
              {
                key: "aov",
                label: "Average Order Value",
                value:
                  Math.abs(salesData.average_order_value) >= 1_000
                    ? formatCompactCurrency(salesData.average_order_value)
                    : formatCurrency(salesData.average_order_value),
                fullValue: formatCurrency(salesData.average_order_value),
                subtext: "Per transaction average",
                expandedSubtext: `${salesData.valid_records.toLocaleString()} orders averaged`,
                badge: `${salesData.valid_records} rows`,
                badgeClass: "bg-[#EADBE7]/85 text-[#502D55]",
                icon: BarChart3,
                tint: "bg-[#EADBE7] text-[#502D55]",
                gradientClass:
                  "from-transparent via-transparent to-[#EADBE7]/35",
                waveColor: "#EADBE7",
              },
            ]
          : []),
        ...(salesData.capabilities.product_available &&
        salesData.performance.top_product
          ? [
              {
                key: "top-product",
                label: "Top Performing Product",
                value: salesData.performance.top_product,
                fullValue: salesData.performance.top_product,
                subtext: "Top performer",
                expandedSubtext: "Full product name",
                badge: formatCompactCurrency(
                  salesData.performance.top_product_revenue,
                ),
                fullBadge: formatCurrency(
                  salesData.performance.top_product_revenue,
                ),
                badgeClass: "bg-[#EADBE7]/85 text-[#502D55]",
                icon: Award,
                tint: "bg-[#F6DBC0] text-[#502D55]",
                gradientClass:
                  "from-transparent via-transparent to-[#F6DBC0]/40",
                waveColor: "#F6DBC0",
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className="min-w-0 space-y-5 pt-1">
      {/* Hidden shared file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
        onChange={onInputChange}
        className="sr-only"
      />

      {/* Section Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)] lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold tracking-tight text-[#2B1D2B]">
              Sales Performance &amp; Dataset Analytics
            </h3>
            {salesData?.uploaded ? (
              <>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#EADBE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#502D55]">
                  <CheckCircle2 size={12} className="text-[#935073]" />
                  {salesData.dataset_name}
                </span>
                <span className="rounded-full border border-[#F6DBC0] bg-[#F6DBC0]/65 px-2.5 py-0.5 text-[11px] font-semibold text-[#502D55]">
                  {salesData.valid_records.toLocaleString()} records
                </span>
              </>
            ) : (
              <span className="rounded-full border border-[#E9DCD5] bg-[#F8F4E9] px-2.5 py-0.5 text-[11px] font-semibold text-[#765F76]">
                Awaiting Dataset Upload
              </span>
            )}
          </div>
          <p className="text-xs text-[#765F76]">
            {salesData?.uploaded
              ? `All KPIs, charts, filters, and ML predictions below are calculated directly from ${salesData.dataset_name}.`
              : "Upload a CSV or Excel (.xlsx, .xls) sales dataset to generate real-time analytics and forecasts."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={previewLoading || uploading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#935073] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#502D55] disabled:opacity-60"
          >
            <Upload size={14} />
            {salesData?.uploaded ? "Replace Dataset" : "Upload Dataset"}
          </button>

          {salesData?.uploaded && (
            <>
              <button
                type="button"
                onClick={() => void loadSalesAnalytics()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED] disabled:opacity-60"
              >
                <RefreshCw
                  size={14}
                  className={loading ? "animate-spin" : ""}
                />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => void handleRemoveDataset()}
                disabled={removing}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-2 text-xs font-medium text-[#935073] transition hover:bg-[#F0E5ED] hover:text-[#502D55] disabled:opacity-60"
              >
                <Trash2 size={14} />
                {removing ? "Removing…" : "Remove Dataset"}
              </button>
              {onOpenPrediction && (
                <button
                  type="button"
                  onClick={onOpenPrediction}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#502D55] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#935073]"
                >
                  <Sparkles size={14} />
                  Open Sales Prediction
                  <ArrowRight size={13} />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Upload Error Alert */}
      {uploadError && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-4 py-3 text-sm text-[#502D55]"
        >
          <AlertCircle size={17} className="mt-0.5 shrink-0 text-[#935073]" />
          <span className="min-w-0 flex-1">{uploadError}</span>
          <button
            type="button"
            aria-label="Dismiss upload error"
            onClick={() => setUploadError("")}
            className="rounded-lg p-1 text-[#765F76] hover:bg-[#F0E5ED]"
          >
            <X size={14} />
          </button>
        </p>
      )}

      {/* Initial Empty Upload State OR Replace Dropzone + Dataset Preview */}
      {(!salesData?.uploaded || showDropzone || preview || previewLoading) &&
        !loading && (
          <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-6 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
            {preview ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E9DCD5] pb-4">
                  <div className="flex items-start gap-3">
                    <div className="rounded-xl bg-[#EADBE7]/75 p-2.5 text-[#502D55]">
                      <FileSpreadsheet size={20} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="truncate text-base font-semibold text-[#2B1D2B]">
                        Preview: {preview.filename}
                      </h4>
                      <p className="mt-0.5 text-xs text-[#765F76]">
                        Format: {preview.file_format}
                        {preview.sheet_name
                          ? ` · Sheet: ${preview.sheet_name}`
                          : ""}{" "}
                        · {preview.valid_rows.toLocaleString()} valid rows (
                        {preview.skipped_rows} skipped)
                        {preview.date_bounds.min_date &&
                        preview.date_bounds.max_date
                          ? ` · ${preview.date_bounds.min_date} to ${preview.date_bounds.max_date}`
                          : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPreview(null);
                        setSelectedFile(null);
                        setShowDropzone(false);
                      }}
                      disabled={uploading}
                      className="rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3.5 py-2 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED] disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                      className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9] px-3.5 py-2 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED] disabled:opacity-50"
                    >
                      Choose Another File
                    </button>
                    <button
                      type="button"
                      onClick={() => void confirmProcessDataset()}
                      disabled={uploading}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#935073] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#502D55] disabled:opacity-60"
                    >
                      {uploading ? (
                        <LoaderCircle size={14} className="animate-spin" />
                      ) : (
                        <CheckCircle2 size={14} />
                      )}
                      {uploading
                        ? "Processing Dataset…"
                        : "Process & Generate Dashboard"}
                    </button>
                  </div>
                </div>

                {/* Detected Capabilities */}
                <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
                  <span className="rounded-full bg-[#EADBE7] px-2.5 py-1 text-[#502D55]">
                    Date: {preview.detected_fields.sale_date}
                  </span>
                  {preview.detected_fields.revenue && (
                    <span className="rounded-full bg-[#EADBE7] px-2.5 py-1 text-[#502D55]">
                      Revenue: {preview.detected_fields.revenue}
                    </span>
                  )}
                  {preview.capabilities.profit_available && (
                    <span className="rounded-full bg-[#F6DBC0] px-2.5 py-1 text-[#502D55]">
                      Profit / Cost Detected
                    </span>
                  )}
                  {preview.capabilities.product_available && (
                    <span className="rounded-full bg-[#F8F4E9] px-2.5 py-1 text-[#2B1D2B] border border-[#E9DCD5]">
                      Product Detected
                    </span>
                  )}
                  {preview.capabilities.category_available && (
                    <span className="rounded-full bg-[#F8F4E9] px-2.5 py-1 text-[#2B1D2B] border border-[#E9DCD5]">
                      Category Detected
                    </span>
                  )}
                  {preview.capabilities.salesperson_available && (
                    <span className="rounded-full bg-[#F8F4E9] px-2.5 py-1 text-[#2B1D2B] border border-[#E9DCD5]">
                      Salesperson Detected
                    </span>
                  )}
                  {preview.capabilities.region_available && (
                    <span className="rounded-full bg-[#F8F4E9] px-2.5 py-1 text-[#2B1D2B] border border-[#E9DCD5]">
                      Region Detected
                    </span>
                  )}
                </div>

                {preview.warnings.length > 0 && (
                  <div className="space-y-1 rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/40 p-3 text-xs text-[#502D55]">
                    {preview.warnings.map((warn) => (
                      <p key={warn}>• {warn}</p>
                    ))}
                  </div>
                )}

                {preview.sample_rows.length > 0 && (
                  <div className="overflow-x-auto rounded-xl border border-[#E9DCD5]">
                    <table className="w-full min-w-[600px] text-left text-xs">
                      <thead className="bg-[#EADBE7]/55 text-[#502D55]">
                        <tr>
                          {preview.columns.map((col) => (
                            <th key={col} className="px-3 py-2 font-semibold">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E9DCD5]/70 bg-[#FFFCF7] text-[#2B1D2B]">
                        {preview.sample_rows.map((row, idx) => (
                          <tr key={idx} className="hover:bg-[#F0E5ED]/55">
                            {preview.columns.map((col) => (
                              <td
                                key={col}
                                className="max-w-44 truncate px-3 py-2"
                              >
                                {row[col] || "—"}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              <div
                onDragEnter={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={(event) => {
                  if (
                    !event.currentTarget.contains(
                      event.relatedTarget as Node | null,
                    )
                  ) {
                    setDragging(false);
                  }
                }}
                onDrop={onDrop}
                className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
                  dragging
                    ? "border-[#935073] bg-[#EADBE7]/45"
                    : "border-[#E9DCD5] bg-[#F8F4E9]/65 hover:border-[#935073]"
                }`}
              >
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EADBE7]/80 text-[#502D55]">
                  {previewLoading ? (
                    <LoaderCircle size={26} className="animate-spin" />
                  ) : (
                    <Upload size={26} />
                  )}
                </div>
                <h4 className="mt-4 text-lg font-bold text-[#2B1D2B]">
                  {previewLoading
                    ? "Validating your sales dataset…"
                    : "Welcome! Upload Your Sales Dataset"}
                </h4>
                <p className="mt-1.5 max-w-xl text-sm text-[#765F76]">
                  Drag and drop a sales file here or click &ldquo;Upload
                  Dataset&rdquo; to preview your columns and dynamically generate
                  revenue, profit, product, salesperson, and ML forecast
                  analytics.
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs font-semibold">
                  <span className="rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-1 text-[#502D55]">
                    .CSV
                  </span>
                  <span className="rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-1 text-[#502D55]">
                    .XLSX
                  </span>
                  <span className="rounded-full border border-[#E9DCD5] bg-[#FFFCF7] px-3 py-1 text-[#502D55]">
                    .XLS
                  </span>
                  <span className="text-xs font-normal text-[#765F76]">
                    Required: date + revenue (or unit_price &amp; units_sold)
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={previewLoading}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#935073] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#502D55] disabled:opacity-60"
                >
                  <Upload size={16} />
                  Upload Dataset
                </button>
              </div>
            )}
          </section>
        )}

      {error && (
        <p
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-4 py-3 text-sm text-[#502D55]"
        >
          <AlertCircle size={16} className="shrink-0 text-[#935073]" />
          <span>{error}</span>
        </p>
      )}

      {loading && !salesData ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] py-12 text-sm text-[#765F76]">
          <LoaderCircle size={18} className="animate-spin text-[#935073]" />
          Checking dataset workspace…
        </div>
      ) : salesData?.uploaded && !preview ? (
        <>
          {/* Dynamic Dataset Filters */}
          <div className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-4 shadow-[0_4px_16px_-12px_rgba(80,45,85,0.14)]">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <label className="block space-y-1 text-[11px] font-medium text-[#765F76]">
                <span className="inline-flex items-center gap-1">
                  <Calendar size={12} /> Start Date
                </span>
                <input
                  type="date"
                  aria-label="Filter start date"
                  value={startDate}
                  min={salesData.date_bounds.min_date ?? undefined}
                  max={endDate || salesData.date_bounds.max_date || undefined}
                  onChange={(event) => setStartDate(event.target.value)}
                  className={filterInputClasses}
                />
              </label>

              <label className="block space-y-1 text-[11px] font-medium text-[#765F76]">
                <span className="inline-flex items-center gap-1">
                  <Calendar size={12} /> End Date
                </span>
                <input
                  type="date"
                  aria-label="Filter end date"
                  value={endDate}
                  min={startDate || salesData.date_bounds.min_date || undefined}
                  max={salesData.date_bounds.max_date ?? undefined}
                  onChange={(event) => setEndDate(event.target.value)}
                  className={filterInputClasses}
                />
              </label>

              {salesData.capabilities.product_available && (
                <label className="block space-y-1 text-[11px] font-medium text-[#765F76]">
                  <span>Product</span>
                  <select
                    aria-label="Filter sales analytics by product"
                    value={productFilter}
                    onChange={(event) => setProductFilter(event.target.value)}
                    className={filterInputClasses}
                  >
                    <option value="">All products</option>
                    {salesData.filters.products.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {salesData.capabilities.category_available && (
                <label className="block space-y-1 text-[11px] font-medium text-[#765F76]">
                  <span>Category</span>
                  <select
                    aria-label="Filter sales analytics by category"
                    value={categoryFilter}
                    onChange={(event) => setCategoryFilter(event.target.value)}
                    className={filterInputClasses}
                  >
                    <option value="">All categories</option>
                    {salesData.filters.categories.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {salesData.capabilities.salesperson_available && (
                <label className="block space-y-1 text-[11px] font-medium text-[#765F76]">
                  <span>Salesperson</span>
                  <select
                    aria-label="Filter sales analytics by salesperson"
                    value={salespersonFilter}
                    onChange={(event) =>
                      setSalespersonFilter(event.target.value)
                    }
                    className={filterInputClasses}
                  >
                    <option value="">All salespeople</option>
                    {salesData.filters.salespeople.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {salesData.capabilities.region_available && (
                <label className="block space-y-1 text-[11px] font-medium text-[#765F76]">
                  <span>Region</span>
                  <select
                    aria-label="Filter sales analytics by region"
                    value={regionFilter}
                    onChange={(event) => setRegionFilter(event.target.value)}
                    className={filterInputClasses}
                  >
                    <option value="">All regions</option>
                    {salesData.filters.regions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {hasFilters && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E9DCD5]/70 pt-2.5 text-xs text-[#765F76]">
                <span>
                  Filtered window: {salesData.active_date_start ?? "—"} to{" "}
                  {salesData.active_date_end ?? "—"} ({salesData.valid_records}{" "}
                  records)
                </span>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="rounded-xl border border-[#E9DCD5] bg-[#F8F4E9] px-3 py-1 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED]"
                >
                  Reset filters
                </button>
              </div>
            )}
          </div>

          {/* Equal-Height Dynamic KPI Grid */}
          <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {kpiCards.map((card) => {
              const Icon = card.icon;
              const isExpanded = Boolean(expandedKpis[card.key]);
              const shownValue = isExpanded ? card.fullValue : card.value;
              const shownBadge =
                isExpanded && card.fullBadge ? card.fullBadge : card.badge;
              const valueSizeClass =
                card.key === "top-product" && !isExpanded
                  ? "text-lg sm:text-xl"
                  : isExpanded && shownValue.length > 20
                    ? "text-base sm:text-lg"
                    : "text-2xl sm:text-[28px]";

              return (
                <button
                  key={card.key}
                  type="button"
                  aria-expanded={isExpanded}
                  title={card.fullValue}
                  onClick={() => toggleKpiCard(card.key)}
                  className={`group relative flex h-full min-h-[152px] w-full min-w-0 cursor-pointer flex-col overflow-hidden rounded-2xl border bg-[#FFFCF7] p-5 text-left shadow-[0_8px_24px_-14px_rgba(80,45,85,0.18)] transition hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-14px_rgba(80,45,85,0.24)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#935073] ${
                    isExpanded
                      ? "border-[#935073] ring-1 ring-[#935073]/25"
                      : "border-[#E9DCD5] hover:border-[#935073]/60"
                  }`}
                >
                  {/* Soft pastel gradient wash */}
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${card.gradientClass}`}
                  />

                  {/* Decorative rising wave pattern */}
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 260 68"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute right-0 bottom-0 h-16 w-[88%]"
                  >
                    <path
                      d="M0,68 L0,54 C42,50 66,34 106,38 C142,42 162,22 198,26 C226,29 242,12 260,6 L260,68 Z"
                      fill={card.waveColor}
                      fillOpacity="0.48"
                    />
                    <path
                      d="M36,68 L36,58 C84,54 114,42 154,46 C188,49 214,32 260,22 L260,68 Z"
                      fill={card.waveColor}
                      fillOpacity="0.3"
                    />
                  </svg>

                  <div className="relative z-10 flex h-full w-full min-w-0 flex-col">
                    {/* Top zone: icon, title, badge */}
                    <div className="flex w-full min-w-0 shrink-0 items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${card.tint}`}
                        >
                          <Icon size={18} />
                        </div>
                        <span className="min-w-0 truncate text-xs font-semibold text-[#2B1D2B]/85 sm:text-[13px]">
                          {card.label}
                        </span>
                      </div>
                      <span
                        title={card.fullBadge ?? card.badge}
                        className={`max-w-[125px] shrink-0 truncate rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${card.badgeClass}`}
                      >
                        {shownBadge}
                      </span>
                    </div>

                    {/* Middle zone: prominent KPI value aligned at uniform vertical offset */}
                    <div className="mt-3 flex min-h-[34px] min-w-0 items-center">
                      <p
                        title={card.fullValue}
                        className={`w-full ${
                          isExpanded
                            ? "whitespace-normal break-words leading-snug"
                            : "truncate leading-tight"
                        } font-bold tracking-tight text-[#2B1D2B] ${valueSizeClass}`}
                      >
                        {shownValue}
                      </p>
                    </div>

                    {/* Bottom zone: subtle data indicator + consistent Details link */}
                    <div className="mt-auto flex min-h-[24px] w-full items-center justify-between gap-2 pt-3 text-[11px]">
                      <span className="min-w-0 truncate font-medium text-[#765F76]">
                        {isExpanded ? card.expandedSubtext : card.subtext}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#502D55] transition group-hover:text-[#935073]">
                        <span>{isExpanded ? "Compact" : "Details"}</span>
                        <ArrowRight size={12} />
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Row 1: Line Chart (Sales Trends) + Area Chart (Revenue Trends) */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <ChartCard
              title="Sales Volume Trend (Line Chart)"
              subtitle={`${
                salesData.granularity === "daily" ? "Daily" : "Monthly"
              } ${salesData.capabilities.units_available ? "units sold" : "transactions"}`}
              badge={`${salesData.periods_covered} ${
                salesData.granularity === "daily" ? "days" : "months"
              }`}
            >
              <SalesLineChart
                data={salesData.time_series}
                useUnits={salesData.capabilities.units_available}
                granularity={salesData.granularity}
              />
            </ChartCard>

            <ChartCard
              title="Revenue Trends Over Time (Area Chart)"
              subtitle={
                salesData.performance.best_period
                  ? `Best period: ${salesData.performance.best_period} (${formatCompactCurrency(salesData.performance.best_period_revenue)})`
                  : "Chronological revenue progression"
              }
              badge={formatGrowth(salesData.performance.revenue_growth_pct)}
            >
              <RevenueAreaChart
                data={salesData.time_series}
                profitAvailable={salesData.profit_available}
              />
            </ChartCard>
          </div>

          {/* Row 2: Product Bar Chart + Category Donut Chart (conditional) */}
          {(salesData.capabilities.product_available ||
            salesData.capabilities.category_available) && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {salesData.capabilities.product_available && (
                <ChartCard
                  title="Product-wise Sales Comparison (Bar Chart)"
                  subtitle="Top products compared by total revenue"
                  badge={`${salesData.product_breakdown.length} products`}
                >
                  <ProductBarChart
                    products={salesData.product_breakdown}
                    profitAvailable={salesData.profit_available}
                  />
                </ChartCard>
              )}

              {salesData.capabilities.category_available && (
                <ChartCard
                  title="Category-wise Sales Distribution (Donut Chart)"
                  subtitle="Revenue share across product categories"
                  badge={`${salesData.category_breakdown.length} categories`}
                >
                  <CategoryDonutChart
                    categories={salesData.category_breakdown}
                  />
                </ChartCard>
              )}
            </div>
          )}

          {/* Row 3: Salesperson Horizontal Bar Chart + Sales vs Profit Scatter Plot (conditional) */}
          {(salesData.capabilities.salesperson_available ||
            (salesData.profit_available &&
              salesData.scatter_points.length > 0)) && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {salesData.capabilities.salesperson_available && (
                <ChartCard
                  title="Salesperson Performance (Horizontal Bar)"
                  subtitle="Revenue, deal count, and average deal value by representative"
                  badge={salesData.performance.top_salesperson ?? undefined}
                >
                  <SalespersonHorizontalBars
                    salespeople={salesData.salesperson_breakdown}
                    profitAvailable={salesData.profit_available}
                  />
                </ChartCard>
              )}

              {salesData.profit_available &&
                salesData.scatter_points.length > 0 && (
                  <ChartCard
                    title="Sales vs. Profit Relationship (Scatter Plot)"
                    subtitle="Transaction-level revenue vs. net profit margin spread"
                    badge={
                      salesData.profit_margin_pct !== null
                        ? `${salesData.profit_margin_pct}% avg margin`
                        : undefined
                    }
                  >
                    <SalesProfitScatterPlot points={salesData.scatter_points} />
                  </ChartCard>
                )}
            </div>
          )}

          {/* Row 4: Month × Category Heatmap (conditional) */}
          {salesData.heatmap && (
            <ChartCard
              title="Sales Performance Heatmap (Month × Category)"
              subtitle="Monthly revenue intensity across product categories"
              badge={`${salesData.heatmap.categories.length} × ${salesData.heatmap.months.length}`}
            >
              <MonthCategoryHeatmap heatmap={salesData.heatmap} />
            </ChartCard>
          )}
        </>
      ) : null}
    </div>
  );
}
