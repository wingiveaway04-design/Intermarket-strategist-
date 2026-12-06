"use client";

import { useMemo, useState } from "react";

type Point = { date: string; value: number };
type Dataset = { label: string; unit: string; observations: Point[] };
type Props = { datasets: Record<string, Dataset> };

const windows = [{ label: "1Y", months: 12 }, { label: "3Y", months: 36 }, { label: "5Y", months: 60 }, { label: "MAX", months: 0 }];

function latest(data?: Dataset) { const rows = data?.observations ?? []; return rows[rows.length - 1] ?? null; }
function priorYear(data?: Dataset) {
  if (!data?.observations?.length) return null;
  const current = data.observations[data.observations.length - 1];
  const target = new Date(current.date + "T00:00:00Z");
  target.setUTCFullYear(target.getUTCFullYear() - 1);
  return data.observations.reduce<Point | null>((best, point) => {
    const delta = Math.abs(Date.parse(point.date) - target.getTime());
    return delta <= 45 * 86400000 && (!best || delta < Math.abs(Date.parse(best.date) - target.getTime())) ? point : best;
  }, null);
}
function fmt(value: number | null, suffix = "") { return value === null || !Number.isFinite(value) ? "Awaiting data" : value.toFixed(2) + suffix; }
function trend(data?: Dataset) {
  const a = latest(data), b = priorYear(data);
  return a && b ? a.value - b.value : null;
}
function path(points: Array<{x:number;y:number}>) {
  return points.map((p, i) => (i ? "L" : "M") + p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ");
}

export default function MacroIntelligenceSuite({ datasets }: Props) {
  const [windowKey, setWindowKey] = useState("5Y");
  const [selectedTab, setSelectedTab] = useState("rates");
  const get = (key: string) => datasets[key];
  const fedUpper = latest(get("us_fed_target_upper_pct"));
  const fedLower = latest(get("us_fed_target_lower_pct"));
  const fedEffective = latest(get("us_effective_fed_funds_rate_pct"));
  const cpi = get("us_cpi_all_items_index");
  const coreCpi = get("us_core_cpi_index");
  const pce = get("us_pce_price_index");
  const corePce = get("us_core_pce_price_index");
  const unemployment = latest(get("us_unemployment_rate_pct"));
  const payrolls = get("us_nonfarm_payrolls_thousands");
  const industrial = get("us_industrial_production_index");
  const retail = get("us_retail_sales_index");
  const d10 = get("us_treasury_10y_yield_pct");
  const d2 = get("us_treasury_2y_yield_pct");
  const recession = get("us_recession_indicator");
  const curve = useMemo(() => {
    const ten = d10?.observations ?? [], two = d2?.observations ?? [];
    const twoMap = new Map(two.map(p => [p.date, p.value]));
    return ten.flatMap(p => twoMap.has(p.date) ? [{ date: p.date, ten: p.value, two: twoMap.get(p.date)!, spread: p.value - twoMap.get(p.date)! }] : []).sort((a,b)=>a.date.localeCompare(b.date));
  }, [d10, d2]);
  const filteredCurve = useMemo(() => {
    if (!curve.length) return [];
    const months = windows.find(w => w.label === windowKey)?.months ?? 60;
    if (!months) return curve;
    const cutoff = new Date(curve[curve.length - 1].date + "T00:00:00Z");
    cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
    return curve.filter(p => Date.parse(p.date) >= cutoff.getTime());
  }, [curve, windowKey]);
  const curveNow = curve[curve.length - 1];
  const inversion = curve.filter(p => p.spread < 0);
  const latestInversion = inversion[inversion.length - 1];
  const currentInversionRun = (() => {
    if (!curveNow || curveNow.spread >= 0) return 0;
    let count = 0;
    for (let i = curve.length - 1; i >= 0 && curve[i].spread < 0; i--) count++;
    return count;
  })();
  const recessionRisk = curveNow ? curveNow.spread < 0
    ? currentInversionRun >= 60 ? "Elevated" : "Watch"
    : curveNow.spread < 0.25 ? "Watch" : "Lower" : "Unavailable";
  const chart = useMemo(() => {
    if (!filteredCurve.length) return null;
    const width = 900, left = 54, right = 18, top = 18, panelH = 118, gap = 26;
    const xAt = (i: number) => left + (i / Math.max(1, filteredCurve.length - 1)) * (width-left-right);
    const yScale = (values: number[], y0: number, h: number) => {
      const min = Math.min(...values), max = Math.max(...values), pad = Math.max(.15, (max-min)*.12);
      return (v: number) => y0 + h - ((v-(min-pad))/((max+pad)-(min-pad)))*h;
    };
    const yieldVals = filteredCurve.flatMap(p => [p.ten,p.two]);
    const spreadVals = filteredCurve.map(p => p.spread);
    const yYield = yScale(yieldVals, top, panelH);
    const ySpread = yScale(spreadVals, top+panelH+gap, panelH);
    const recessionDates = new Set((recession?.observations ?? []).filter(p=>p.value>=1).map(p=>p.date.slice(0,7)));
    const bands = filteredCurve.flatMap((p,i) => recessionDates.has(p.date.slice(0,7)) ? [{x:xAt(i),w:Math.max(1,(width-left-right)/filteredCurve.length)}] : []);
    return { width, height: top+panelH+gap+panelH+30, xAt,
      tenPath:path(filteredCurve.map((p,i)=>({x:xAt(i),y:yYield(p.ten)}))),
      twoPath:path(filteredCurve.map((p,i)=>({x:xAt(i),y:yYield(p.two)}))),
      spreadPath:path(filteredCurve.map((p,i)=>({x:xAt(i),y:ySpread(p.spread)}))),
      zeroY:ySpread(0), bands, yieldMin:Math.min(...yieldVals),yieldMax:Math.max(...yieldVals),
      spreadMin:Math.min(...spreadVals),spreadMax:Math.max(...spreadVals),
      first:filteredCurve[0].date,last:filteredCurve[filteredCurve.length-1].date };
  }, [filteredCurve, recession]);
  const yoy = (data?: Dataset) => {
    const a = latest(data), b = priorYear(data);
    return a && b && b.value !== 0 ? (a.value/b.value-1)*100 : null;
  };
  const payrollChange = (() => {
    const rows = payrolls?.observations ?? [];
    const current = rows[rows.length - 1];
    const previous = rows.length > 1 ? rows[rows.length - 2] : null;
    return current && previous ? current.value - previous.value : null;
  })();
  const economicMetrics = [
    { name:"Headline CPI", value:yoy(cpi), suffix:"%", direction:"lower", detail:"Year-over-year consumer price index" },
    { name:"Core CPI", value:yoy(coreCpi), suffix:"%", direction:"lower", detail:"Excludes food and energy" },
    { name:"Headline PCE", value:yoy(pce), suffix:"%", direction:"lower", detail:"Fed-preferred broad inflation measure" },
    { name:"Core PCE", value:yoy(corePce), suffix:"%", direction:"lower", detail:"Core personal consumption expenditure prices" },
    { name:"Industrial production", value:yoy(industrial), suffix:"%", direction:"higher", detail:"Year-over-year production index" },
    { name:"Retail sales", value:yoy(retail), suffix:"%", direction:"higher", detail:"Year-over-year nominal retail sales index" },
  ];
  const inflationMetrics = economicMetrics.slice(0,4).filter(m=>m.value!==null);
  const inflationScore = inflationMetrics.length ? inflationMetrics.filter(m=>m.value!>2.5).length : null;
  const inflationState = inflationScore === null ? "Insufficient data" : inflationScore >= 3 ? "Inflation pressure elevated" : inflationScore >= 1 ? "Inflation above target range" : "Inflation relatively contained";
  const growthSignals = [yoy(industrial),yoy(retail),payrollChange].filter(v=>v!==null) as number[];
  const positiveGrowth = growthSignals.filter(v=>v>0).length;
  const economyState = growthSignals.length < 2 ? "Insufficient data" : positiveGrowth >= 2 ? "Expansion signals" : positiveGrowth === 0 ? "Weakening signals" : "Mixed signals";
  const tabs = [{id:"rates",label:"Interest rates"},{id:"economy",label:"Economic analytics"},{id:"curve",label:"Yield curve & recession"}];

  return <section className="mt-8 space-y-4">
    <div className="rounded-2xl border border-cyan-200/[.14] bg-[#0d1b2c] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-[10px] font-bold uppercase tracking-[.17em] text-cyan-200/70">U.S. macro intelligence terminal</p><h2 className="mt-1 text-xl font-semibold">Rates, economic conditions & recession monitor</h2><p className="mt-2 max-w-3xl text-xs leading-6 text-slate-400">Interactive analysis built from reported Federal Reserve Economic Data. Each conclusion is conditional on the available observations and is not a market forecast.</p></div>
        <span className="rounded-full border border-emerald-300/20 bg-emerald-300/[.06] px-3 py-1.5 text-[9px] font-bold uppercase tracking-wide text-emerald-200">Data-led · U.S. focus</span>
      </div>
      <div className="mt-5 flex flex-wrap gap-2">{tabs.map(tab=><button key={tab.id} onClick={()=>setSelectedTab(tab.id)} className={"rounded-xl px-3 py-2 text-xs font-semibold transition "+(selectedTab===tab.id?"bg-cyan-200 text-[#07111f]":"border border-white/[.08] bg-black/10 text-slate-300 hover:bg-white/[.06]")}>{tab.label}</button>)}</div>

      {selectedTab==="rates" && <div className="mt-5 space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {[{label:"Fed target upper bound",point:fedUpper},{label:"Fed target lower bound",point:fedLower},{label:"Effective fed funds rate",point:fedEffective}].map(item=><article key={item.label} className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] uppercase tracking-wide text-slate-400">{item.label}</p><p className="mt-3 text-2xl font-semibold tabular-nums">{fmt(item.point?.value??null,"%")}</p><p className="mt-2 text-[10px] text-slate-500">As of {item.point?.date??"no observation"}</p></article>)}
        </div>
        <div className="grid gap-3 lg:grid-cols-[1.1fr_.9fr]">
          <div className="rounded-xl border border-white/[.07] bg-black/15 p-4"><h3 className="text-sm font-semibold">Federal Reserve policy stance</h3><p className="mt-2 text-xs leading-6 text-slate-400">The target range is the policy setting; the effective federal funds rate is the realised overnight interbank rate. Compare the two to see how market implementation sits inside the target corridor.</p><div className="mt-4 flex items-center justify-between rounded-lg bg-white/[.04] p-3"><span className="text-[10px] text-slate-400">Effective rate minus target midpoint</span><strong className="text-sm tabular-nums">{fedEffective&&fedUpper&&fedLower?((fedEffective.value-(fedUpper.value+fedLower.value)/2)*100).toFixed(0)+" bp":"Awaiting data"}</strong></div></div>
          <div className="rounded-xl border border-white/[.07] bg-black/15 p-4"><h3 className="text-sm font-semibold">Policy-rate interpretation</h3><p className="mt-2 text-xs leading-6 text-slate-400">{fedUpper&&fedLower&&fedEffective?"The current Fed target corridor is "+fedLower.value.toFixed(2)+"%–"+fedUpper.value.toFixed(2)+"%. The effective rate is "+fedEffective.value.toFixed(2)+"%. A single policy level does not establish whether policy is restrictive; inflation, neutral-rate estimates and financial conditions must also be considered.":"Fed policy-rate observations have not yet been collected."}</p><p className="mt-3 text-[9px] text-slate-500">Source: FRED · DFEDTARU, DFEDTARL and DFF. Target range and effective rate are distinct measures.</p></div>
        </div>
      </div>}

      {selectedTab==="economy" && <div className="mt-5 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] uppercase tracking-wide text-slate-400">Economic activity assessment</p><p className="mt-2 text-xl font-semibold">{economyState}</p><p className="mt-2 text-[10px] leading-5 text-slate-500">Based on available year-over-year industrial production, retail sales and monthly payroll change. Not a formal GDP nowcast.</p></article>
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] uppercase tracking-wide text-slate-400">Inflation assessment</p><p className="mt-2 text-xl font-semibold">{inflationState}</p><p className="mt-2 text-[10px] leading-5 text-slate-500">Uses CPI and PCE headline/core series. The 2% objective applies to PCE inflation over time, not every individual monthly reading.</p></article>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {economicMetrics.map(metric=><article key={metric.name} className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] uppercase tracking-wide text-slate-400">{metric.name}</p><p className="mt-2 text-xl font-semibold tabular-nums">{fmt(metric.value,metric.suffix)}</p><p className="mt-2 text-[10px] text-slate-500">{metric.detail}</p></article>)}
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] uppercase tracking-wide text-slate-400">Unemployment rate</p><p className="mt-2 text-xl font-semibold tabular-nums">{fmt(unemployment?.value??null,"%")}</p><p className="mt-2 text-[10px] text-slate-500">Latest observation: {unemployment?.date??"unavailable"}</p></article>
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] uppercase tracking-wide text-slate-400">Nonfarm payroll change</p><p className="mt-2 text-xl font-semibold tabular-nums">{payrollChange===null?"Awaiting data":(payrollChange>0?"+":"")+payrollChange.toFixed(0)+"K"}</p><p className="mt-2 text-[10px] text-slate-500">Latest month versus prior month, thousands of jobs.</p></article>
        </div>
        <p className="text-[10px] leading-5 text-slate-500">This first release analyses macroeconomic releases numerically. It does not yet perform NLP on live news headlines or central-bank speeches; that requires a separately sourced and attributed news feed. Missing observations are not replaced with estimates.</p>
      </div>}

      {selectedTab==="curve" && <div className="mt-5 space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] uppercase tracking-wide text-slate-400">Current 10Y − 2Y spread</p><p className="mt-2 text-2xl font-semibold tabular-nums">{curveNow?(curveNow.spread>0?"+":"")+curveNow.spread.toFixed(2)+" pp":"Awaiting data"}</p><p className="mt-2 text-[10px] text-slate-500">Latest matched daily observations</p></article>
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] uppercase tracking-wide text-slate-400">Curve regime</p><p className="mt-2 text-xl font-semibold">{curveNow?(curveNow.spread<0?"Inverted":curveNow.spread<.25?"Flat / near-flat":"Positive / steeper"):"Unavailable"}</p><p className="mt-2 text-[10px] text-slate-500">A negative spread means the 10-year yield is below the 2-year yield.</p></article>
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] uppercase tracking-wide text-slate-400">Recession risk monitor</p><p className="mt-2 text-xl font-semibold">{recessionRisk}</p><p className="mt-2 text-[10px] text-slate-500">{currentInversionRun?currentInversionRun+" consecutive market observations inverted.":latestInversion?"Most recent historical inversion: "+latestInversion.date:"No inversion in loaded history."}</p></article>
        </div>
        <div className="rounded-xl border border-white/[.07] bg-black/15 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-semibold">U.S. Treasury yield curve divergence</h3><p className="mt-1 text-[10px] text-slate-500">10-year and 2-year yields, plus their spread. Shaded bands indicate NBER recession months (FRED USREC).</p></div><div className="flex gap-1">{windows.map(w=><button key={w.label} onClick={()=>setWindowKey(w.label)} className={"rounded-lg px-2.5 py-1.5 text-[10px] font-semibold "+(windowKey===w.label?"bg-cyan-200 text-[#07111f]":"border border-white/[.08] text-slate-300")}>{w.label}</button>)}</div></div>
          {chart?<div className="mt-4 overflow-x-auto"><svg viewBox={"0 0 "+chart.width+" "+chart.height} role="img" aria-label="Interactive U.S. Treasury yield and spread history" className="min-w-[620px] w-full">
            {chart.bands.map((b,i)=><rect key={i} x={b.x} y="12" width={b.w} height={chart.height-25} fill="#d66f78" opacity=".13"/>)}
            <line x1="54" x2="882" y1="136" y2="136" stroke="#ffffff" opacity=".12"/>
            <line x1="54" x2="882" y1={chart.zeroY} y2={chart.zeroY} stroke="#d66f78" strokeDasharray="5 5" opacity=".8"/>
            <path d={chart.tenPath} fill="none" stroke="#8dbbff" strokeWidth="2.2"/>
            <path d={chart.twoPath} fill="none" stroke="#5ee0bd" strokeWidth="2.2"/>
            <path d={chart.spreadPath} fill="none" stroke="#b3a2ff" strokeWidth="2.1"/>
            <text x="54" y="11" fill="#94a3b8" fontSize="10">Treasury yields (%)</text>
            <text x="54" y="160" fill="#94a3b8" fontSize="10">10Y − 2Y spread (percentage points)</text>
            <text x="54" y="286" fill="#64748b" fontSize="9">{chart.first}</text><text x="882" y="286" textAnchor="end" fill="#64748b" fontSize="9">{chart.last}</text>
          </svg><div className="mt-3 flex flex-wrap gap-4 text-[10px]"><span className="text-[#8dbbff]">● 10-year yield</span><span className="text-[#5ee0bd]">● 2-year yield</span><span className="text-[#b3a2ff]">● 10Y–2Y spread</span><span className="text-[#d66f78]">▰ NBER recession</span></div></div>:<p className="mt-5 text-xs text-slate-500">Yield observations are not yet available for charting.</p>}
        </div>
        <div className="rounded-xl border border-amber-200/15 bg-amber-200/[.04] p-4"><p className="text-xs font-semibold text-amber-100">How to interpret the recession monitor</p><p className="mt-2 text-[11px] leading-5 text-slate-400">An inversion is a historical recession warning, not a clock or guarantee. The current risk label is a transparent rule-based screen, not a calibrated recession probability. Re-steepening after inversion can occur as markets anticipate policy easing, but it does not by itself confirm that a recession has started. A validated 12-month probability model is a separate next phase.</p></div>
      </div>}
    </div>
  </section>;
}
