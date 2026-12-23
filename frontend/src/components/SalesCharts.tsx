import {
  formatCompactCurrency,
  formatCurrency,
  type CategorySalesMetric,
  type ProductSalesMetric,
  type SalesHeatmapData,
  type SalesTimeSeriesPoint,
  type SalespersonPerformanceMetric,
  type ScatterPlotPoint,
} from "../services/salesService";

const PALETTE = ["#502D55", "#935073", "#D9A48F", "#EADBE7", "#765F76", "#F6DBC0"];

function formatCompactCount(value: number): string {
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

/* 1. Line Chart – Sales volume or deals over time */
export function SalesLineChart({
  data,
  useUnits,
  granularity,
}: {
  data: SalesTimeSeriesPoint[];
  useUnits: boolean;
  granularity: string;
}) {
  if (!data.length) {
    return (
      <p className="flex h-48 items-center justify-center text-sm text-[#765F76]">
        No trend data for the current filters.
      </p>
    );
  }

  const values = data.map((d) => (useUnits ? d.units_sold : d.transactions));
  const maxVal = Math.max(1, ...values);
  const w = 560;
  const h = 190;
  const padL = 46;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const coords = values.map((val, idx) => {
    const x =
      values.length === 1
        ? padL + plotW / 2
        : padL + (idx / (values.length - 1)) * plotW;
    const y = padT + plotH - (val / maxVal) * plotH;
    return [x, y] as const;
  });
  const polyline = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const midIdx = Math.floor((data.length - 1) / 2);

  return (
    <div className="min-w-0 space-y-2.5 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#765F76]">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#2B1D2B]">
          <span className="h-2.5 w-2.5 rounded-full bg-[#502D55]" />
          {useUnits ? "Units Sold" : "Sales Deals"} ({granularity})
        </span>
        <span>Peak: {maxVal.toLocaleString()}</span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label="Sales line chart over time"
        className="h-48 w-full"
      >
        {[0, 0.5, 1].map((frac) => {
          const y = padT + plotH * (1 - frac);
          const tickVal = Math.round(maxVal * frac);
          return (
            <g key={frac}>
              <line
                x1={padL}
                x2={w - padR}
                y1={y}
                y2={y}
                stroke="var(--vd-border)"
                strokeDasharray="3 3"
                strokeWidth="0.9"
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--vd-text-secondary)"
              >
                {formatCompactCount(tickVal)}
              </text>
            </g>
          );
        })}

        <polyline
          points={polyline}
          fill="none"
          stroke="var(--vd-chart-dot)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {coords.map(([x, y], idx) => (
          <circle
            key={data[idx].period}
            cx={x}
            cy={y}
            r="3.3"
            fill="#935073"
            stroke="#FFFCF7"
            strokeWidth="1.2"
          >
            <title>
              {`${data[idx].label}: ${values[idx].toLocaleString()} ${
                useUnits ? "units" : "deals"
              } (${data[idx].transactions} transactions)`}
            </title>
          </circle>
        ))}
      </svg>

      <div className="flex items-center justify-between gap-2 px-1 text-[11px] font-medium text-[#765F76]">
        <span className="truncate">{data[0].label}</span>
        {data.length > 2 && <span className="truncate">{data[midIdx].label}</span>}
        <span className="truncate">{data[data.length - 1].label}</span>
      </div>
    </div>
  );
}

/* 2. Area Chart – Revenue trends over time */
export function RevenueAreaChart({
  data,
  profitAvailable,
}: {
  data: SalesTimeSeriesPoint[];
  profitAvailable: boolean;
}) {
  if (!data.length) {
    return (
      <p className="flex h-48 items-center justify-center text-sm text-[#765F76]">
        No revenue data for the current filters.
      </p>
    );
  }

  const revenues = data.map((d) => d.revenue);
  const maxRev = Math.max(1, ...revenues);
  const w = 560;
  const h = 190;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const coords = revenues.map((val, idx) => {
    const x =
      revenues.length === 1
        ? padL + plotW / 2
        : padL + (idx / (revenues.length - 1)) * plotW;
    const y = padT + plotH - (val / maxRev) * plotH;
    return [x, y] as const;
  });

  const linePts = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const areaPts = `${coords[0][0].toFixed(1)},${padT + plotH} ${linePts} ${coords[coords.length - 1][0].toFixed(1)},${padT + plotH}`;
  const midIdx = Math.floor((data.length - 1) / 2);

  return (
    <div className="min-w-0 space-y-2.5 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#765F76]">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#2B1D2B]">
          <span className="h-2.5 w-2.5 rounded-full bg-[#935073]" />
          Revenue Area Trend
        </span>
        <span>Peak: {formatCurrency(maxRev)}</span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label="Revenue area chart over time"
        className="h-48 w-full"
      >
        <defs>
          <linearGradient id="vdRevenueAreaGrad" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#935073" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#F6DBC0" stopOpacity="0.06" />
          </linearGradient>
        </defs>

        {[0, 0.5, 1].map((frac) => {
          const y = padT + plotH * (1 - frac);
          return (
            <g key={frac}>
              <line
                x1={padL}
                x2={w - padR}
                y1={y}
                y2={y}
                stroke="var(--vd-border)"
                strokeDasharray="3 3"
                strokeWidth="0.9"
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--vd-text-secondary)"
              >
                {formatCompactCurrency(maxRev * frac)}
              </text>
            </g>
          );
        })}

        {coords.length > 1 && (
          <polygon points={areaPts} fill="url(#vdRevenueAreaGrad)" />
        )}
        <polyline
          points={linePts}
          fill="none"
          stroke="#935073"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {coords.map(([x, y], idx) => (
          <circle key={data[idx].period} cx={x} cy={y} r="3.2" fill="#502D55">
            <title>
              {`${data[idx].label}: Revenue ${formatCurrency(data[idx].revenue)}${
                profitAvailable && data[idx].profit !== null
                  ? ` | Profit ${formatCurrency(data[idx].profit)}`
                  : ""
              }`}
            </title>
          </circle>
        ))}
      </svg>

      <div className="flex items-center justify-between gap-2 px-1 text-[11px] font-medium text-[#765F76]">
        <span className="truncate">{data[0].label}</span>
        {data.length > 2 && <span className="truncate">{data[midIdx].label}</span>}
        <span className="truncate">{data[data.length - 1].label}</span>
      </div>
    </div>
  );
}

/* 3. Vertical Bar Chart – Product-wise sales comparison */
export function ProductBarChart({
  products,
  profitAvailable,
}: {
  products: ProductSalesMetric[];
  profitAvailable: boolean;
}) {
  const rows = products.slice(0, 6);
  if (!rows.length) {
    return (
      <p className="flex h-48 items-center justify-center text-sm text-[#765F76]">
        No product records match the current filters.
      </p>
    );
  }

  const maxRev = Math.max(1, ...rows.map((p) => p.revenue));

  return (
    <div className="min-w-0 space-y-3 overflow-hidden">
      <div className="flex h-48 items-end gap-2 border-b border-[#E9DCD5] px-1 pt-5 sm:gap-3">
        {rows.map((product, index) => {
          const heightPct = Math.max(10, Math.round((product.revenue / maxRev) * 100));
          const barColor = PALETTE[index % PALETTE.length];
          return (
            <div
              key={product.product_name}
              title={`${product.product_name}: Revenue ${formatCurrency(product.revenue)} (${product.revenue_share_pct}% share) · ${product.transactions} deals${
                profitAvailable && product.profit !== null
                  ? ` · Profit ${formatCurrency(product.profit)} (${product.profit_margin_pct ?? "—"}%)`
                  : ""
              }`}
              className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end"
            >
              <span className="mb-1.5 truncate text-[10px] font-semibold text-[#502D55]">
                {formatCompactCurrency(product.revenue)}
              </span>
              <div
                className="w-full max-w-[46px] rounded-t-xl transition-opacity group-hover:opacity-85"
                style={{
                  height: `${heightPct}%`,
                  backgroundColor: barColor,
                }}
              />
            </div>
          );
        })}
      </div>

      <div className="flex gap-2 px-1 sm:gap-3">
        {rows.map((product) => (
          <div key={`lbl-${product.product_name}`} className="min-w-0 flex-1 px-0.5 text-center">
            <p
              title={product.product_name}
              className="truncate text-[11px] font-medium text-[#2B1D2B]"
            >
              {product.product_name}
            </p>
            <p className="text-[10px] text-[#765F76]">{product.revenue_share_pct}%</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/* 4. Horizontal Bar Chart – Salesperson performance */
export function SalespersonHorizontalBars({
  salespeople,
  profitAvailable,
}: {
  salespeople: SalespersonPerformanceMetric[];
  profitAvailable: boolean;
}) {
  if (!salespeople.length) {
    return (
      <p className="flex h-48 items-center justify-center text-sm text-[#765F76]">
        No salesperson records match the current filters.
      </p>
    );
  }

  const rows = salespeople.slice(0, 7);
  const maxRev = Math.max(1, ...rows.map((r) => r.revenue));

  return (
    <div className="min-w-0 space-y-3">
      {rows.map((rep, idx) => {
        const widthPct = Math.max(6, Math.round((rep.revenue / maxRev) * 100));
        return (
          <div key={rep.salesperson} className="min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-semibold text-[#2B1D2B]">
                {rep.salesperson}
              </span>
              <span className="shrink-0 font-semibold text-[#502D55]">
                {formatCurrency(rep.revenue)} · {rep.revenue_share_pct}%
              </span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-[#EADBE7]/55">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${widthPct}%`,
                  backgroundColor: idx === 0 ? "#502D55" : "#935073",
                }}
                title={`${rep.salesperson}: ${rep.transactions} deals · Avg ${formatCurrency(rep.avg_deal_value)}${
                  profitAvailable && rep.profit !== null
                    ? ` · Profit ${formatCurrency(rep.profit)}`
                    : ""
                }`}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#765F76]">
              <span>
                {rep.transactions} deals · Avg {formatCurrency(rep.avg_deal_value)}
              </span>
              {profitAvailable && rep.profit !== null && (
                <span>Profit {formatCurrency(rep.profit)}</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* 5. Donut Chart – Category-wise sales distribution */
export function CategoryDonutChart({
  categories,
}: {
  categories: CategorySalesMetric[];
}) {
  if (!categories.length) {
    return (
      <p className="flex h-48 items-center justify-center text-sm text-[#765F76]">
        No category records match the current filters.
      </p>
    );
  }

  const totalRev = categories.reduce((sum, c) => sum + c.revenue, 0);
  let pos = 0;
  const stops = categories.map((cat, idx) => {
    const start = pos;
    pos += totalRev > 0 ? (cat.revenue / totalRev) * 100 : 0;
    return `${PALETTE[idx % PALETTE.length]} ${start}% ${pos}%`;
  });

  return (
    <div className="flex flex-col items-center justify-center gap-5 py-1 sm:flex-row sm:gap-7">
      <div
        aria-label={`Category revenue distribution totaling ${formatCurrency(totalRev)}`}
        className="relative h-40 w-40 shrink-0 rounded-full"
        style={{
          background:
            totalRev > 0
              ? `conic-gradient(${stops.join(", ")})`
              : "conic-gradient(#EADBE7 0% 100%)",
        }}
      >
        <div className="absolute inset-7 flex flex-col items-center justify-center rounded-full bg-[#FFFCF7] shadow-inner">
          <span className="text-sm font-bold text-[#2B1D2B]">
            {formatCompactCurrency(totalRev)}
          </span>
          <span className="text-[10px] font-medium text-[#765F76]">
            {categories.length} categories
          </span>
        </div>
      </div>

      <div className="w-full min-w-0 flex-1 space-y-2">
        {categories.map((cat, idx) => (
          <div
            key={cat.category}
            className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
              />
              <span
                title={cat.category}
                className="truncate font-medium text-[#2B1D2B]"
              >
                {cat.category}
              </span>
            </span>
            <span className="shrink-0 font-semibold text-[#765F76]">
              {formatCompactCurrency(cat.revenue)} ({cat.revenue_share_pct}%)
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* 6. Scatter Plot – Relationship between Sales (Revenue) and Profit */
export function SalesProfitScatterPlot({
  points,
}: {
  points: ScatterPlotPoint[];
}) {
  if (!points.length) {
    return (
      <p className="flex h-48 items-center justify-center text-sm text-[#765F76]">
        No scatter plot data available.
      </p>
    );
  }

  const maxRev = Math.max(1, ...points.map((p) => p.revenue));
  const minProf = Math.min(0, ...points.map((p) => p.profit));
  const maxProf = Math.max(1, ...points.map((p) => p.profit));
  const profSpan = Math.max(1, maxProf - minProf);

  const w = 540;
  const h = 210;
  const padL = 56;
  const padR = 26;
  const padT = 16;
  const padB = 30;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  return (
    <div className="min-w-0 space-y-2.5 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#765F76]">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#2B1D2B]">
          <span className="h-2.5 w-2.5 rounded-full bg-[#935073]" />
          Each dot = transaction ({points.length} shown)
        </span>
        <span>X: Revenue · Y: Profit</span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label="Scatter plot comparing sales revenue and profit"
        className="h-52 w-full"
      >
        {[0, 0.5, 1].map((frac) => {
          const y = padT + plotH * (1 - frac);
          const val = minProf + profSpan * frac;
          return (
            <g key={`y-${frac}`}>
              <line
                x1={padL}
                x2={w - padR}
                y1={y}
                y2={y}
                stroke="var(--vd-border)"
                strokeDasharray="3 3"
                strokeWidth="0.9"
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--vd-text-secondary)"
              >
                {formatCompactCurrency(val)}
              </text>
            </g>
          );
        })}

        {[0, 0.5, 1].map((frac) => {
          const x = padL + plotW * frac;
          return (
            <text
              key={`x-${frac}`}
              x={x}
              y={h - 8}
              textAnchor={frac === 0 ? "start" : frac === 1 ? "end" : "middle"}
              fontSize="10"
              fill="var(--vd-text-secondary)"
            >
              {formatCompactCurrency(maxRev * frac)}
            </text>
          );
        })}

        {points.map((pt, idx) => {
          const cx = padL + (pt.revenue / maxRev) * plotW;
          const cy = padT + plotH - ((pt.profit - minProf) / profSpan) * plotH;
          return (
            <circle
              key={`${pt.label}-${idx}`}
              cx={cx}
              cy={cy}
              r="3.8"
              fill={pt.profit >= 0 ? "#935073" : "#502D55"}
              fillOpacity="0.72"
              stroke="#FFFCF7"
              strokeWidth="0.8"
            >
              <title>
                {`${pt.label}: Revenue ${formatCurrency(pt.revenue)} · Profit ${formatCurrency(pt.profit)} (${pt.units_sold} units)`}
              </title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
}

/* 7. Heatmap – Sales performance by Month × Category */
export function MonthCategoryHeatmap({
  heatmap,
}: {
  heatmap: SalesHeatmapData;
}) {
  const recentMonthCount = Math.min(8, heatmap.months.length);
  const startIdx = heatmap.months.length - recentMonthCount;
  const visibleMonths = heatmap.months.slice(startIdx);
  const visibleLabels = heatmap.month_labels.slice(startIdx);

  const cellMap = new Map(
    heatmap.cells.map((cell) => [`${cell.month}::${cell.category}`, cell]),
  );

  function cellTone(revenue: number): { bg: string; text: string } {
    if (revenue <= 0 || heatmap.max_revenue <= 0) {
      return { bg: "var(--vd-ivory)", text: "var(--vd-text-secondary)" };
    }
    const ratio = revenue / heatmap.max_revenue;
    if (ratio >= 0.72) return { bg: "#502D55", text: "#FFFFFF" };
    if (ratio >= 0.45) return { bg: "#935073", text: "#FFFFFF" };
    if (ratio >= 0.22) return { bg: "#EADBE7", text: "#2B1D2B" };
    return { bg: "#F6DBC0", text: "#502D55" };
  }

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#765F76]">
        <span>
          Showing latest {visibleMonths.length} month(s) across{" "}
          {heatmap.categories.length} categories
        </span>
        <div className="flex items-center gap-1.5 text-[11px]">
          <span>Low</span>
          <span className="h-3 w-3 rounded bg-[#F6DBC0]" />
          <span className="h-3 w-3 rounded bg-[#EADBE7]" />
          <span className="h-3 w-3 rounded bg-[#935073]" />
          <span className="h-3 w-3 rounded bg-[#502D55]" />
          <span>High</span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#E9DCD5]">
        <table className="w-full min-w-[480px] border-collapse text-left text-xs">
          <thead className="bg-[#EADBE7]/55 text-[#502D55]">
            <tr>
              <th className="px-3 py-2 font-semibold">Category</th>
              {visibleLabels.map((lbl, i) => (
                <th
                  key={visibleMonths[i]}
                  title={lbl}
                  className="px-2 py-2 text-center font-semibold"
                >
                  {lbl.split(" ")[0]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E9DCD5]/70">
            {heatmap.categories.map((category) => (
              <tr key={category}>
                <td
                  title={category}
                  className="max-w-[140px] truncate bg-[#FFFCF7] px-3 py-2 font-semibold text-[#2B1D2B]"
                >
                  {category}
                </td>
                {visibleMonths.map((mKey, mIdx) => {
                  const cell = cellMap.get(`${mKey}::${category}`);
                  const rev = cell?.revenue ?? 0;
                  const tone = cellTone(rev);
                  return (
                    <td key={`${category}-${mKey}`} className="p-1 text-center">
                      <div
                        title={`${category} · ${visibleLabels[mIdx]}: ${formatCurrency(rev)} (${cell?.transactions ?? 0} deals)`}
                        className="rounded-lg px-1.5 py-2 text-[11px] font-semibold transition hover:opacity-90"
                        style={{ backgroundColor: tone.bg, color: tone.text }}
                      >
                        {rev > 0 ? formatCompactCurrency(rev) : "—"}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
