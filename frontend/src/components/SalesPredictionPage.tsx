import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  DollarSign,
  LineChart,
  LoaderCircle,
  Package,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  predictSales,
  type SalesPredictionResponse,
} from "../services/salesService";

function formatCurrency(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatGrowth(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return "—";
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

function formatTargetLabel(target: string): string {
  if (target === "units_sold") return "Sales Volume (Units)";
  if (target === "sales_deals") return "Sales Volume (Deals)";
  if (target === "revenue") return "Revenue (USD)";
  if (target === "profit") return "Profit (USD)";
  return target;
}

const fieldClasses =
  "violet-dusk-input h-10 w-full rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3 text-sm text-[#2B1D2B] outline-none focus:border-[#935073] focus:ring-2 focus:ring-[#EADBE7]";

function ForecastChart({
  data,
  metric,
}: {
  data: SalesPredictionResponse;
  metric: "revenue" | "units";
}) {
  const history = data.historical_series;
  const forecasts = data.forecasts;
  const totalPoints = history.length + forecasts.length;
  if (totalPoints === 0) {
    return null;
  }

  const histActual = history.map((p) =>
    metric === "revenue" ? p.actual_revenue : p.actual_units,
  );
  const histPred = history.map((p) =>
    metric === "revenue" ? p.predicted_revenue : p.predicted_units,
  );
  const fcPred = forecasts.map((p) =>
    metric === "revenue" ? p.predicted_revenue : p.predicted_units,
  );
  const fcLow = forecasts.map((p) =>
    metric === "revenue" ? p.revenue_lower : p.units_lower,
  );
  const fcHigh = forecasts.map((p) =>
    metric === "revenue" ? p.revenue_upper : p.units_upper,
  );

  const maxVal = Math.max(1, ...histActual, ...histPred, ...fcHigh);
  const width = 760;
  const height = 240;
  const padX = 24;
  const padTop = 20;
  const padBottom = 34;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const toXY = (index: number, val: number) => {
    const x =
      totalPoints === 1
        ? padX + plotW / 2
        : padX + (index / (totalPoints - 1)) * plotW;
    const y = padTop + plotH - (Math.max(0, val) / maxVal) * plotH;
    return [x, y] as const;
  };

  const actualCoords = histActual.map((val, idx) => toXY(idx, val));
  const testStartIndex = history.findIndex((p) => p.split === "test");
  const evalCoords =
    testStartIndex >= 0
      ? histPred
          .slice(testStartIndex)
          .map((val, offset) => toXY(testStartIndex + offset, val))
      : [];

  const fcCoords = fcPred.map((val, idx) => toXY(history.length + idx, val));
  const fcJoin =
    actualCoords.length > 0 ? [actualCoords[actualCoords.length - 1], ...fcCoords] : fcCoords;

  const upperBandCoords = fcHigh.map((val, idx) =>
    toXY(history.length + idx, val),
  );
  const lowerBandCoords = fcLow
    .map((val, idx) => toXY(history.length + idx, val))
    .reverse();
  const bandPolygon = [...upperBandCoords, ...lowerBandCoords]
    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");

  const dividerX =
    actualCoords.length > 0 && fcCoords.length > 0
      ? (actualCoords[actualCoords.length - 1][0] + fcCoords[0][0]) / 2
      : null;

  const formatPointVal = (val: number) =>
    metric === "revenue" ? formatCurrency(val) : `${Math.round(val)} units`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#765F76]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#2B1D2B]">
            <span className="h-2.5 w-2.5 rounded-full bg-[#502D55]" />
            Historical Actuals
          </span>
          {evalCoords.length > 0 && (
            <span className="inline-flex items-center gap-1.5 font-medium text-[#2B1D2B]">
              <span className="h-0.5 w-4 bg-[#765F76]" />
              Test Holdout Fit
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 font-medium text-[#2B1D2B]">
            <span className="h-2.5 w-2.5 rounded-full bg-[#935073]" />
            Future Forecast (95% band)
          </span>
        </div>
        <span>Scale max: {formatPointVal(maxVal)}</span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Historical actuals and future ML forecast chart"
        className="h-56 w-full overflow-hidden"
      >
        {[0.25, 0.5, 0.75, 1].map((fraction) => {
          const y = padTop + plotH * (1 - fraction);
          return (
            <line
              key={fraction}
              x1={padX}
              x2={width - padX}
              y1={y}
              y2={y}
              stroke="var(--vd-border)"
              strokeDasharray="3 3"
              strokeWidth="0.9"
            />
          );
        })}

        {dividerX !== null && (
          <line
            x1={dividerX}
            x2={dividerX}
            y1={padTop}
            y2={padTop + plotH}
            stroke="#935073"
            strokeOpacity="0.45"
            strokeDasharray="4 4"
            strokeWidth="1.2"
          />
        )}

        {bandPolygon && (
          <polygon points={bandPolygon} fill="#935073" fillOpacity="0.16" />
        )}

        <polyline
          points={actualCoords
            .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
            .join(" ")}
          fill="none"
          stroke="var(--vd-chart-dot)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {evalCoords.length > 1 && (
          <polyline
            points={evalCoords
              .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
              .join(" ")}
            fill="none"
            stroke="#765F76"
            strokeWidth="2"
            strokeDasharray="3 3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        <polyline
          points={fcJoin
            .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
            .join(" ")}
          fill="none"
          stroke="#935073"
          strokeWidth="2.8"
          strokeDasharray="6 4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {actualCoords.map(([x, y], idx) => (
          <circle
            key={`act-${history[idx].month}`}
            cx={x}
            cy={y}
            r="3"
            fill="var(--vd-chart-dot)"
          >
            <title>{`${history[idx].label} (${history[idx].split}): ${formatPointVal(histActual[idx])}`}</title>
          </circle>
        ))}

        {fcCoords.map(([x, y], idx) => (
          <circle
            key={`fc-${forecasts[idx].month}`}
            cx={x}
            cy={y}
            r="3.8"
            fill="#935073"
          >
            <title>
              {`${forecasts[idx].label} Forecast: ${formatPointVal(fcPred[idx])} (95% CI: ${formatPointVal(fcLow[idx])} – ${formatPointVal(fcHigh[idx])})`}
            </title>
          </circle>
        ))}
      </svg>

      <div className="flex items-center justify-between px-1 text-[11px] font-medium text-[#765F76]">
        <span>{history[0]?.label}</span>
        <span>
          {history[history.length - 1]?.label} → {forecasts[0]?.label}
        </span>
        <span>{forecasts[forecasts.length - 1]?.label}</span>
      </div>
    </div>
  );
}

export default function SalesPredictionPage({
  searchQuery = "",
  onOpenDashboard,
}: {
  searchQuery?: string;
  onOpenDashboard?: () => void;
}) {
  const [horizonMonths, setHorizonMonths] = useState(6);
  const [productName, setProductName] = useState("");
  const [productCategory, setProductCategory] = useState("");
  const [region, setRegion] = useState("");
  const [chartMetric, setChartMetric] = useState<"revenue" | "units">("revenue");

  const [prediction, setPrediction] = useState<SalesPredictionResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const runPrediction = useCallback(
    async (params: {
      horizon: number;
      product: string;
      category: string;
      regionValue: string;
    }) => {
      setLoading(true);
      setError("");
      try {
        const result = await predictSales({
          horizon_months: params.horizon,
          product_name: params.product || null,
          product_category: params.category || null,
          region: params.regionValue || null,
        });
        setPrediction(result);
      } catch (predictError) {
        setError(
          predictError instanceof Error
            ? predictError.message
            : "Unable to run sales prediction.",
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      void runPrediction({
        horizon: 6,
        product: "",
        category: "",
        regionValue: "",
      });
    });
    return () => {
      active = false;
    };
  }, [runPrediction]);

  const filteredForecasts = useMemo(() => {
    const items = prediction?.forecasts ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.month.toLowerCase().includes(q),
    );
  }, [prediction, searchQuery]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runPrediction({
      horizon: horizonMonths,
      product: productName,
      category: productCategory,
      regionValue: region,
    });
  }

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold tracking-tight text-[#2B1D2B]">
            Sales Prediction &amp; Revenue Forecasting
          </h2>
          <p className="mt-0.5 text-sm text-[#765F76]">
            Time-series machine learning trained directly on your uploaded sales
            dataset with out-of-sample evaluation
          </p>
        </div>

        <div className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl border border-[#E9DCD5] bg-[#FFFCF7] px-3.5 py-2 text-xs font-medium text-[#2B1D2B] shadow-[0_2px_10px_-6px_rgba(80,45,85,0.14)] sm:self-auto">
          <LineChart size={14} className="text-[#935073]" />
          <span>{prediction?.months_analyzed ?? 0} months analyzed</span>
          <span className="text-[#E9DCD5]">|</span>
          <span className="text-[#765F76]">Horizon: {horizonMonths} mo</span>
        </div>
      </div>

      {prediction?.uploaded && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F6DBC0] bg-[#F6DBC0]/45 px-4 py-2.5 text-xs text-[#502D55]">
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 size={14} className="shrink-0 text-[#935073]" />
            Active uploaded dataset: {prediction.dataset_name}
          </span>
          <span className="rounded-full bg-[#EADBE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#502D55]">
            {prediction.algorithm}
          </span>
        </div>
      )}

      {/* Forecasting controls */}
      <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1fr_auto]"
        >
          <label className="block space-y-1 text-xs font-medium text-[#2B1D2B]">
            Forecast horizon
            <select
              aria-label="Forecast horizon"
              value={horizonMonths}
              onChange={(event) => setHorizonMonths(Number(event.target.value))}
              className={fieldClasses}
            >
              <option value={3}>Next 3 months</option>
              <option value={6}>Next 6 months</option>
              <option value={9}>Next 9 months</option>
              <option value={12}>Next 12 months</option>
            </select>
          </label>

          <label className="block space-y-1 text-xs font-medium text-[#2B1D2B]">
            Product (optional)
            <select
              aria-label="Filter forecast by product"
              value={productName}
              onChange={(event) => setProductName(event.target.value)}
              className={fieldClasses}
            >
              <option value="">All products</option>
              {(prediction?.available_filters.products ?? []).map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs font-medium text-[#2B1D2B]">
            Category (optional)
            <select
              aria-label="Filter forecast by category"
              value={productCategory}
              onChange={(event) => setProductCategory(event.target.value)}
              className={fieldClasses}
            >
              <option value="">All categories</option>
              {(prediction?.available_filters.categories ?? []).map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs font-medium text-[#2B1D2B]">
            Region (optional)
            <select
              aria-label="Filter forecast by region"
              value={region}
              onChange={(event) => setRegion(event.target.value)}
              className={fieldClasses}
            >
              <option value="">All regions</option>
              {(prediction?.available_filters.regions ?? []).map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#935073] px-4 text-sm font-medium text-white shadow-xs transition hover:bg-[#502D55] disabled:opacity-60 xl:w-auto"
            >
              {loading ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <Sparkles size={16} />
              )}
              {loading ? "Training…" : "Run Prediction"}
            </button>
          </div>
        </form>
      </section>

      {error && (
        <p
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[#935073]/30 bg-[#EADBE7]/60 px-4 py-3 text-sm text-[#502D55]"
        >
          <AlertCircle size={16} className="shrink-0 text-[#935073]" />
          <span>{error}</span>
        </p>
      )}

      {loading && !prediction ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] py-16 text-sm text-[#765F76]">
          <LoaderCircle size={18} className="animate-spin text-[#935073]" />
          Preprocessing dataset and training ML model…
        </div>
      ) : prediction && !prediction.uploaded ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-6 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-[#EADBE7]/75 p-2.5 text-[#502D55]">
              <AlertCircle size={20} />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#2B1D2B]">
                No Sales Dataset Uploaded
              </h3>
              <p className="mt-1 text-sm text-[#765F76]">
                {prediction.limitation_reason}
              </p>
            </div>
          </div>
          {onOpenDashboard && (
            <button
              type="button"
              onClick={onOpenDashboard}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#935073] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#502D55]"
            >
              Go to Dashboard Upload
            </button>
          )}
        </div>
      ) : prediction && !prediction.supported ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-[#F6DBC0] bg-[#FFFCF7] p-6 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)] sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-[#F6DBC0]/75 p-2.5 text-[#502D55]">
              <AlertCircle size={20} />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#2B1D2B]">
                Insufficient historical depth for this filter
              </h3>
              <p className="mt-1 text-sm text-[#765F76]">
                {prediction.limitation_reason}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setProductName("");
              setProductCategory("");
              setRegion("");
              void runPrediction({
                horizon: horizonMonths,
                product: "",
                category: "",
                regionValue: "",
              });
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#E9DCD5] bg-[#F8F4E9] px-3.5 py-2 text-xs font-medium text-[#502D55] transition hover:bg-[#F0E5ED]"
          >
            <RefreshCw size={14} />
            Reset to full dataset
          </button>
        </div>
      ) : prediction ? (
        <>
          {/* Forecast Summary KPI Row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EADBE7]/75 text-[#502D55]">
                    <Package size={20} />
                  </div>
                  <div>
                    <p className="text-2xl font-bold tracking-tight text-[#2B1D2B]">
                      {prediction.total_predicted_units.toLocaleString()}
                    </p>
                    <p className="text-xs font-medium text-[#765F76]">
                      Predicted{" "}
                      {prediction.units_forecast_supported ? "Units" : "Deals"}{" "}
                      ({prediction.horizon_months} mo)
                    </p>
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F6DBC0]/75 text-[#502D55]">
                    <DollarSign size={20} />
                  </div>
                  <div>
                    <p className="text-2xl font-bold tracking-tight text-[#2B1D2B]">
                      {formatCurrency(prediction.total_predicted_revenue)}
                    </p>
                    <p className="text-xs font-medium text-[#765F76]">
                      Forecasted Revenue ({prediction.horizon_months} mo)
                    </p>
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EADBE7]/75 text-[#502D55]">
                    <TrendingUp size={20} />
                  </div>
                  <div>
                    <p className="text-2xl font-bold tracking-tight text-[#2B1D2B]">
                      {prediction.profit_forecast_supported
                        ? formatCurrency(prediction.total_predicted_profit)
                        : "N/A"}
                    </p>
                    <p className="text-xs font-medium text-[#765F76]">
                      {prediction.profit_forecast_supported
                        ? "Forecasted Profit"
                        : "Cost columns unavailable"}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F6DBC0]/75 text-[#502D55]">
                    <BarChart3 size={20} />
                  </div>
                  <div>
                    <p className="text-2xl font-bold tracking-tight text-[#2B1D2B]">
                      {formatGrowth(prediction.expected_monthly_growth_pct)}
                    </p>
                    <p className="text-xs font-medium text-[#765F76]">
                      Avg Forecast vs Last Month
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Forecast Timeline Chart */}
          <section className="rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#2B1D2B]">
                  Historical Fit &amp; Multi-Month Forecast
                </h3>
                <p className="mt-0.5 text-xs text-[#765F76]">
                  Chronological actuals, out-of-sample test fit, and forward ML
                  projection
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-[#E9DCD5] bg-[#F8F4E9] p-1 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setChartMetric("revenue")}
                  className={`rounded-lg px-3 py-1.5 transition ${
                    chartMetric === "revenue"
                      ? "bg-[#935073] text-white"
                      : "text-[#765F76] hover:text-[#2B1D2B]"
                  }`}
                >
                  Revenue ($)
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric("units")}
                  className={`rounded-lg px-3 py-1.5 transition ${
                    chartMetric === "units"
                      ? "bg-[#935073] text-white"
                      : "text-[#765F76] hover:text-[#2B1D2B]"
                  }`}
                >
                  Sales Volume (Units)
                </button>
              </div>
            </div>
            <ForecastChart data={prediction} metric={chartMetric} />
          </section>

          {/* Forecast Table + Model Evaluation */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <section className="min-w-0 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
              <div className="mb-3">
                <h3 className="text-base font-semibold text-[#2B1D2B]">
                  Monthly Sales &amp; Revenue Forecast
                </h3>
                <p className="mt-0.5 text-xs text-[#765F76]">
                  Point estimates with 95% residual confidence bounds
                </p>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#E9DCD5]">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="bg-[#EADBE7]/55 text-[#502D55]">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Month</th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        Predicted Units
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        Forecast Revenue
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        95% Revenue Range
                      </th>
                      {prediction.profit_forecast_supported && (
                        <th className="px-3.5 py-2.5 font-semibold">
                          Forecast Profit
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E9DCD5]/70 bg-[#FFFCF7] text-[#2B1D2B]">
                    {filteredForecasts.map((item) => (
                      <tr
                        key={item.month}
                        className="transition hover:bg-[#F0E5ED]/60"
                      >
                        <td className="px-3.5 py-2.5 font-semibold">
                          {item.label}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span className="font-medium">
                            {item.predicted_units.toLocaleString()}
                          </span>{" "}
                          <span className="text-[#765F76]">
                            ({item.units_lower}–{item.units_upper})
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold text-[#502D55]">
                          {formatCurrency(item.predicted_revenue)}
                        </td>
                        <td className="px-3.5 py-2.5 text-[#765F76]">
                          {formatCurrency(item.revenue_lower)} –{" "}
                          {formatCurrency(item.revenue_upper)}
                        </td>
                        {prediction.profit_forecast_supported && (
                          <td className="px-3.5 py-2.5">
                            {formatCurrency(item.predicted_profit)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="min-w-0 space-y-4 rounded-2xl border border-[#E9DCD5] bg-[#FFFCF7] p-5 shadow-[0_6px_24px_-14px_rgba(80,45,85,0.16)]">
              <div>
                <h3 className="text-base font-semibold text-[#2B1D2B]">
                  Model Evaluation &amp; Feature Weights
                </h3>
                <p className="mt-1 text-xs leading-5 text-[#765F76]">
                  {prediction.algorithm_rationale}
                </p>
              </div>

              <div className="space-y-2.5">
                {prediction.evaluation.map((metric) => (
                  <div
                    key={metric.target}
                    className="rounded-xl border border-[#E9DCD5]/80 bg-[#F8F4E9]/65 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#2B1D2B]">
                        {formatTargetLabel(metric.target)}
                      </span>
                      <span className="rounded-full bg-[#EADBE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#502D55]">
                        Train {metric.train_samples} · Test {metric.test_samples}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                      <div>
                        <p className="text-[11px] text-[#765F76]">MAE</p>
                        <p className="font-semibold text-[#2B1D2B]">
                          {metric.target === "units_sold"
                            ? metric.mae
                            : formatCurrency(metric.mae)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#765F76]">Baseline MAE</p>
                        <p className="font-semibold text-[#765F76]">
                          {metric.target === "units_sold"
                            ? metric.baseline_mae
                            : formatCurrency(metric.baseline_mae)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#765F76]">MAPE</p>
                        <p className="font-semibold text-[#502D55]">
                          {metric.mape_pct !== null ? `${metric.mape_pct}%` : "—"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#765F76]">R² Score</p>
                        <p className="font-semibold text-[#502D55]">
                          {metric.r2_score !== null ? metric.r2_score : "—"}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#765F76]">
                  Standardized Feature Weights
                </h4>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {prediction.feature_weights.map((fw) => (
                    <div
                      key={fw.feature}
                      className="flex items-center justify-between rounded-xl border border-[#E9DCD5]/75 bg-[#FFFCF7] px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-[#2B1D2B]">
                        {fw.feature}
                      </span>
                      <span className="text-[#765F76]">
                        Rev {fw.revenue_coefficient >= 0 ? "+" : ""}
                        {fw.revenue_coefficient}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
