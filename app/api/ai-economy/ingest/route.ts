import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SEC_USER_AGENT = "Intermarket Strategist research operations (abdulkadir.intermarket@gmail.com)";

type SecFact = {
  start?: string;
  end?: string;
  val: number;
  form?: string;
  fp?: string;
  filed?: string;
  accn?: string;
  fy?: number;
};

type SecCompanyFacts = {
  entityName?: string;
  facts?: {
    "us-gaap"?: Record<string, {
      units?: Record<string, SecFact[]>;
    }>;
  };
};

// Issuers do not all use the same standard XBRL element for cash capex.
// Keep the established tag first, then fall back to the standard productive-assets tag.
const SEC_CAPEX_TAGS = [
  "PaymentsToAcquirePropertyPlantAndEquipment",
  "PaymentsToAcquireProductiveAssets",
] as const;

function annualFactsForTag(facts: SecCompanyFacts, tag: string) {
  const values = facts.facts?.["us-gaap"]?.[tag]?.units?.USD ?? [];
  const selected = new Map<string, SecFact>();
  for (const fact of values) {
    if (fact.form !== "10-K" || fact.fp !== "FY" || !fact.start || !fact.end || !Number.isFinite(fact.val)) continue;
    const durationDays = (Date.parse(fact.end) - Date.parse(fact.start)) / 86400000;
    if (durationDays < 330 || durationDays > 400) continue;
    const previous = selected.get(fact.end);
    if (!previous || String(fact.filed || "") > String(previous.filed || "")) selected.set(fact.end, fact);
  }
  return [...selected.values()].sort((a, b) => String(a.end).localeCompare(String(b.end))).slice(-8);
}

function chooseAnnualCapexFacts(facts: SecCompanyFacts) {
  const candidates = SEC_CAPEX_TAGS.map((tag, priority) => ({
    tag,
    priority,
    periods: annualFactsForTag(facts, tag),
  })).filter(candidate => candidate.periods.length > 0);

  candidates.sort((a, b) => {
    const latestA = String(a.periods[a.periods.length - 1].end || "");
    const latestB = String(b.periods[b.periods.length - 1].end || "");
    return latestB.localeCompare(latestA) || a.priority - b.priority;
  });

  return candidates[0] ?? null;
}

const companies = [
  { ticker: "MSFT", name: "Microsoft", cik: "0000789019" },
  { ticker: "GOOGL", name: "Alphabet", cik: "0001652044" },
  { ticker: "AMZN", name: "Amazon", cik: "0001018724" },
  { ticker: "META", name: "Meta Platforms", cik: "0001326801" },
  { ticker: "NVDA", name: "NVIDIA", cik: "0001045810" },
];

function parseUsMillions(value: string) {
  const cleaned = value.trim().replace(/,/g, "");
  if (!cleaned || cleaned === "-" || cleaned === "—") return null;
  const negative = /^\(.*\)$/.test(cleaned);
  const numeric = Number(cleaned.replace(/[()]/g, ""));
  return Number.isFinite(numeric) ? (negative ? -numeric : numeric) : null;
}

function parseFarsideDate(value: string) {
  const match = value.trim().match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
  if (!match) return null;
  const months: Record<string, string> = {
    Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
    Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12",
  };
  const month = months[match[2]];
  if (!month) return null;
  return `${match[3]}-${month}-${match[1].padStart(2, "0")}`;
}

function htmlCellText(value: string) {
  return value.replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&minus;/gi, "-")
    .replace(/&#8211;|&ndash;/gi, "–")
    .replace(/&#8217;|&rsquo;/gi, "’")
    .replace(/\s+/g, " ")
    .trim();
}

async function getActiveSource(supabase: ReturnType<typeof createAdminClient>, key: string) {
  const { data, error } = await supabase.from("ai_economy_sources")
    .select("id,name,base_url,is_active,trust_level")
    .eq("source_key", key).maybeSingle();
  if (error) throw new Error(`Source registry lookup failed for ${key}: ${error.code || "unknown"} — ${error.message}`);
  if (!data) throw new Error(`Source registry entry not found: ${key}`);
  if (!data.is_active) throw new Error(`Source is disabled: ${data.name}`);
  return data;
}

async function startRun(supabase: ReturnType<typeof createAdminClient>, sourceId: string, jobKey: string) {
  const { data, error } = await supabase.from("ai_economy_ingestion_runs")
    .insert({ source_id: sourceId, job_key: jobKey, status: "running" })
    .select("id").single();
  if (error || !data) throw new Error(error?.message || "Could not create ingestion run.");
  return data.id as string;
}

async function finishRun(
  supabase: ReturnType<typeof createAdminClient>,
  runId: string,
  status: "succeeded" | "partial" | "failed",
  received: number,
  written: number,
  errorSummary?: string,
) {
  const { error } = await supabase.from("ai_economy_ingestion_runs").update({
    status, records_received: received, records_written: written,
    error_summary: errorSummary ? errorSummary.slice(0, 1000) : null,
    finished_at: new Date().toISOString(),
  }).eq("id", runId);
  if (error) throw new Error(`Could not finalize ingestion run: ${error.message}`);
}

async function upsertSeries(
  supabase: ReturnType<typeof createAdminClient>,
  series: { series_key: string; label: string; category: string; unit: string; frequency: string; description: string; source_id: string },
) {
  const { data, error } = await supabase.from("ai_economy_series")
    .upsert({ ...series, is_active: true }, { onConflict: "series_key" })
    .select("id").single();
  if (error || !data) throw new Error(error?.message || "Could not register data series.");
  return data.id as string;
}


type SecSubmissionRecent = { form?: string[]; filingDate?: string[]; reportDate?: string[]; accessionNumber?: string[]; primaryDocument?: string[] };
type SecSubmissions = { filings?: { recent?: SecSubmissionRecent } };

function extractIssuerNarrativeCapex(ticker: string, html: string) {
  const text = htmlCellText(html.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<\/(p|div|tr|td|th|li|h[1-6])>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&#x([0-9a-f]+);/gi,(_,hex:string)=>String.fromCodePoint(parseInt(hex,16))).replace(/&#(\d+);/g,(_,code:string)=>String.fromCodePoint(Number(code))).replace(/\s+/g," "));
  if(ticker==="AMZN"){
    const m=[...text.matchAll(/Cash\s+capital\s+expenditures\s+were\s+\$\s*([\d,.]+)\s+billion\s*,?\s+and\s+\$\s*([\d,.]+)\s+billion\s+in\s+(20\d{2})\s+and\s+(20\d{2})/gi)];
    if(m.length!==1)return [];
    return [{fiscalYear:Number(m[0][3]),valueUsd:Number(m[0][1].replace(/,/g,""))*1000000000},{fiscalYear:Number(m[0][4]),valueUsd:Number(m[0][2].replace(/,/g,""))*1000000000}];
  }
  if(ticker==="NVDA"){
    const m=[...text.matchAll(/During\s+fiscal\s+year\s+(20\d{2})\s+and\s+fiscal\s+year\s+(20\d{2})\s*,?\s+we\s+spent\s+\$\s*([\d,.]+)\s+billion\s+and\s+\$\s*([\d,.]+)\s*billion\s+on\s+capital\s+expenditures/gi)];
    if(m.length!==1)return [];
    return [{fiscalYear:Number(m[0][1]),valueUsd:Number(m[0][3].replace(/,/g,""))*1000000000},{fiscalYear:Number(m[0][2]),valueUsd:Number(m[0][4].replace(/,/g,""))*1000000000}];
  }
  return [];
}

async function ingestIssuerFilingCapex(supabase: ReturnType<typeof createAdminClient>, source: {id:string;name:string}, company: {ticker:string;name:string;cik:string}) {
  if(company.ticker!=="AMZN" && company.ticker!=="NVDA") return {received:0,written:0,error:null as string|null};
  const submissionsUrl="https://data.sec.gov/submissions/CIK"+company.cik+".json";
  const sr=await fetch(submissionsUrl,{headers:{"User-Agent":SEC_USER_AGENT,"Accept":"application/json"},cache:"no-store",signal:AbortSignal.timeout(20000)});
  if(!sr.ok)throw new Error("SEC submissions returned HTTP "+sr.status);
  const submissions=await sr.json() as SecSubmissions;
  const recent=submissions.filings?.recent;
  if(!recent)throw new Error("SEC submissions response did not contain recent filing history.");
  const filingRows=(recent.form??[]).map((form,index)=>({form,filingDate:recent.filingDate?.[index]??"",reportDate:recent.reportDate?.[index]??"",accession:recent.accessionNumber?.[index]??"",primaryDocument:recent.primaryDocument?.[index]??""}))
    .filter(row=>row.form==="10-K" && /^\d{4}-\d{2}-\d{2}$/.test(row.reportDate) && /^\d{10}-\d{2}-\d{6}$/.test(row.accession) && Boolean(row.primaryDocument))
    .sort((a,b)=>b.filingDate.localeCompare(a.filingDate));
  const latest=filingRows[0];
  if(!latest)throw new Error("No recent 10-K filing with a valid reporting period was found.");
  const filingUrl="https://www.sec.gov/Archives/edgar/data/"+String(Number(company.cik))+"/"+latest.accession.replace(/-/g,"")+"/"+latest.primaryDocument;
  const fr=await fetch(filingUrl,{headers:{"User-Agent":SEC_USER_AGENT,"Accept":"text/html,application/xhtml+xml"},cache:"no-store",signal:AbortSignal.timeout(25000)});
  if(!fr.ok)throw new Error("SEC original 10-K returned HTTP "+fr.status);
  const extracted=extractIssuerNarrativeCapex(company.ticker,await fr.text());
  if(!extracted.length)return {received:0,written:0,error:"Latest 10-K did not contain one unambiguous supported capex disclosure pattern; no narrative value was stored."};
  const periods=new Map<number,{reportDate:string;priorReportDate:string|null}>();
  for(let i=0;i<filingRows.length;i++){
    const row=filingRows[i], year=Number(row.reportDate.slice(0,4));
    if(!periods.has(year))periods.set(year,{reportDate:row.reportDate,priorReportDate:filingRows[i+1]?.reportDate??null});
  }
  const validated=extracted.flatMap(item=>{
    const p=periods.get(item.fiscalYear); if(!p)return [];
    const start=p.priorReportDate?new Date(Date.parse(p.priorReportDate+"T00:00:00Z")+86400000).toISOString().slice(0,10):item.fiscalYear+"-01-01";
    return p.reportDate>start?[{fiscalYear:item.fiscalYear,valueUsd:item.valueUsd,periodStart:start,periodEnd:p.reportDate}]:[];
  });
  if(!validated.length)return {received:extracted.length,written:0,error:"Capex values were found, but matching fiscal-period dates could not be validated from SEC filing history."};
  const seriesId=await upsertSeries(supabase,{series_key:"company_capex_"+company.ticker.toLowerCase()+"_usd",label:"Annual capital expenditures — "+company.name+" ("+company.ticker+")",category:"ai_capex",unit:"USD",frequency:"annual",description:"Company-wide capital expenditures disclosed in the issuer's 10-K narrative. This is an infrastructure investment proxy, not an AI-only capex figure.",source_id:source.id});
  let written=0;
  for(const item of validated){
    const observation={series_id:seriesId,source_id:source.id,period_start:item.periodStart,period_end:item.periodEnd,observed_at:new Date().toISOString(),value:item.valueUsd,unit:"USD",source_url:filingUrl,source_label:"SEC Form 10-K — "+company.name+" ("+company.ticker+")",metadata:{company:company.name,ticker:company.ticker,form:"10-K",fiscal_period:"FY",fiscal_year:item.fiscalYear,filing_date:latest.filingDate,report_date:item.periodEnd,accession:latest.accession,reported_value_usd:item.valueUsd,reported_unit:"USD",source_method:"issuer_10k_narrative",methodology:"Issuer-specific exact-phrase extraction from the latest SEC 10-K. Converted from explicitly stated USD billions. Company-wide capex; not AI-specific.",extraction_status:"pattern_validated",filing_url:filingUrl}};
    const {error}=await supabase.from("ai_economy_observations").upsert(observation,{onConflict:"series_id,source_id,period_start,source_url"});
    if(error)throw new Error("Could not store filing-level capex for "+company.ticker+": "+error.message);
    written++;
  }
  return {received:extracted.length,written,error:null as string|null};
}


function quarterlyFactsForTag(facts: SecCompanyFacts, tag: string) {
  const values = facts.facts?.["us-gaap"]?.[tag]?.units?.USD ?? [];
  const groups = new Map<string, SecFact[]>();
  for (const fact of values) {
    if (!fact.start || !fact.end || !Number.isFinite(fact.val) || !fact.fy) continue;
    if (fact.form !== "10-Q" && fact.form !== "10-K") continue;
    if (!["Q1", "Q2", "Q3", "FY"].includes(fact.fp || "")) continue;
    const days = (Date.parse(fact.end) - Date.parse(fact.start)) / 86400000;
    if (days < 55 || days > 400) continue;
    const key = String(fact.fy) + ":" + fact.fp;
    groups.set(key, [...(groups.get(key) ?? []), fact]);
  }
  const pick = (fy: number, fp: string, min: number, max: number) =>
    (groups.get(String(fy) + ":" + fp) ?? [])
      .filter(f => {
        const days = (Date.parse(f.end!) - Date.parse(f.start!)) / 86400000;
        return days >= min && days <= max;
      })
      .sort((a,b) => String(b.end || "").localeCompare(String(a.end || "")) || String(b.filed || "").localeCompare(String(a.filed || "")))[0] ?? null;
  const years = [...new Set([...groups.keys()].map(k => Number(k.split(":")[0])))].sort((a,b)=>a-b);
  const result: Array<{start:string;end:string;value:number;fy:number;quarter:string;filed?:string;accession?:string}> = [];
  for (const fy of years) {
    const q1 = pick(fy,"Q1",55,125);
    const q2d = pick(fy,"Q2",55,125);
    const q2y = pick(fy,"Q2",145,225);
    const q3d = pick(fy,"Q3",55,125);
    const q3y = pick(fy,"Q3",235,315);
    const annual = pick(fy,"FY",325,400);
    const add = (f:SecFact|null,v:number,q:string,start:string,end:string) => {
      if (f && Number.isFinite(v) && v >= 0 && end > start) result.push({start,end,value:v,fy,quarter:q,filed:f.filed,accession:f.accn});
    };
    if (q1) add(q1,Math.abs(q1.val),"Q1",q1.start!,q1.end!);
    if (q2d) add(q2d,Math.abs(q2d.val),"Q2",q2d.start!,q2d.end!);
    else if (q2y && q1 && q2y.start && q2y.end && q1.start && q1.end && q2y.start===q1.start && q2y.end>q1.end) add(q2y,Math.abs(q2y.val)-Math.abs(q1.val),"Q2",new Date(Date.parse(q1.end)+86400000).toISOString().slice(0,10),q2y.end);
    if (q3d) add(q3d,Math.abs(q3d.val),"Q3",q3d.start!,q3d.end!);
    else if (q3y && q2y && q3y.start && q3y.end && q2y.start && q2y.end && q3y.start===q2y.start && q3y.end>q2y.end) add(q3y,Math.abs(q3y.val)-Math.abs(q2y.val),"Q3",new Date(Date.parse(q2y.end)+86400000).toISOString().slice(0,10),q3y.end);
    if (annual && q3y && annual.start && annual.end && q3y.start && q3y.end && annual.start===q3y.start && annual.end>q3y.end) add(annual,Math.abs(annual.val)-Math.abs(q3y.val),"Q4",new Date(Date.parse(q3y.end)+86400000).toISOString().slice(0,10),annual.end);
  }
  return result.sort((a,b)=>a.end.localeCompare(b.end));
}


const SEC_OPERATING_METRICS = [
  {
    key: "revenue",
    label: "Revenue",
    category: "company_fundamentals",
    tags: ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet"],
    description: "Reported total company revenue from SEC CompanyFacts. This is a company-wide operating metric, not AI-specific revenue.",
  },
  {
    key: "rd_expense",
    label: "Research and development expense",
    category: "company_fundamentals",
    tags: ["ResearchAndDevelopmentExpense"],
    description: "Reported company-wide research and development expense from SEC CompanyFacts. This is not a direct measure of AI-only research spending.",
  },
] as const;

async function ingestSecOperatingMetrics(
  supabase: ReturnType<typeof createAdminClient>,
  source: {id:string;name:string},
  company: {ticker:string;name:string;cik:string},
  facts: SecCompanyFacts,
) {
  let received = 0;
  let written = 0;
  const errors: string[] = [];
  const sourceUrl = "https://data.sec.gov/api/xbrl/companyfacts/CIK" + company.cik + ".json";

  for (const metric of SEC_OPERATING_METRICS) {
    try {
      const candidates = metric.tags.map((tag,priority) => ({
        tag,
        priority,
        annual: annualFactsForTag(facts,tag),
        quarterly: quarterlyFactsForTag(facts,tag),
      })).filter(candidate => candidate.annual.length || candidate.quarterly.length);
      candidates.sort((a,b) => {
        const latestA = [a.annual[a.annual.length-1]?.end ?? "",a.quarterly[a.quarterly.length-1]?.end ?? ""].sort().at(-1) ?? "";
        const latestB = [b.annual[b.annual.length-1]?.end ?? "",b.quarterly[b.quarterly.length-1]?.end ?? ""].sort().at(-1) ?? "";
        return latestB.localeCompare(latestA) || a.priority-b.priority;
      });
      const selected = candidates[0];
      if (!selected) {
        errors.push(company.ticker + " " + metric.key + ": no supported SEC CompanyFacts observations were available.");
        continue;
      }

      const annual = selected.annual;
      const quarterly = selected.quarterly;
      received += annual.length + quarterly.length;

      if (annual.length) {
        const seriesId = await upsertSeries(supabase,{
          series_key:"company_" + metric.key + "_annual_" + company.ticker.toLowerCase() + "_usd",
          label:"Annual " + metric.label.toLowerCase() + " — " + company.name + " (" + company.ticker + ")",
          category:metric.category,unit:"USD",frequency:"annual",
          description:metric.description,
          source_id:source.id,
        });
        const rows = annual.map(fact => ({
          series_id:seriesId,source_id:source.id,period_start:fact.start!,period_end:fact.end!,
          observed_at:new Date().toISOString(),value:Math.abs(fact.val),unit:"USD",
          source_url:sourceUrl,source_label:"SEC CompanyFacts — " + company.name + " (" + company.ticker + ")",
          metadata:{
            company:company.name,ticker:company.ticker,form:fact.form,fiscal_period:fact.fp,
            fiscal_year:fact.fy ?? Number(fact.end!.slice(0,4)),filed:fact.filed ?? null,
            accession:fact.accn ?? null,xbrl_tag:selected.tag,source_method:"sec_companyfacts_annual",
            methodology:metric.description,
          },
        }));
        for(let offset=0;offset<rows.length;offset+=100){
          const batch=rows.slice(offset,offset+100);
          const {error}=await supabase.from("ai_economy_observations").upsert(batch,{onConflict:"series_id,source_id,period_start,source_url"});
          if(error)throw new Error(error.message);
          written+=batch.length;
        }
      }

      if (quarterly.length) {
        const seriesId = await upsertSeries(supabase,{
          series_key:"company_" + metric.key + "_quarterly_" + company.ticker.toLowerCase() + "_usd",
          label:"Quarterly " + metric.label.toLowerCase() + " — " + company.name + " (" + company.ticker + ")",
          category:metric.category,unit:"USD",frequency:"quarterly",
          description:metric.description,
          source_id:source.id,
        });
        const rows = quarterly.map(item => ({
          series_id:seriesId,source_id:source.id,period_start:item.start,period_end:item.end,
          observed_at:new Date().toISOString(),value:item.value,unit:"USD",
          source_url:sourceUrl,source_label:"SEC CompanyFacts — " + company.name + " (" + company.ticker + ")",
          metadata:{
            company:company.name,ticker:company.ticker,fiscal_year:item.fy,fiscal_quarter:item.quarter,
            form:item.quarter==="Q4"?"10-K":"10-Q",filed:item.filed ?? null,
            accession:item.accession ?? null,xbrl_tag:selected.tag,source_method:"sec_companyfacts_quarterly",
            methodology:"Reported quarterly duration fact or quarter value derived from cumulative year-to-date facts. " + metric.description,
          },
        }));
        for(let offset=0;offset<rows.length;offset+=100){
          const batch=rows.slice(offset,offset+100);
          const {error}=await supabase.from("ai_economy_observations").upsert(batch,{onConflict:"series_id,source_id,period_start,source_url"});
          if(error)throw new Error(error.message);
          written+=batch.length;
        }
      }
    } catch(error) {
      errors.push(company.ticker + " " + metric.key + ": " + (error instanceof Error?error.message:"unknown SEC metric error"));
    }
  }
  return {received,written,errors};
}

// NVIDIA's furnished quarterly earnings release can precede or be absent from
// the standard CompanyFacts feed. Use its SEC-filed EX-99.1 as a narrowly
// scoped fallback for the two income-statement metrics when newer than XBRL.
async function ingestNvdaQuarterlyOperatingFallback(
  supabase: ReturnType<typeof createAdminClient>,
  source: {id:string;name:string},
  company: {ticker:string;name:string;cik:string},
  facts: SecCompanyFacts,
) {
  if (company.ticker !== "NVDA") return {received:0,written:0,error:null as string|null};

  const latestEndFor = (tag:string) => quarterlyFactsForTag(facts,tag)
    .reduce((latest,item)=>item.end>latest?item.end:latest,"0000-00-00");
  const latestKnownEnd = [
    latestEndFor("Revenues"),
    latestEndFor("RevenueFromContractWithCustomerExcludingAssessedTax"),
    latestEndFor("ResearchAndDevelopmentExpense"),
  ].reduce((latest,value)=>value>latest?value:latest,"0000-00-00");
  if (latestKnownEnd === "0000-00-00") return {received:0,written:0,error:null as string|null};

  const response = await fetch("https://data.sec.gov/submissions/CIK"+company.cik+".json",{
    headers:{"User-Agent":SEC_USER_AGENT,"Accept":"application/json"},cache:"no-store",signal:AbortSignal.timeout(15000),
  });
  if(!response.ok) throw new Error("SEC submissions returned HTTP "+response.status+" for NVIDIA operating fallback.");
  const submissions = await response.json() as SecSubmissions;
  const recent = submissions.filings?.recent;
  if(!recent) throw new Error("SEC submissions response did not contain recent filing history.");
  const filings = (recent.form??[]).map((form,index)=>({
    form,filingDate:recent.filingDate?.[index]??"",accession:recent.accessionNumber?.[index]??"",
  })).filter(row=>row.form==="8-K" && row.filingDate>=latestKnownEnd && /^\d{10}-\d{2}-\d{6}$/.test(row.accession))
    .sort((a,b)=>b.filingDate.localeCompare(a.filingDate));

  for(const filing of filings.slice(0,8)){
    const accessionPath=filing.accession.replace(/-/g,"");
    const indexUrl="https://www.sec.gov/Archives/edgar/data/"+String(Number(company.cik))+"/"+accessionPath+"/index.json";
    const indexResponse=await fetch(indexUrl,{headers:{"User-Agent":SEC_USER_AGENT,"Accept":"application/json"},cache:"no-store",signal:AbortSignal.timeout(10000)});
    if(!indexResponse.ok)continue;
    const indexData=await indexResponse.json() as {directory?:{item?:Array<{name?:string}>}};
    const release=(indexData.directory?.item??[]).find(item=>/pr\.htm$/i.test(item.name??""));
    if(!release?.name)continue;
    const filingUrl="https://www.sec.gov/Archives/edgar/data/"+String(Number(company.cik))+"/"+accessionPath+"/"+release.name;
    const filingResponse=await fetch(filingUrl,{headers:{"User-Agent":SEC_USER_AGENT,"Accept":"text/html,application/xhtml+xml"},cache:"no-store",signal:AbortSignal.timeout(15000)});
    if(!filingResponse.ok)continue;
    const html=await filingResponse.text();
    const plain=htmlCellText(html.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/\s+/g," "));
    const dateMatch=plain.match(/quarter ended\s+([A-Za-z]+\s+\d{1,2},\s+\d{4})/i);
    if(!dateMatch)continue;
    const endDate=new Date(dateMatch[1]+" UTC");
    if(!Number.isFinite(endDate.getTime()))continue;
    const periodEnd=endDate.toISOString().slice(0,10);
    if(periodEnd<=latestKnownEnd)continue;
    const periodStart=new Date(Date.parse(latestKnownEnd+"T00:00:00Z")+86400000).toISOString().slice(0,10);
    const duration=(Date.parse(periodEnd+"T00:00:00Z")-Date.parse(periodStart+"T00:00:00Z"))/86400000;
    if(duration<70||duration>120)continue;
    // Restrict extraction to the formal income statement. The release summary near
    // the top reports rounded billions (for example "$115.8"), while the statement
    // reports exact USD millions (for example "$115,844"). Searching the whole
    // document can silently truncate the rounded summary to "115".
    const incomeStatementStart=plain.indexOf("CONDENSED CONSOLIDATED STATEMENTS OF INCOME");
    if(incomeStatementStart<0)continue;
    const incomeStatement=plain.slice(incomeStatementStart);
    const revenueMatch=incomeStatement.match(/\bRevenue\s+\$\s*([\d,]+)(?=\s|$)/i);
    const rdMatch=incomeStatement.match(/\bResearch and development\s+([\d,]+)(?=\s|$)/i);
    if(!revenueMatch||!rdMatch)continue;
    const revenueMillions=Number(revenueMatch[1].replace(/,/g,""));
    const rdMillions=Number(rdMatch[1].replace(/,/g,""));
    if(!Number.isFinite(revenueMillions)||revenueMillions<1000||
       !Number.isFinite(rdMillions)||rdMillions<=0)continue;
    const fiscalMatch=plain.match(/third quarter fiscal\s+(\d{4})/i);
    const fiscalYear=fiscalMatch?Number(fiscalMatch[1]):null;
    const values=[
      {key:"revenue",label:"Revenue",raw:revenueMatch[1],tag:"SEC 8-K EX-99.1 income statement"},
      {key:"rd_expense",label:"Research and development expense",raw:rdMatch[1],tag:"SEC 8-K EX-99.1 income statement"},
    ];
    let written=0;
    for(const metric of values){
      const seriesId=await upsertSeries(supabase,{
        series_key:"company_"+metric.key+"_quarterly_nvda_usd",
        label:"Quarterly "+metric.label.toLowerCase()+" — NVIDIA (NVDA)",
        category:"company_fundamentals",unit:"USD",frequency:"quarterly",
        description:metric.key==="revenue"?"Reported company-wide revenue from an SEC-filed earnings release. Not AI-specific.":"Reported company-wide research and development expense from an SEC-filed earnings release. Not AI-specific.",
        source_id:source.id,
      });
      const value=Number(metric.raw.replace(/,/g,""))*1000000;
      const {error}=await supabase.from("ai_economy_observations").upsert({
        series_id:seriesId,source_id:source.id,period_start:periodStart,period_end:periodEnd,
        observed_at:new Date().toISOString(),value,unit:"USD",source_url:filingUrl,
        source_label:"SEC Form 8-K Exhibit 99.1 — NVIDIA quarterly earnings release",
        metadata:{company:company.name,ticker:company.ticker,form:"8-K EX-99.1",fiscal_year:fiscalYear,
          fiscal_quarter:"Q3",filed:filing.filingDate,accession:filing.accession,
          reported_value_millions:Number(metric.raw.replace(/,/g,"")),reported_unit:"USD millions",
          source_method:"sec_8k_earnings_release_fallback",xbrl_tag:null,
          methodology:"Parsed the current-quarter column from the SEC-filed NVIDIA earnings-release income statement. Converted USD millions to USD. Used only when this filing period is newer than standard SEC CompanyFacts coverage."}
      },{onConflict:"series_id,source_id,period_start,source_url"});
      if(error)throw new Error("Could not store NVIDIA "+metric.key+" fallback: "+error.message);
      written++;
    }
    return {received:2,written,error:null as string|null};
  }
  return {received:0,written:0,error:null as string|null};
}

async function ingestSecQuarterlyCapex(supabase: ReturnType<typeof createAdminClient>, source: {id:string;name:string}, company: {ticker:string;name:string;cik:string}, facts: SecCompanyFacts) {
  const candidates = SEC_CAPEX_TAGS.map((tag,priority)=>({tag,priority,periods:quarterlyFactsForTag(facts,tag)})).filter(x=>x.periods.length);
  candidates.sort((a,b)=>b.periods[b.periods.length-1].end.localeCompare(a.periods[a.periods.length-1].end)||a.priority-b.priority);
  const selected=candidates[0];
  if(!selected)return {received:0,written:0};
  const seriesId=await upsertSeries(supabase,{
    series_key:"company_capex_quarterly_"+company.ticker.toLowerCase()+"_usd",
    label:"Quarterly capital expenditures — "+company.name+" ("+company.ticker+")",
    category:"ai_capex",unit:"USD",frequency:"quarterly",
    description:"Quarterly company-wide capex derived from SEC cash-flow facts. Cumulative Q2/Q3/Q4 figures are differenced against prior reported periods where required. Not AI-specific.",
    source_id:source.id,
  });
  const url="https://data.sec.gov/api/xbrl/companyfacts/CIK"+company.cik+".json";
  const rows=selected.periods.map(x=>({
    series_id:seriesId,source_id:source.id,period_start:x.start,period_end:x.end,
    observed_at:new Date().toISOString(),value:x.value,unit:"USD",source_url:url,
    source_label:"SEC CompanyFacts — "+company.name+" ("+company.ticker+")",
    metadata:{company:company.name,ticker:company.ticker,fiscal_year:x.fy,fiscal_quarter:x.quarter,form:x.quarter==="Q4"?"10-K":"10-Q",filed:x.filed??null,accession:x.accession??null,xbrl_tag:selected.tag,source_method:"sec_companyfacts_quarterly",methodology:"Reported or derived quarterly company-wide capex; not AI-specific."}
  }));
  for(let i=0;i<rows.length;i+=100){
    const {error}=await supabase.from("ai_economy_observations").upsert(rows.slice(i,i+100),{onConflict:"series_id,source_id,period_start,source_url"});
    if(error)throw new Error(error.message);
  }
  return {received:rows.length,written:rows.length};
}


async function ingestNvdaSupplementalQuarterlyCapex(
  supabase: ReturnType<typeof createAdminClient>,
  source: {id:string;name:string},
  company: {ticker:string;name:string;cik:string},
  facts: SecCompanyFacts,
) {
  if (company.ticker !== "NVDA") return {received:0,written:0,error:null as string|null};

  const knownPeriods = SEC_CAPEX_TAGS.flatMap(tag => quarterlyFactsForTag(facts, tag));
  const previous = knownPeriods.sort((a,b)=>b.end.localeCompare(a.end))[0];
  if (!previous) return {received:0,written:0,error:null as string|null};

  const expectedEnd = new Date(Date.parse(previous.end + "T00:00:00Z") + 91 * 86400000);
  const expectedEndText = expectedEnd.toISOString().slice(0,10);
  const filingWindowEnd = new Date(expectedEnd.getTime() + 45 * 86400000).toISOString().slice(0,10);
  const submissionsResponse = await fetch("https://data.sec.gov/submissions/CIK" + company.cik + ".json", {
    headers: {"User-Agent":SEC_USER_AGENT,"Accept":"application/json"},
    cache:"no-store",
    signal:AbortSignal.timeout(15000),
  });
  if (!submissionsResponse.ok) throw new Error("SEC submissions returned HTTP " + submissionsResponse.status);
  const submissions = await submissionsResponse.json() as SecSubmissions;
  const recent = submissions.filings?.recent;
  if (!recent) throw new Error("SEC submissions response did not contain recent filing history.");

  const candidates = (recent.form ?? []).map((form,index)=>({
    form,
    filingDate:recent.filingDate?.[index] ?? "",
    accession:recent.accessionNumber?.[index] ?? "",
  })).filter(row =>
    row.form === "8-K" &&
    row.filingDate >= expectedEndText &&
    row.filingDate <= filingWindowEnd &&
    /^\d{10}-\d{2}-\d{6}$/.test(row.accession)
  ).sort((a,b)=>b.filingDate.localeCompare(a.filingDate));

  for (const filing of candidates.slice(0,12)) {
    const accessionPath = filing.accession.replace(/-/g,"");
    const indexUrl = "https://www.sec.gov/Archives/edgar/data/" + String(Number(company.cik)) + "/" + accessionPath + "/index.json";
    const indexResponse = await fetch(indexUrl, {
      headers:{"User-Agent":SEC_USER_AGENT,"Accept":"application/json"},
      cache:"no-store",
      signal:AbortSignal.timeout(10000),
    });
    if (!indexResponse.ok) continue;
    const indexData = await indexResponse.json() as {directory?:{item?:Array<{name?:string}>}};
    const exhibit = (indexData.directory?.item ?? []).find(item =>
      /supplementalfinancialinfor.*\.html?$/i.test(item.name ?? "")
    );
    if (!exhibit?.name) continue;

    const filingUrl = "https://www.sec.gov/Archives/edgar/data/" + String(Number(company.cik)) + "/" + accessionPath + "/" + exhibit.name;
    const documentResponse = await fetch(filingUrl, {
      headers:{"User-Agent":SEC_USER_AGENT,"Accept":"text/html,application/xhtml+xml"},
      cache:"no-store",
      signal:AbortSignal.timeout(15000),
    });
    if (!documentResponse.ok) continue;
    const html = await documentResponse.text();
    const plainText = htmlCellText(html
      .replace(/<script[\s\S]*?<\/script>/gi," ")
      .replace(/<style[\s\S]*?<\/style>/gi," ")
      .replace(/<[^>]*>/g," ")
      .replace(/&nbsp;|&#160;/gi," ")
      .replace(/&#x([0-9a-f]+);/gi,(_,hex:string)=>String.fromCodePoint(parseInt(hex,16)))
      .replace(/&#(\d+);/g,(_,code:string)=>String.fromCodePoint(Number(code)))
      .replace(/\s+/g," "));
    const dateMatch = plainText.match(/For the Quarter Ended\s+([A-Za-z]+\s+\d{1,2},\s+\d{4})/i);
    if (!dateMatch) continue;
    // Parse the exact cash-flow line from normalized document text. The SEC exhibit
    // contains nested/irregular table markup, so a <tr>-based parser can capture
    // adjacent header cells (for example "2026") instead of the first period value.
    const capexRowMatch = plainText.match(/Purchases related to property and equipment and intangible assets([\s\S]{0,180}?)(?=Acquisitions, net of cash acquired and other)/i);
    if (!capexRowMatch) continue;
    const values = [...capexRowMatch[1].matchAll(/\(?-?[\d,]+(?:\.\d+)?\)?/g)]
      .map(match => Math.abs(Number(match[0].replace(/[(),]/g, ""))))
      .filter(value => Number.isFinite(value));
    // The statement has four columns: current/prior three-month and current/prior
    // nine-month values. Require all four to avoid accepting a partial/misaligned row.
    if (values.length !== 4) continue;
    const periodEndDate = new Date(dateMatch[1] + " UTC");
    if (!Number.isFinite(periodEndDate.getTime())) continue;
    const periodEnd = periodEndDate.toISOString().slice(0,10);
    const latestKnownEnd = knownPeriods.reduce((latest,item)=>item.end>latest?item.end:latest, "0000-00-00");
    if (periodEnd <= latestKnownEnd) return {received:0,written:0,error:null as string|null};
    const periodStart = new Date(Date.parse(previous.end + "T00:00:00Z") + 86400000).toISOString().slice(0,10);
    if (periodEnd <= periodStart) continue;

    const seriesId = await upsertSeries(supabase,{
      series_key:"company_capex_quarterly_nvda_usd",
      label:"Quarterly capital expenditures — NVIDIA (NVDA)",
      category:"ai_capex",
      unit:"USD",
      frequency:"quarterly",
      description:"Quarterly company-wide capex. SEC CompanyFacts is preferred; NVIDIA supplemental financial information is used as a filing-level fallback when the standard quarterly fact is not yet available. Not AI-specific.",
      source_id:source.id,
    });
    const valueUsd = values[0] * 1000000;
    const observation = {
      series_id:seriesId,
      source_id:source.id,
      period_start:periodStart,
      period_end:periodEnd,
      observed_at:new Date().toISOString(),
      value:valueUsd,
      unit:"USD",
      source_url:filingUrl,
      source_label:"SEC Form 8-K Exhibit — NVIDIA Supplemental Financial Information",
      metadata:{
        company:company.name,
        ticker:company.ticker,
        form:"8-K EX-99.3",
        fiscal_quarter:"Q3",
        period_end:periodEnd,
        filed:filing.filingDate,
        accession:filing.accession,
        reported_value_millions:values[0],
        reported_unit:"USD millions",
        xbrl_tag:null,
        source_method:"issuer_supplemental_financial_information",
        extraction_status:"validated_label_and_period",
        methodology:"Exact cash-flow row labelled purchases related to property and equipment and intangible assets; first numeric period column is the reported three-month value. Converted from USD millions. Company-wide capex; not AI-specific.",
      },
    };
    const {error}=await supabase.from("ai_economy_observations").upsert(observation,{onConflict:"series_id,source_id,period_start,source_url"});
    if(error)throw new Error("Could not store NVIDIA supplemental quarterly capex: "+error.message);
    return {received:1,written:1,error:null as string|null};
  }
  return {received:0,written:0,error:null as string|null};
}

async function ingestSecCapex(supabase: ReturnType<typeof createAdminClient>) {
  const source = await getActiveSource(supabase, "sec-edgar");
  const runId = await startRun(supabase, source.id, "sec-company-capex");
  let received = 0;
  let written = 0;
  const errors: string[] = [];

  try {
    for (let index = 0; index < companies.length; index++) {
      const company = companies[index];
      if (index > 0) await new Promise(resolve => setTimeout(resolve, 1200));
      const apiUrl = `https://data.sec.gov/api/xbrl/companyfacts/CIK${company.cik}.json`;
      try {
        const response = await fetch(apiUrl, {
          headers: { "User-Agent": SEC_USER_AGENT, "Accept": "application/json" },
          cache: "no-store",
          signal: AbortSignal.timeout(20000),
        });
        if (!response.ok) throw new Error(`SEC returned HTTP ${response.status}`);
        const facts = await response.json() as SecCompanyFacts;
        const quarterly = await ingestSecQuarterlyCapex(supabase, source, company, facts);
        const supplementalQuarterly = await ingestNvdaSupplementalQuarterlyCapex(supabase, source, company, facts);
        const operatingMetrics = await ingestSecOperatingMetrics(supabase, source, company, facts);
        received += operatingMetrics.received;
        written += operatingMetrics.written;
        errors.push(...operatingMetrics.errors);
        const nvdaOperatingFallback = await ingestNvdaQuarterlyOperatingFallback(supabase, source, company, facts);
        received += nvdaOperatingFallback.received;
        written += nvdaOperatingFallback.written;
        if (nvdaOperatingFallback.error) errors.push("NVDA operating metrics: " + nvdaOperatingFallback.error);
        received += supplementalQuarterly.received;
        written += supplementalQuarterly.written;
        if (supplementalQuarterly.error) errors.push(`${company.ticker}: ${supplementalQuarterly.error}`);
        received += quarterly.received;
        written += quarterly.written;
        const selectedTag = chooseAnnualCapexFacts(facts);
        const periods = selectedTag?.periods ?? [];
        received += periods.length;
        if (!selectedTag || !periods.length) {
          const fallback = await ingestIssuerFilingCapex(supabase, source, company);
          received += fallback.received;
          written += fallback.written;
          if (fallback.error) errors.push(`${company.ticker}: ${fallback.error}`);
          else if (!fallback.written) errors.push(`${company.ticker}: no comparable annual capex facts or filing-level observations were available.`);
          continue;
        }
        const latestPeriodEnd = periods[periods.length - 1].end!;
        const freshnessCutoff = `${new Date().getUTCFullYear() - 2}-01-01`;
        if (latestPeriodEnd < freshnessCutoff) {
          const fallback = await ingestIssuerFilingCapex(supabase, source, company);
          received += fallback.received;
          written += fallback.written;
          if (fallback.error) errors.push(`${company.ticker}: latest standard XBRL fact ends ${latestPeriodEnd}; filing fallback: ${fallback.error}`);
          else if (!fallback.written) errors.push(`${company.ticker}: latest standard XBRL fact ends ${latestPeriodEnd}; filing fallback produced no observations.`);
          continue;
        }

        const seriesId = await upsertSeries(supabase, {
          series_key: `company_capex_${company.ticker.toLowerCase()}_usd`,
          label: `Annual capital expenditures — ${company.name} (${company.ticker})`,
          category: "ai_capex",
          unit: "USD",
          frequency: "annual",
          description: "Company-wide capital expenditures reported as payments to acquire property, plant and equipment. This is an infrastructure investment proxy, not an AI-only capex figure.",
          source_id: source.id,
        });

        const observations = periods.map(fact => ({
          series_id: seriesId,
          source_id: source.id,
          period_start: fact.start!,
          period_end: fact.end!,
          observed_at: new Date().toISOString(),
          value: Math.abs(fact.val),
          unit: "USD",
          source_url: apiUrl,
          source_label: `SEC CompanyFacts — ${company.name} (${company.ticker})`,
          metadata: {
            company: company.name,
            ticker: company.ticker,
            form: fact.form,
            fiscal_period: fact.fp,
            fiscal_year: Number(fact.end!.slice(0, 4)),
            reported_fiscal_year: fact.fy ?? null,
            filed: fact.filed ?? null,
            accession: fact.accn ?? null,
            reported_value: fact.val,
            reported_unit: "USD",
            xbrl_tag: selectedTag.tag,
            methodology: `Absolute value of the annual us-gaap:${selectedTag.tag} fact. Company-wide capex; not AI-specific.`,
          },
        }));
        for (let offset = 0; offset < observations.length; offset += 100) {
          const batch = observations.slice(offset, offset + 100);
          const { error } = await supabase.from("ai_economy_observations")
            .upsert(batch, { onConflict: "series_id,source_id,period_start,source_url" });
          if (error) throw new Error(error.message);
          written += batch.length;
        }
      } catch (error) {
        errors.push(`${company.ticker}: ${error instanceof Error ? error.message : "unknown SEC ingestion error"}`);
      }
    }
    const status = errors.length ? (written > 0 ? "partial" : "failed") : "succeeded";
    await finishRun(supabase, runId, status, received, written, errors.join("; "));
    return { job: "sec-company-capex", status, received, written, errors };
  } catch (error) {
    await finishRun(supabase, runId, written ? "partial" : "failed", received, written, error instanceof Error ? error.message : "Unknown error");
    throw error;
  }
}

type TftcEtfDay = {
  date: string;
  netFlowUsd: number;
  vendorNetFlowUsd?: number | null;
  totalNetAssetsUsd?: number | null;
  btcCloseUsd?: number | null;
  perEtfUsd?: Record<string, number | null> | null;
};

type TftcEtfDataset = {
  name?: string;
  trackerName?: string;
  attribution?: string;
  license?: string;
  sources?: string;
  updatedThrough?: string;
  days?: TftcEtfDay[];
};

async function ingestBitcoinEtfFlows(supabase: ReturnType<typeof createAdminClient>) {
  const source = await getActiveSource(supabase, "tftc-btc-etf-flows");
  const runId = await startRun(supabase, source.id, "bitcoin-spot-etf-net-flows");
  let received = 0;
  let written = 0;

  try {
    const datasetUrl = source.base_url || "https://www.tftc.io/bitcoin-etf-flows/data.json";
    const response = await fetch(datasetUrl, {
      headers: { "User-Agent": "Intermarket Strategist research operations (abdulkadir.intermarket@gmail.com)", "Accept": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok) throw new Error(`TFTC ETF dataset returned HTTP ${response.status}`);
    const dataset = await response.json() as TftcEtfDataset;
    if (!Array.isArray(dataset.days)) {
      throw new Error("TFTC ETF dataset schema mismatch: expected a days array.");
    }

    const parsed = dataset.days.filter((row): row is TftcEtfDay =>
      Boolean(row && /^\d{4}-\d{2}-\d{2}$/.test(row.date)) &&
      Number.isFinite(row.netFlowUsd)
    );
    if (!parsed.length) throw new Error("TFTC ETF dataset contained no valid daily observations.");
    received = parsed.length;

    const seriesId = await upsertSeries(supabase, {
      series_key: "btc_spot_etf_net_flows_usd",
      label: "U.S. spot Bitcoin ETF aggregate net flows",
      category: "capital_flows",
      unit: "USD",
      frequency: "daily",
      description: "Daily aggregate net flows across U.S. spot Bitcoin ETFs, sourced from The Commoner Bitcoin ETF Tracker by TFTC. Values are USD, not USD millions. Secondary aggregated dataset; verify material observations against issuer disclosures where available.",
      source_id: source.id,
    });

    const observations = parsed.map(row => ({
      series_id: seriesId,
      source_id: source.id,
      period_start: row.date,
      period_end: row.date,
      observed_at: new Date().toISOString(),
      value: row.netFlowUsd,
      unit: "USD",
      source_url: datasetUrl,
      source_label: "The Commoner Bitcoin ETF Tracker by TFTC",
      metadata: {
        provider: "The Commoner Bitcoin ETF Tracker by TFTC",
        attribution: dataset.attribution || "Source: The Commoner Bitcoin ETF Tracker by TFTC (tftc.io/bitcoin-etf-flows).",
        license: dataset.license || "CC BY 4.0",
        underlying_sources: dataset.sources ?? null,
        updated_through: dataset.updatedThrough ?? null,
        reported_total_usd: row.netFlowUsd,
        vendor_total_usd: row.vendorNetFlowUsd ?? null,
        total_net_assets_usd: row.totalNetAssetsUsd ?? null,
        btc_reference_price_usd: row.btcCloseUsd ?? null,
        individual_fund_flows_usd: row.perEtfUsd ?? null,
        methodology_note: "netFlowUsd is the tracker's aggregate Total. Null or missing per-fund values remain null and are not interpreted as zero. Data is published after the US trading session and may be revised.",
      },
    }));

    for (let offset = 0; offset < observations.length; offset += 100) {
      const batch = observations.slice(offset, offset + 100);
      const { error } = await supabase.from("ai_economy_observations")
        .upsert(batch, { onConflict: "series_id,source_id,period_start,source_url" });
      if (error) throw new Error(error.message);
      written += batch.length;
    }
    await finishRun(supabase, runId, "succeeded", received, written);
    return { job: "bitcoin-spot-etf-net-flows", status: "succeeded", received, written };
  } catch (error) {
    await finishRun(supabase, runId, written ? "partial" : "failed", received, written, error instanceof Error ? error.message : "Unknown error");
    throw error;
  }
}


type FredSeriesDefinition = {
  fredId: string; seriesKey: string; label: string; unit: string;
  frequency: "daily" | "weekly" | "monthly" | "quarterly"; description: string; startDate?: string;
};

const FRED_MACRO_SERIES: FredSeriesDefinition[] = [
  { fredId:"DGS10", seriesKey:"us_treasury_10y_yield_pct", label:"U.S. Treasury 10-year constant maturity yield", unit:"percent", frequency:"daily", startDate:"2021-01-01", description:"Daily 10-year U.S. Treasury constant-maturity nominal market yield." },
  { fredId:"DGS2", seriesKey:"us_treasury_2y_yield_pct", label:"U.S. Treasury 2-year constant maturity yield", unit:"percent", frequency:"daily", startDate:"2021-01-01", description:"Daily 2-year U.S. Treasury constant-maturity market yield." },
  { fredId:"DFII10", seriesKey:"us_treasury_10y_real_yield_pct", label:"U.S. Treasury 10-year inflation-indexed real yield", unit:"percent", frequency:"daily", startDate:"2021-01-01", description:"Daily 10-year Treasury Inflation-Protected Securities (TIPS) constant-maturity real yield." },
  { fredId:"T10YIE", seriesKey:"us_10y_breakeven_inflation_pct", label:"U.S. 10-year breakeven inflation rate", unit:"percent", frequency:"daily", startDate:"2021-01-01", description:"Daily 10-year breakeven inflation rate; a market-based inflation-compensation measure, not a pure inflation forecast." },
  { fredId:"DTWEXBGS", seriesKey:"us_nominal_broad_dollar_index", label:"Nominal broad U.S. dollar index", unit:"index", frequency:"daily", startDate:"2021-01-01", description:"Federal Reserve nominal broad trade-weighted U.S. dollar index. This is a broad-dollar proxy, not the ICE U.S. Dollar Index (DXY)." },
  { fredId:"WALCL", seriesKey:"federal_reserve_total_assets_usd_millions", label:"Federal Reserve total assets", unit:"USD millions", frequency:"weekly", startDate:"2021-01-01", description:"Federal Reserve total assets in millions of U.S. dollars; a domestic balance-sheet/liquidity context indicator, not a complete global-liquidity measure." },
  { fredId:"DFEDTARU", seriesKey:"us_fed_target_upper_pct", label:"Federal Reserve target rate — upper bound", unit:"percent", frequency:"daily", startDate:"2021-01-01", description:"Upper bound of the Federal Reserve federal funds target range." },
  { fredId:"DFEDTARL", seriesKey:"us_fed_target_lower_pct", label:"Federal Reserve target rate — lower bound", unit:"percent", frequency:"daily", startDate:"2021-01-01", description:"Lower bound of the Federal Reserve federal funds target range." },
  { fredId:"DFF", seriesKey:"us_effective_fed_funds_rate_pct", label:"Effective federal funds rate", unit:"percent", frequency:"daily", startDate:"2021-01-01", description:"Effective federal funds rate, the realised overnight rate in the federal funds market." },
  { fredId:"CPIAUCSL", seriesKey:"us_cpi_all_items_index", label:"U.S. CPI — all items", unit:"index", frequency:"monthly", startDate:"2021-01-01", description:"Consumer Price Index for All Urban Consumers, all items, seasonally adjusted." },
  { fredId:"CPILFESL", seriesKey:"us_core_cpi_index", label:"U.S. CPI — all items less food and energy", unit:"index", frequency:"monthly", startDate:"2021-01-01", description:"Core Consumer Price Index for All Urban Consumers, seasonally adjusted." },
  { fredId:"PCEPI", seriesKey:"us_pce_price_index", label:"U.S. PCE price index", unit:"index", frequency:"monthly", startDate:"2021-01-01", description:"Personal Consumption Expenditures price index, seasonally adjusted." },
  { fredId:"PCEPILFE", seriesKey:"us_core_pce_price_index", label:"U.S. core PCE price index", unit:"index", frequency:"monthly", startDate:"2021-01-01", description:"Personal Consumption Expenditures price index excluding food and energy, seasonally adjusted." },
  { fredId:"UNRATE", seriesKey:"us_unemployment_rate_pct", label:"U.S. unemployment rate", unit:"percent", frequency:"monthly", startDate:"2021-01-01", description:"Civilian unemployment rate, seasonally adjusted." },
  { fredId:"PAYEMS", seriesKey:"us_nonfarm_payrolls_thousands", label:"U.S. total nonfarm payroll employment", unit:"thousands", frequency:"monthly", startDate:"2021-01-01", description:"Total nonfarm payroll employment, seasonally adjusted, thousands of persons." },
  { fredId:"INDPRO", seriesKey:"us_industrial_production_index", label:"U.S. industrial production index", unit:"index", frequency:"monthly", startDate:"2021-01-01", description:"Industrial production total index, seasonally adjusted." },
  { fredId:"RSAFS", seriesKey:"us_retail_sales_index", label:"U.S. advance retail sales", unit:"index", frequency:"monthly", startDate:"2021-01-01", description:"Advance retail and food services sales, seasonally adjusted." },
  { fredId:"USREC", seriesKey:"us_recession_indicator", label:"U.S. recession indicator (NBER)", unit:"binary", frequency:"monthly", startDate:"1967-01-01", description:"FRED recession indicator based on NBER business-cycle dates; 1 denotes a recession month, 0 denotes no recession." },
];

function parseFredCsv(csv: string, fredId: string) {
  const lines = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  if (lines.length < 2) throw new Error("FRED CSV contained no observation rows for " + fredId + ".");
  const headers = lines[0].split(",").map(value => value.trim().replace(/^"|"$/g, ""));
  const dateIndex = headers.indexOf("observation_date");
  const valueIndex = headers.indexOf(fredId);
  if (dateIndex < 0 || valueIndex < 0) throw new Error("FRED CSV schema mismatch for " + fredId + ".");
  return lines.slice(1).flatMap(line => {
    const cells = line.split(",");
    const date = (cells[dateIndex] ?? "").trim().replace(/^"|"$/g, "");
    const raw = (cells[valueIndex] ?? "").trim().replace(/^"|"$/g, "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !raw || raw === ".") return [];
    const value = Number(raw);
    return Number.isFinite(value) ? [{ date, value }] : [];
  });
}

async function ingestFredMacroFoundation(supabase: ReturnType<typeof createAdminClient>) {
  const source = await getActiveSource(supabase, "fred");
  const runId = await startRun(supabase, source.id, "fred-macro-foundation");
  let received = 0;
  let written = 0;
  const errors: string[] = [];
  const defaultStartDate = "2024-01-01";

  try {
    for (const definition of FRED_MACRO_SERIES) {
      try {
        const datasetUrl = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" +
          encodeURIComponent(definition.fredId) + "&cosd=" + (definition.startDate || defaultStartDate);
        const response = await fetch(datasetUrl, {
          headers: { "User-Agent": "Intermarket Strategist research operations", "Accept": "text/csv" },
          cache: "no-store",
          signal: AbortSignal.timeout(25000),
        });
        if (!response.ok) throw new Error("FRED returned HTTP " + response.status + " for " + definition.fredId + ".");
        const observations = parseFredCsv(await response.text(), definition.fredId);
        if (!observations.length) throw new Error("No valid observations returned for " + definition.fredId + ".");
        received += observations.length;

        const seriesId = await upsertSeries(supabase, {
          series_key: definition.seriesKey, label: definition.label, category: "macro",
          unit: definition.unit, frequency: definition.frequency,
          description: definition.description, source_id: source.id,
        });
        const rows = observations.map(item => ({
          series_id: seriesId, source_id: source.id,
          period_start: item.date, period_end: item.date,
          observed_at: new Date().toISOString(), value: item.value, unit: definition.unit,
          source_url: datasetUrl,
          source_label: "Federal Reserve Economic Data (FRED) — " + definition.fredId,
          metadata: {
            provider: "Federal Reserve Economic Data (FRED)", fred_series_id: definition.fredId,
            frequency: definition.frequency, retrieval_start: definition.startDate || defaultStartDate,
            methodology: definition.description, observation_status: "reported",
          },
        }));
        for (let offset = 0; offset < rows.length; offset += 250) {
          const { error } = await supabase.from("ai_economy_observations")
            .upsert(rows.slice(offset, offset + 250), { onConflict: "series_id,source_id,period_start,source_url" });
          if (error) throw new Error("Could not store " + definition.fredId + ": " + error.message);
          written += Math.min(250, rows.length - offset);
        }
      } catch (error) {
        errors.push(definition.fredId + ": " + (error instanceof Error ? error.message : "unknown FRED ingestion error"));
      }
    }
    const status = errors.length ? (written > 0 ? "partial" : "failed") : "succeeded";
    await finishRun(supabase, runId, status, received, written, errors.join("; "));
    return { job: "fred-macro-foundation", status, received, written, errors };
  } catch (error) {
    await finishRun(supabase, runId, written > 0 ? "partial" : "failed", received, written,
      error instanceof Error ? error.message : "Unknown FRED ingestion error");
    throw error;
  }
}

async function executeIngestion() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return Response.json({ error: "Supabase server credentials are not configured for this deployment. Ask the project administrator to configure the Preview environment." }, { status: 503 });
  }
  try {
    const supabase = createAdminClient();
    const results: Array<Record<string, unknown>> = [];
    const failures: string[] = [];

    try { results.push(await ingestSecCapex(supabase)); }
    catch (error) { failures.push(`SEC capex: ${error instanceof Error ? error.message : "unknown error"}`); }

    try { results.push(await ingestBitcoinEtfFlows(supabase)); }
    catch (error) { failures.push(`Bitcoin ETF flows: ${error instanceof Error ? error.message : "unknown error"}`); }

    try { results.push(await ingestFredMacroFoundation(supabase)); }
    catch (error) { failures.push("FRED macro foundation: " + (error instanceof Error ? error.message : "unknown error")); }

    const allSucceeded = results.length === 3 && failures.length === 0 && results.every(result => result.status === "succeeded");
    const anySucceeded = results.some(result => result.status === "succeeded" || result.status === "partial");
    return Response.json({ status: allSucceeded ? "succeeded" : anySucceeded ? "partial" : "failed", results, failures }, {
      status: allSucceeded ? 200 : anySucceeded ? 207 : 500,
    });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Ingestion service failed." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return Response.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }
  return executeIngestion();
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || new URL(request.url).origin !== origin) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Authentication required." }, { status: 401 });

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return Response.json({ error: "Administrator access required." }, { status: 403 });

  if (!process.env.CRON_SECRET) {
    return Response.json({ error: "CRON_SECRET is not configured for this deployment. Ask the project administrator to configure the Preview environment." }, { status: 503 });
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return Response.json({ error: "SUPABASE_SERVICE_ROLE_KEY is not configured for this deployment. Ask the project administrator to configure the Preview environment." }, { status: 503 });
  }

  return executeIngestion();
}
