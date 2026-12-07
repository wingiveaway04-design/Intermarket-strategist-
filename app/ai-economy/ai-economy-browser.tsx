"use client";

import { useMemo, useState } from "react";

type Series = {
  id: string;
  series_key: string;
  label: string;
  category: string;
  unit: string;
  frequency: string;
};

type Observation = {
  id: string;
  series_id: string;
  period_start: string;
  period_end: string;
  value: number | string;
  unit: string | null;
  source_label: string | null;
  source_url: string | null;
  observed_at: string;
};

const companies = [
  { ticker: "NVDA", name: "NVIDIA" },
  { ticker: "MSFT", name: "Microsoft" },
  { ticker: "AMZN", name: "Amazon" },
  { ticker: "GOOGL", name: "Alphabet" },
  { ticker: "META", name: "Meta" },
] as const;

const metrics = [
  { key: "capex", label: "Capital expenditure" },
  { key: "revenue", label: "Revenue" },
  { key: "rd", label: "R&D expense" },
] as const;

function seriesKey(metric: string, ticker: string, frequency: string) {
  const metricName = metric === "rd" ? "rd_expense" : metric;
  const cadence = frequency === "quarterly" ? "quarterly_" : "";
  return metric === "capex" || metric === "revenue" || metric === "rd"
    ? `company_${metricName}_${cadence}${ticker.toLowerCase()}_usd`
    : "";
}

function money(value: number) {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
}

function readableSourceUrl(sourceUrl: string) {
  try {
    const url = new URL(sourceUrl);
    if (url.hostname === "data.sec.gov" && url.pathname.includes("/api/xbrl/companyfacts/")) {
      const cik = url.pathname.match(/CIK(\\d+)\\.json$/i)?.[1];
      if (cik) return `https://www.sec.gov/edgar/browse/?CIK=${Number(cik)}&owner=exclude`;
    }
    if (url.hostname === "fred.stlouisfed.org" && url.pathname.endsWith("/graph/fredgraph.csv")) {
      const seriesId = url.searchParams.get("id");
      if (seriesId) return `https://fred.stlouisfed.org/series/${encodeURIComponent(seriesId)}`;
    }
  } catch {
    // Keep the original source URL if it cannot be safely interpreted.
  }
  return sourceUrl;
}

function periodLabel(periodStart: string, periodEnd: string, frequency: "quarterly" | "annual") {
  const end = new Date(`${periodEnd}T00:00:00Z`);
  const year = end.getUTCFullYear();
  const month = end.getUTCMonth() + 1;
  const endLabel = end.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  if (frequency === "annual") return `FY ${year} (ended ${endLabel})`;
  const quarter = Math.ceil(month / 3);
  return `Q${quarter} ${year} (ended ${endLabel})`;
}

export default function AiEconomyBrowser({
  series,
  observations,
}: {
  series: Series[];
  observations: Observation[];
}) {
  const [company, setCompany] = useState("NVDA");
  const [metric, setMetric] = useState<"capex" | "revenue" | "rd">("capex");
  const [frequency, setFrequency] = useState<"quarterly" | "annual">("quarterly");

  const activeSeries = useMemo(
    () => series.find((item) => item.series_key === seriesKey(metric, company, frequency)),
    [series, metric, company, frequency],
  );

  const values = useMemo(() => {
    if (!activeSeries) return [];
    return observations
      .filter((item) => item.series_id === activeSeries.id && Number.isFinite(Number(item.value)))
      .sort((a, b) => a.period_start.localeCompare(b.period_start));
  }, [activeSeries, observations]);

  const latest = values[values.length - 1];
  const previous = values[values.length - 2];
  const change = latest && previous && Number(previous.value) !== 0
    ? ((Number(latest.value) - Number(previous.value)) / Math.abs(Number(previous.value))) * 100
    : null;

  const chart = useMemo(() => {
    if (!values.length) return null;
    const width = 760;
    const height = 250;
    const pad = { top: 18, right: 18, bottom: 38, left: 18 };
    const nums = values.map((item) => Number(item.value));
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const span = max - min || Math.max(Math.abs(max) * 0.1, 1);
    const points = values.map((item, index) => ({
      x: pad.left + (values.length === 1 ? (width - pad.left - pad.right) / 2 : index * (width - pad.left - pad.right) / (values.length - 1)),
      y: pad.top + ((max - Number(item.value)) / span) * (height - pad.top - pad.bottom),
      item,
    }));
    return { width, height, points, path: points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ") };
  }, [values]);

  const selectedCompany = companies.find((item) => item.ticker === company);

  return (
    <section className="mt-6 space-y-5">
      <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#0c1b2d] p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-cyan-200/70">Company fundamentals</p>
          <h2 className="mt-1 text-lg font-semibold text-slate-100">Investment & financial performance</h2>
          <p className="mt-1 text-xs text-slate-400">Compare reported capital expenditure, revenue and R&D using collected company observations.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:min-w-[310px]">
          <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Company
            <select value={company} onChange={(event) => setCompany(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#071525] px-3 text-xs font-medium normal-case text-slate-100 outline-none focus:border-cyan-300/50">
              {companies.map((item) => <option key={item.ticker} value={item.ticker}>{item.name} ({item.ticker})</option>)}
            </select>
          </label>
          <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Reporting period
            <select value={frequency} onChange={(event) => setFrequency(event.target.value as "quarterly" | "annual")} className="mt-1.5 min-h-10 w-full rounded-lg border border-white/10 bg-[#071525] px-3 text-xs font-medium normal-case text-slate-100 outline-none focus:border-cyan-300/50">
              <option value="quarterly">Quarterly</option>
              <option value="annual">Annual</option>
            </select>
          </label>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Select financial metric">
        {metrics.map((item) => (
          <button key={item.key} type="button" onClick={() => setMetric(item.key)} aria-pressed={metric === item.key} className={`rounded-lg border px-3.5 py-2.5 text-xs font-semibold transition ${metric === item.key ? "border-cyan-200/40 bg-cyan-200/10 text-cyan-100" : "border-white/10 bg-white/[.025] text-slate-400 hover:border-white/20 hover:text-slate-200"}`}>
            {item.label}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#0c1b2d] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-500">{selectedCompany?.name} · {frequency}</p>
            <h3 className="mt-1 text-base font-semibold text-slate-100">{metrics.find((item) => item.key === metric)?.label}</h3>
          </div>
          {latest && (
            <div className="text-right">
              <p className="text-xl font-semibold tabular-nums text-slate-50">{money(Number(latest.value))}</p>
              <p className={`mt-1 text-[10px] font-medium ${change === null ? "text-slate-500" : change >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                {change === null ? "No prior period comparison" : `${change >= 0 ? "+" : ""}${change.toFixed(1)}% vs previous period`}
              </p>
            </div>
          )}
        </div>

        {chart ? (
          <div className="mt-5">
            <svg viewBox={`0 0 ${chart.width} ${chart.height}`} role="img" aria-label={`${selectedCompany?.name} ${metrics.find((item) => item.key === metric)?.label} history`} className="h-auto w-full overflow-visible">
              {[0, 1, 2, 3].map((line) => {
                const y = 18 + line * 64;
                return <line key={line} x1="18" x2="742" y1={y} y2={y} stroke="rgba(148,163,184,.13)" strokeDasharray="4 6" />;
              })}
              <path d={chart.path} fill="none" stroke="#67e8f9" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              {chart.points.map((point) => (
                <circle key={point.item.id} cx={point.x} cy={point.y} r="4.5" fill="#071525" stroke="#67e8f9" strokeWidth="2">
                  <title>{periodLabel(point.item.period_start, point.item.period_end, frequency)}: {money(Number(point.item.value))}</title>
                </circle>
              ))}
              {chart.points.length > 0 && <>
                <text x="18" y="244" fill="#94a3b8" fontSize="10">{periodLabel(chart.points[0].item.period_start, chart.points[0].item.period_end, frequency)}</text>
                <text x="742" y="244" textAnchor="end" fill="#94a3b8" fontSize="10">{periodLabel(chart.points[chart.points.length - 1].item.period_start, chart.points[chart.points.length - 1].item.period_end, frequency)}</text>
              </>}
            </svg>
          </div>
        ) : (
          <div className="mt-5 rounded-xl border border-dashed border-white/10 px-4 py-9 text-center">
            <p className="text-sm font-medium text-slate-300">No observations available for this selection</p>
            <p className="mt-1 text-xs text-slate-500">This metric may not be reported or collected for the selected company and period.</p>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0c1b2d]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[.07] px-4 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Reported observations</h3>
            <p className="mt-0.5 text-[10px] text-slate-500">{values.length} records · newest reporting periods first</p>
          </div>
          {latest?.observed_at && <span className="text-[10px] text-slate-500">Last collected {new Date(latest.observed_at).toLocaleDateString()}</span>}
        </div>
        {values.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="bg-white/[.025] text-[10px] uppercase tracking-wider text-slate-500">
                <tr><th className="px-4 py-3 font-semibold">Period</th><th className="px-4 py-3 text-right font-semibold">Reported value</th><th className="px-4 py-3 font-semibold">Source</th></tr>
              </thead>
              <tbody>
                {[...values].reverse().map((item) => (
                  <tr key={item.id} className="border-t border-white/[.055] text-slate-300">
                    <td className="whitespace-nowrap px-4 py-3">{periodLabel(item.period_start, item.period_end, frequency)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums text-slate-100">{money(Number(item.value))}</td>
                    <td className="px-4 py-3 text-slate-500">{item.source_url ? <a href={readableSourceUrl(item.source_url)} target="_blank" rel="noreferrer" className="hover:text-cyan-200">{item.source_label || "View source"} ↗</a> : item.source_label || "Source not recorded"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="px-4 py-6 text-xs text-slate-500">There are no reported observations for this selection yet.</p>}
      </div>
      <p className="text-[10px] leading-5 text-slate-600">Capital expenditure shown here is company-reported total capex, not verified AI-only investment. Treat it as an infrastructure-investment proxy only when supported by company disclosures; do not interpret the full amount as AI spending. Figures are shown in USD, with the fiscal reporting period and source linked for verification.</p>
    </section>
  );
}
