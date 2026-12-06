import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const ASSETS = [
  { symbol: "XAUUSD", name: "Gold", note: "Real yields, energy inflation, reserve demand and risk hedging" },
  { symbol: "NAS100", name: "Nasdaq 100", note: "AI capex, semiconductor earnings, discount rates and productivity" },
  { symbol: "BTCUSD", name: "Bitcoin", note: "Liquidity, ETF net flows, real yields and risk appetite" },
  { symbol: "DXY", name: "US Dollar Index", note: "Relative growth, rate expectations and safe-haven demand" },
];

export default async function AiEconomyPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: premium }] = await Promise.all([
    supabase.from("profiles").select("role").eq("id", user.id).maybeSingle(),
    supabase.rpc("has_premium_access", { check_user_id: user.id }),
  ]);
  const isAdmin = profile?.role === "admin";
  if (!isAdmin && !premium) redirect("/pricing?feature=ai-economy");

  const [{ data: briefs }, { data: impacts }, { data: series }, { data: runs }] = await Promise.all([
    supabase.from("ai_economy_briefs").select("id,slug,title,summary,published_at,created_at").eq("status", "published").order("published_at", { ascending: false }).limit(4),
    supabase.from("ai_economy_market_impacts").select("id,asset,bias,confidence,horizon,rationale,brief_id,scenario_id").order("created_at", { ascending: false }).limit(12),
    supabase.from("ai_economy_series").select("id,series_key,label,category,unit,frequency,updated_at").eq("is_active", true).order("label"),
    supabase.from("ai_economy_ingestion_runs").select("status,finished_at,started_at").order("started_at", { ascending: false }).limit(1),
  ]);

  const latestRun = runs?.[0];
  const latestBrief = briefs?.[0];
  const etfSeries = series?.find(item => item.id && item.label.toLowerCase().includes("bitcoin etf aggregate net flows"));
  const capexSeries = series?.filter(item => item.category === "ai_capex" && item.frequency === "annual") ?? [];
  const fredSeriesKeys = ["us_treasury_10y_yield_pct","us_treasury_2y_yield_pct","us_treasury_10y_real_yield_pct","us_10y_breakeven_inflation_pct","us_nominal_broad_dollar_index","federal_reserve_total_assets_usd_millions"];
  const fredSeries = series?.filter(item => fredSeriesKeys.includes(item.series_key)) ?? [];
  const [{ data: etfRows, count: etfTotalCount }, { data: capexRows }] = await Promise.all([
    etfSeries
      ? supabase.from("ai_economy_observations")
          .select("period_start,value,unit,source_url,source_label,metadata,observed_at", { count: "exact" })
          .eq("series_id", etfSeries.id).order("period_start", { ascending: false }).limit(25)
      : Promise.resolve({ data: [] as any[], count: 0 }),
    capexSeries.length
      ? supabase.from("ai_economy_observations")
          .select("period_start,period_end,value,unit,source_url,source_label,metadata,observed_at")
          .in("series_id", capexSeries.map(item => item.id))
          .order("period_end", { ascending: false }).limit(50)
      : Promise.resolve({ data: [] as any[] }),
  ]);
  const etfData = etfRows ?? [];
  const { data: fredRows } = fredSeries.length
    ? await supabase.from("ai_economy_observations").select("series_id,period_start,value,unit").in("series_id", fredSeries.map(item => item.id)).order("period_start", { ascending: false }).limit(250)
    : { data: [] as any[] };
  const fredByKey = new Map<string, any[]>();
  for (const item of fredSeries) fredByKey.set(item.series_key, (fredRows ?? []).filter(row => row.series_id === item.id));
  const macroDefinitions = [
    { key:"us_treasury_10y_yield_pct",label:"U.S. 10-year yield",detail:"Nominal Treasury yield",kind:"rate" },
    { key:"us_treasury_2y_yield_pct",label:"U.S. 2-year yield",detail:"Policy-sensitive Treasury yield",kind:"rate" },
    { key:"us_treasury_10y_real_yield_pct",label:"10-year real yield",detail:"Inflation-indexed Treasury yield",kind:"rate" },
    { key:"us_10y_breakeven_inflation_pct",label:"10-year breakeven",detail:"Market inflation compensation",kind:"rate" },
    { key:"us_nominal_broad_dollar_index",label:"Broad dollar index",detail:"Federal Reserve trade-weighted proxy · not ICE DXY",kind:"index" },
    { key:"federal_reserve_total_assets_usd_millions",label:"Fed total assets",detail:"Balance-sheet context · USD trillions",kind:"balance" },
  ];
  const macroCards = macroDefinitions.map(definition => {
    const rows=fredByKey.get(definition.key)??[], latest=rows[0], reference=rows[definition.kind==="balance"?1:5]??rows[rows.length-1];
    const value=latest?Number(latest.value):null, change=latest&&reference?value!-Number(reference.value):null;
    const points=rows.slice(0,24).reverse().map(row=>Number(row.value)).filter(Number.isFinite);
    const min=points.length?Math.min(...points):0,max=points.length?Math.max(...points):0;
    return {...definition,latest,value,change,points,min,max};
  });
  const formatMacroValue=(card:typeof macroCards[number])=>{
    if(card.value===null||!Number.isFinite(card.value))return "Awaiting data";
    if(card.kind==="rate")return card.value.toFixed(2)+"%";
    if(card.kind==="index")return card.value.toFixed(1);
    return "$"+(card.value/1_000_000).toFixed(2)+"T";
  };
  const formatMacroChange=(card:typeof macroCards[number])=>{
    if(card.change===null||!Number.isFinite(card.change))return "Change unavailable";
    if(card.kind==="rate"){const bp=Math.round(card.change*100);return (bp>0?"+":"")+bp+" bp vs prior week";}
    if(card.kind==="index")return (card.change>0?"+":"")+card.change.toFixed(2)+" pts vs prior week";
    const billions=card.change/1000;return (billions>0?"+":"")+billions.toFixed(1)+"B vs prior week";
  };
  const macroValue = (key:string,index=0) => { const rows=fredByKey.get(key)??[]; const value=rows[index]?.value; return value===undefined?null:Number(value); };
  const tenYear=macroValue("us_treasury_10y_yield_pct"), twoYear=macroValue("us_treasury_2y_yield_pct");
  const realYield=macroValue("us_treasury_10y_real_yield_pct"), realYieldPrior=macroValue("us_treasury_10y_real_yield_pct",5);
  const breakeven=macroValue("us_10y_breakeven_inflation_pct"), broadDollar=macroValue("us_nominal_broad_dollar_index");
  const fedAssets=macroValue("federal_reserve_total_assets_usd_millions"), fedAssetsPrior=macroValue("federal_reserve_total_assets_usd_millions",1);
  const curveSpread=tenYear!==null&&twoYear!==null?tenYear-twoYear:null;
  const realYieldChange=realYield!==null&&realYieldPrior!==null?realYield-realYieldPrior:null;
  const fedAssetsChange=fedAssets!==null&&fedAssetsPrior!==null?fedAssets-fedAssetsPrior:null;
  const curveLabel=curveSpread===null?"Unavailable":(curveSpread>0?"+":"")+curveSpread.toFixed(2)+" pp";
  const realYieldLabel=realYieldChange===null?"Change unavailable":(realYieldChange>0?"+":"")+(realYieldChange*100).toFixed(0)+" bp over comparison window";
  const fedAssetsLabel=fedAssetsChange===null?"Change unavailable":(fedAssetsChange>0?"+":"")+(fedAssetsChange/1000).toFixed(1)+"B USD";
  const macroReadings = [
    {asset:"GOLD",title:"Real-rate pressure",value:realYield===null?"Unavailable":realYield.toFixed(2)+"%",detail:realYieldChange===null?"Real-yield change unavailable":realYieldChange>0?"Real yields have risen over the comparison window, a potential valuation headwind for non-yielding gold.":realYieldChange<0?"Real yields have eased over the comparison window, potentially reducing the opportunity cost of holding gold.":"Real yields are broadly unchanged.",status:realYieldChange===null?"Missing":realYieldChange>0?"Headwind":"Relief / neutral"},
    {asset:"NASDAQ",title:"Discount-rate context",value:realYield===null?"Unavailable":realYield.toFixed(2)+"% real yield",detail:"Real yields help frame equity discount rates; earnings growth, guidance and valuation are still required.",status:realYield===null?"Missing":"Context only"},
    {asset:"BITCOIN",title:"Rates and liquidity context",value:fedAssets===null?"Unavailable":"Fed assets "+(fedAssets/1_000_000).toFixed(2)+"T USD",detail:"Fed assets are only a domestic balance-sheet proxy. They do not measure global liquidity or determine Bitcoin direction.",status:fedAssets===null?"Missing":"Partial proxy"},
    {asset:"DOLLAR",title:"Dollar and curve context",value:broadDollar===null?"Unavailable":"Broad index "+broadDollar.toFixed(1),detail:"The broad trade-weighted dollar proxy is not ICE DXY. Relative growth and policy-rate differentials remain missing.",status:broadDollar===null?"Missing":"Partial proxy"},
  ];
  const etfObservationCount = etfTotalCount ?? etfData.length;
  const latestEtf = etfData[0];
  const flowTotal = (rows: typeof etfData) => rows.reduce((sum, row) => sum + Number(row.value || 0), 0);
  const formatUsd = (value: number) => {
    const absolute = Math.abs(value);
    const amount = absolute >= 1_000_000_000 ? "$" + (absolute / 1_000_000_000).toFixed(2) + "B"
      : absolute >= 1_000_000 ? "$" + (absolute / 1_000_000).toFixed(1) + "M"
      : "$" + absolute.toLocaleString("en-US", { maximumFractionDigits: 0 });
    return (value < 0 ? "−" : value > 0 ? "+" : "") + amount;
  };
  const capexByTicker = new Map<string, any>();
  for (const row of capexRows ?? []) {
    const ticker = String(row.metadata?.ticker ?? "UNKNOWN");
    if (!capexByTicker.has(ticker)) capexByTicker.set(ticker, row);
  }
  const currentCapexCount = Array.from(capexByTicker.values()).filter(row => String(row.period_end ?? "") >= "2024-01-01").length;
  const fiveSessionFlows = flowTotal(etfData.slice(0, 5));
  const twentySessionFlows = flowTotal(etfData.slice(0, 20));
  const capexCoverageLabel = capexByTicker.size
    ? currentCapexCount + " of " + capexByTicker.size + " tracked companies have FY2024+ annual observations"
    : "Annual company capex observations are not yet available";
  const biasTone: Record<string, string> = {
    bullish: "border-emerald-300/20 bg-emerald-300/[.07] text-emerald-200",
    bearish: "border-rose-300/20 bg-rose-300/[.07] text-rose-200",
    neutral: "border-slate-300/15 bg-white/[.04] text-slate-300",
    mixed: "border-amber-300/20 bg-amber-300/[.07] text-amber-200",
  };

  return <main className="min-h-screen bg-[#07111f] px-4 py-7 text-slate-100 sm:px-6 lg:px-8">
    <div className="mx-auto max-w-7xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/dashboard" className="text-xs text-cyan-200 hover:text-cyan-100">← AIS Terminal</Link>
          <p className="mt-5 text-[10px] font-bold uppercase tracking-[.2em] text-cyan-200/70">Premium intelligence desk</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">AI Economy Intelligence</h1>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-400">Track how AI infrastructure investment, compute demand, energy constraints, corporate capital expenditure and productivity transmit into macro conditions and cross-asset markets.</p>
        </div>
        {isAdmin && <Link href="/admin/ai-economy" className="rounded-xl border border-cyan-200/20 bg-cyan-200/[.06] px-4 py-2.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-200/[.1]">Research control room ↗</Link>}
      </div>

      <section className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Published briefs", String(briefs?.length ?? 0), "Latest analyst-approved research"],
          ["Tracked indicators", String(series?.length ?? 0), "Configured economic and industry series"],
          ["Market impact views", String(impacts?.length ?? 0), "Latest published asset assessments"],
          ["Data pipeline", latestRun ? latestRun.status.toUpperCase() : "NOT STARTED", latestRun?.finished_at ? "Last run " + new Date(latestRun.finished_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }) + " WAT" : "No ingestion run recorded"],
        ].map(([label, value, note]) => <div key={label} className="rounded-2xl border border-white/[.08] bg-[#0d1b2c] p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-slate-500">{label}</p>
          <p className="mt-3 text-2xl font-semibold text-slate-100">{value}</p>
          <p className="mt-1 text-xs text-slate-500">{note}</p>
        </div>)}
      </section>

      <section className="mt-8 rounded-2xl border border-cyan-200/[.14] bg-[#0d1b2c] p-5">
        <div className="flex flex-wrap items-end justify-between gap-3"><div>
          <p className="text-[10px] font-bold uppercase tracking-[.17em] text-cyan-200/70">Macro data foundation · FRED</p>
          <h2 className="mt-1 text-xl font-semibold">U.S. rates, inflation & liquidity context</h2>
          <p className="mt-2 max-w-3xl text-xs leading-6 text-slate-400">Verified FRED observations. Changes compare the latest observation with approximately five trading sessions earlier, or the prior weekly observation for Fed assets.</p>
        </div><span className="rounded-full border border-emerald-300/20 bg-emerald-300/[.06] px-3 py-1.5 text-[9px] font-bold uppercase tracking-wide text-emerald-200">{fredRows?.length ? "FRED observations loaded" : "Awaiting FRED data"}</span></div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {macroCards.map(card => <article key={card.key} className="rounded-xl border border-white/[.07] bg-black/15 p-4">
            <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.12em] text-slate-300">{card.label}</p><p className="mt-1 text-[10px] leading-4 text-slate-500">{card.detail}</p></div><span className="rounded-md border border-cyan-200/15 bg-cyan-200/[.05] px-2 py-1 text-[9px] text-cyan-100">FRED</span></div>
            <p className="mt-4 text-2xl font-semibold tabular-nums text-slate-100">{formatMacroValue(card)}</p>
            <p className={"mt-1 text-[10px] font-medium tabular-nums "+(card.change===null?"text-slate-500":card.change>0?"text-amber-200":card.change<0?"text-cyan-200":"text-slate-400")}>{formatMacroChange(card)}</p>
            <div className="mt-4 flex h-10 items-end gap-[3px]" aria-label={card.label+" recent observation history"}>
              {card.points.length?card.points.map((point,index)=>{const range=card.max-card.min;const height=range>0?18+((point-card.min)/range)*82:50;return <span key={index} className="min-w-0 flex-1 rounded-t-[2px] bg-cyan-200/50" style={{height:height+"%"}}/>;}):<span className="text-[10px] text-slate-600">No history available</span>}
            </div>
            <p className="mt-3 border-t border-white/[.06] pt-2 text-[9px] text-slate-500">Latest observation: {card.latest?.period_start??"Not available"}</p>
          </article>)}
        </div>
        <p className="mt-4 text-[10px] leading-5 text-slate-500">Real yields and breakeven inflation are distinct measures. The broad dollar index is not ICE DXY. Fed total assets are a domestic balance-sheet indicator, not a complete global-liquidity measure. These are macro context, not standalone trade signals.</p>
      </section>

      <section className="mt-8 rounded-2xl border border-violet-200/[.14] bg-[#0d1b2c] p-5">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.17em] text-violet-200/70">Macro intelligence layer · v1</p><h2 className="mt-1 text-xl font-semibold">Rates, curve & liquidity transmission</h2><p className="mt-2 max-w-3xl text-xs leading-6 text-slate-400">Rule-based interpretation of observed FRED inputs. These are conditional macro context, not forecasts or trade recommendations.</p></div><span className="rounded-full border border-violet-200/20 bg-violet-200/[.06] px-3 py-1.5 text-[9px] font-bold uppercase tracking-wide text-violet-100">Observed data · conditional reading</span></div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">10Y − 2Y curve spread</p><p className="mt-3 text-2xl font-semibold tabular-nums">{curveLabel}</p><p className="mt-2 text-[10px] leading-5 text-slate-500">Calculated from latest nominal Treasury yields. Positive = steeper/normal; negative = inverted.</p></article>
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Real-yield change</p><p className="mt-3 text-2xl font-semibold tabular-nums">{realYieldLabel}</p><p className="mt-2 text-[10px] leading-5 text-slate-500">Latest versus approximately five observations earlier; higher real yields can tighten financial conditions.</p></article>
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Inflation compensation</p><p className="mt-3 text-2xl font-semibold tabular-nums">{breakeven===null?"Unavailable":breakeven.toFixed(2)+"%"}</p><p className="mt-2 text-[10px] leading-5 text-slate-500">10-year breakeven is a market-based measure, not a pure forecast of future CPI.</p></article>
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Fed balance-sheet change</p><p className="mt-3 text-2xl font-semibold tabular-nums">{fedAssetsLabel}</p><p className="mt-2 text-[10px] leading-5 text-slate-500">Weekly observation comparison. This is not a comprehensive global-liquidity measure.</p></article>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {macroReadings.map(item => <article key={item.asset} className="rounded-xl border border-white/[.07] bg-black/15 p-4"><p className="text-[10px] font-bold tracking-[.13em] text-violet-200">{item.asset} · MACRO LENS</p><p className="mt-3 text-sm font-semibold text-slate-100">{item.title}</p><p className="mt-2 text-lg font-semibold tabular-nums text-slate-100">{item.value}</p><p className="mt-2 text-[10px] leading-5 text-slate-400">{item.detail}</p><span className="mt-3 inline-flex rounded-full border border-white/[.08] bg-white/[.04] px-2 py-1 text-[9px] uppercase tracking-wide text-slate-300">{item.status}</span></article>)}
        </div>
        <p className="mt-4 text-[10px] leading-5 text-slate-500">Coverage gaps: global liquidity, U.S.-peer rate differentials, peer growth, official central-bank gold purchases, energy prices and semiconductor-cycle data are not yet integrated. Missing inputs are deliberately not inferred.</p>
      </section>

      <section className="mt-8">
        <div className="flex items-end justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[.17em] text-cyan-200/70">Cross-asset transmission</p><h2 className="mt-1 text-xl font-semibold">What the AI economy means for markets</h2></div><span className="text-[10px] text-slate-500">Analyst assessments · not live signals</span></div>
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {ASSETS.map(asset => <article key={asset.symbol} className="rounded-2xl border border-white/[.08] bg-[linear-gradient(145deg,#11243a,#0b1929)] p-4">
            <p className="text-[10px] font-bold tracking-[.15em] text-cyan-200">{asset.symbol}</p>
            <h3 className="mt-2 text-lg font-semibold">{asset.name}</h3>
            <p className="mt-2 text-xs leading-6 text-slate-400">{asset.note}</p>
            <div className="mt-4 border-t border-white/[.07] pt-3">
              {impacts?.filter(item => item.asset === asset.symbol).slice(0, 2).length ? impacts.filter(item => item.asset === asset.symbol).slice(0, 2).map(item => <div key={item.id} className="mb-2 last:mb-0">
                <span className={"inline-flex rounded-full border px-2 py-1 text-[9px] font-bold uppercase " + (biasTone[item.bias] || biasTone.neutral)}>{item.bias} · {item.confidence}</span>
                <p className="mt-1 text-[11px] leading-5 text-slate-400">{item.rationale}</p>
              </div>) : <p className="text-[11px] text-slate-500">No analyst impact assessment published yet.</p>}
            </div>
          </article>)}
        </div>
      </section>

      <section className="mt-8 rounded-2xl border border-cyan-200/[.14] bg-[linear-gradient(145deg,#10243a,#0b1929)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.17em] text-cyan-200/70">Cross-asset transmission engine · v1</p>
            <h2 className="mt-1 text-xl font-semibold">Evidence monitor</h2>
            <p className="mt-2 max-w-3xl text-xs leading-6 text-slate-400">A transparent evidence layer connecting the available AI-economy datasets to Gold, Nasdaq, Bitcoin and the U.S. dollar. It reports observed inputs and missing confirmation; it does not generate buy or sell signals.</p>
          </div>
          <span className="rounded-full border border-amber-200/20 bg-amber-200/[.06] px-3 py-1.5 text-[9px] font-bold uppercase tracking-wide text-amber-100">Evidence only · not a trade signal</span>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4">
            <p className="text-[10px] font-bold tracking-[.14em] text-cyan-200">XAUUSD · GOLD</p>
            <p className="mt-3 text-sm font-semibold text-slate-100">Macro confirmation missing</p>
            <p className="mt-2 text-[11px] leading-5 text-slate-400">AI infrastructure can raise electricity and commodity demand, but this dataset does not yet measure the effect on gold.</p>
            <p className="mt-3 border-t border-white/[.07] pt-3 text-[10px] leading-5 text-amber-100/80">Needed: real yields, inflation expectations, central-bank gold demand and energy prices.</p>
          </article>
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4">
            <p className="text-[10px] font-bold tracking-[.14em] text-cyan-200">NAS100 · NASDAQ</p>
            <p className="mt-3 text-sm font-semibold text-slate-100">Corporate investment evidence available</p>
            <p className="mt-2 text-[11px] leading-5 text-slate-400">{currentCapexCount} of {capexByTicker.size} tracked companies have FY2024+ annual capex observations. Latest disclosed company-wide capex is an investment proxy, not AI-only spending.</p>
            <p className="mt-3 border-t border-white/[.07] pt-3 text-[10px] leading-5 text-amber-100/80">Needed: semiconductor sales, earnings revisions, guidance and real yields before assessing equity-market transmission.</p>
          </article>
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4">
            <p className="text-[10px] font-bold tracking-[.14em] text-cyan-200">BTCUSD · BITCOIN</p>
            <p className="mt-3 text-sm font-semibold text-slate-100">ETF flow pressure observable</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-white/[.04] p-2"><p className="text-[9px] text-slate-500">5 sessions</p><p className={"mt-1 text-xs font-semibold " + (fiveSessionFlows >= 0 ? "text-emerald-200" : "text-rose-200")}>{formatUsd(fiveSessionFlows)}</p></div>
              <div className="rounded-lg bg-white/[.04] p-2"><p className="text-[9px] text-slate-500">20 sessions</p><p className={"mt-1 text-xs font-semibold " + (twentySessionFlows >= 0 ? "text-emerald-200" : "text-rose-200")}>{formatUsd(twentySessionFlows)}</p></div>
            </div>
            <p className="mt-3 border-t border-white/[.07] pt-3 text-[10px] leading-5 text-amber-100/80">ETF flows are one institutional-demand input. Needed: real yields, global liquidity and price/volume confirmation.</p>
          </article>
          <article className="rounded-xl border border-white/[.07] bg-black/15 p-4">
            <p className="text-[10px] font-bold tracking-[.14em] text-cyan-200">DXY · U.S. DOLLAR</p>
            <p className="mt-3 text-sm font-semibold text-slate-100">Macro confirmation missing</p>
            <p className="mt-2 text-[11px] leading-5 text-slate-400">AI investment may affect relative growth and capital flows, but current AIS observations do not establish a dollar direction.</p>
            <p className="mt-3 border-t border-white/[.07] pt-3 text-[10px] leading-5 text-amber-100/80">Needed: U.S. versus peer growth, rate differentials, Treasury yields and risk sentiment.</p>
          </article>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[.06] bg-black/10 px-3 py-3 text-[10px] text-slate-400">
          <span>Current evidence: {etfData.length ? "ETF flow history loaded" : "ETF flow history unavailable"} · {capexCoverageLabel}</span>
          <span>Analyst review required before any market-impact assessment is published.</span>
        </div>
      </section>

      <section className="mt-8 grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
        <div className="rounded-2xl border border-white/[.08] bg-[#0d1b2c] p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-cyan-200/70">Institutional capital flows</p><h2 className="mt-1 text-lg font-semibold">U.S. spot Bitcoin ETF flows</h2><p className="mt-1 text-[11px] text-slate-500">Daily aggregate net subscriptions and redemptions · USD</p></div>
            <span className="rounded-full border border-emerald-300/20 bg-emerald-300/[.06] px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide text-emerald-200">{etfData.length ? "Dataset loaded" : "Awaiting data"}</span>
          </div>
          {latestEtf ? <>
            <div className="mt-5 grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-black/15 p-3"><p className="text-[9px] uppercase tracking-wide text-slate-500">Latest session</p><p className={"mt-2 text-sm font-semibold " + (Number(latestEtf.value) >= 0 ? "text-emerald-200" : "text-rose-200")}>{formatUsd(Number(latestEtf.value))}</p><p className="mt-1 text-[9px] text-slate-500">{latestEtf.period_start}</p></div>
              <div className="rounded-xl bg-black/15 p-3"><p className="text-[9px] uppercase tracking-wide text-slate-500">Last 5 sessions</p><p className={"mt-2 text-sm font-semibold " + (flowTotal(etfData.slice(0,5)) >= 0 ? "text-emerald-200" : "text-rose-200")}>{formatUsd(flowTotal(etfData.slice(0,5)))}</p><p className="mt-1 text-[9px] text-slate-500">Rolling total</p></div>
              <div className="rounded-xl bg-black/15 p-3"><p className="text-[9px] uppercase tracking-wide text-slate-500">Last 20 sessions</p><p className={"mt-2 text-sm font-semibold " + (flowTotal(etfData.slice(0,20)) >= 0 ? "text-emerald-200" : "text-rose-200")}>{formatUsd(flowTotal(etfData.slice(0,20)))}</p><p className="mt-1 text-[9px] text-slate-500">Rolling total</p></div>
            </div>
            <div className="mt-5"><div className="mb-2 flex items-center justify-between"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Recent sessions</p><p className="text-[9px] text-slate-500">Newest first</p></div>
              <div className="space-y-1.5">{etfData.slice(0,7).map(row => <div key={row.period_start} className="flex items-center justify-between rounded-lg border border-white/[.04] px-3 py-2"><span className="text-[11px] text-slate-400">{row.period_start}</span><span className={"text-xs font-semibold tabular-nums " + (Number(row.value) >= 0 ? "text-emerald-200" : "text-rose-200")}>{formatUsd(Number(row.value))}</span></div>)}</div>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[.06] pt-3 text-[9px] text-slate-500"><span>{etfData.length > 0 ? "Showing " + etfData.length + " recent observations · " + etfObservationCount + " fetched" : ""}</span><a href={latestEtf.source_url} target="_blank" rel="noreferrer" className="text-cyan-200 hover:text-cyan-100">TFTC source ↗</a></div>
          </> : <p className="mt-5 rounded-xl border border-dashed border-white/10 p-5 text-xs text-slate-500">ETF flow observations will appear after successful collection.</p>}
          <p className="mt-3 text-[10px] leading-5 text-slate-500">Flow data is a secondary aggregate dataset. Positive values indicate net inflows; negative values indicate net outflows. Flows are one input to BTC analysis, not a standalone trading signal.</p>
        </div>
        <div className="rounded-2xl border border-white/[.08] bg-[#0d1b2c] p-5">
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-cyan-200/70">Corporate investment monitor</p><h2 className="mt-1 text-lg font-semibold">Hyperscaler & semiconductor capex</h2>
          <p className="mt-1 text-[11px] text-slate-500">Latest annual company-wide capital expenditure disclosures · annual series only</p>
          <div className="mt-4 rounded-xl border border-white/[.06] bg-black/10 px-3 py-2 text-[10px] text-slate-400">Coverage check: {currentCapexCount} of {capexByTicker.size} tracked companies have FY2024 or newer observations.</div>
          <div className="mt-3 space-y-2">
            {Array.from(capexByTicker.entries()).map(([ticker, row]) => {
              const isHistoricalOnly = String(row.period_end ?? "") < "2024-01-01";
              const periodYear = row.period_end ? String(row.period_end).slice(0, 4) : "—";
              return <div key={ticker} className="rounded-xl border border-white/[.06] bg-black/10 p-3">
                <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold text-slate-200">{ticker}</p><p className="mt-1 text-[10px] text-slate-500">{row.metadata?.company ?? "Company"} · period ended {row.period_end ?? "—"} · filed {row.metadata?.filed ?? "—"}</p></div>
                  {isHistoricalOnly ? <span className="text-right text-[10px] font-semibold text-amber-200">Historical only<br/>FY {periodYear}</span> : <p className="text-sm font-semibold tabular-nums text-slate-100">{formatUsd(Number(row.value))}</p>}
                </div>
              </div>;
            })}
            {!capexByTicker.size && <p className="rounded-xl border border-dashed border-white/10 p-5 text-xs text-slate-500">Company capex observations will appear after successful collection.</p>}
          </div>
          <p className="mt-4 text-[10px] leading-5 text-amber-200/70">Important: these are company-wide PP&E cash expenditures, not AI-only spending. Historical-only companies are deliberately flagged rather than shown as current values.</p>
        </div>
      </section>

      <section className="mt-8 grid gap-5 lg:grid-cols-[1.15fr_.85fr]">
        <div className="rounded-2xl border border-white/[.08] bg-[#0d1b2c] p-5">
          <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-cyan-200/70">Research feed</p><h2 className="mt-1 text-lg font-semibold">Latest analyst briefs</h2></div><span className="text-[10px] text-slate-500">Reviewed before publication</span></div>
          <div className="mt-4 space-y-3">
            {latestBrief ? briefs?.map(brief => <article key={brief.id} className="rounded-xl border border-white/[.07] bg-black/10 p-4">
              <p className="text-[9px] uppercase tracking-[.15em] text-slate-500">{brief.published_at ? new Date(brief.published_at).toLocaleDateString("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }) : "Published"}</p>
              <Link href={"/ai-economy/" + brief.slug} className="mt-2 block text-sm font-semibold text-slate-100 hover:text-cyan-100">{brief.title} ↗</Link>
              <p className="mt-2 text-xs leading-6 text-slate-400">{brief.summary}</p>
            </article>) : <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs leading-6 text-slate-500">No AI Economy brief has been approved and published yet. New research will appear here after analyst review.</div>}
          </div>
        </div>
        <div className="rounded-2xl border border-white/[.08] bg-[#0d1b2c] p-5">
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-cyan-200/70">Research coverage</p><h2 className="mt-1 text-lg font-semibold">Intelligence modules</h2>
          <div className="mt-4 space-y-2">
            {[
              ["AI infrastructure", "Semiconductors, compute capacity, data-centre investment"],
              ["Energy & commodities", "Power demand, grid constraints, gas, copper and uranium"],
              ["Corporate capex", "Hyperscaler spending, earnings guidance and supply chains"],
              ["Institutional flows", "BTC ETF flows, liquidity and capital allocation"],
              ["Macro transmission", "Growth, inflation, productivity, yields and policy"],
              ["Scenarios", "Bull, base, bear and tail-risk paths with invalidation levels"],
            ].map(([title, description]) => <div key={title} className="rounded-xl border border-white/[.06] bg-black/10 p-3">
              <p className="text-xs font-semibold text-slate-200">{title}</p><p className="mt-1 text-[11px] leading-5 text-slate-500">{description}</p>
            </div>)}
          </div>
          <p className="mt-4 text-[10px] leading-5 text-slate-500">Data freshness is reported from the last successful ingestion. Empty modules mean the dataset has not yet been populated; no market values are fabricated.</p>
        </div>
      </section>
      <p className="mt-7 text-[10px] leading-5 text-slate-600">Research for educational and analytical purposes. Market impact assessments are conditional scenarios, not guarantees or personalized investment recommendations.</p>
    </div>
  </main>;
}
