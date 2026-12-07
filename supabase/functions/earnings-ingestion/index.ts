import { createClient } from "npm:@supabase/supabase-js@2";

type Company = {
  ticker: string;
  name: string;
  cik: string;
  irUrl: string;
  fiscalYearOffset?: number;
  eventFeedUrl?: string;
  announcementUrl?: string;
};

type ScheduledEvent = { fiscal_period: string; report_at: string; source_url?: string };

type SecFact = {
  val: number;
  start?: string;
  end: string;
  filed: string;
  accn: string;
  form: string;
  fy?: number;
  fp?: string;
};

const COMPANIES: Company[] = [
  { ticker: "NVDA", name: "NVIDIA", cik: "0001045810", irUrl: "https://investor.nvidia.com/events-and-presentations/events-and-presentations/default.aspx", eventFeedUrl: "https://investor.nvidia.com/rss/event.aspx" },
  { ticker: "MSFT", name: "Microsoft", cik: "0000789019", irUrl: "https://www.microsoft.com/en-us/investor/faq", fiscalYearOffset: 1 },
  { ticker: "AMZN", name: "Amazon", cik: "0001018724", irUrl: "https://ir.aboutamazon.com/events/default.aspx", announcementUrl: "https://press.aboutamazon.com/press-release-archive" },
  { ticker: "GOOGL", name: "Alphabet", cik: "0001652044", irUrl: "https://abc.xyz/investor/" },
  { ticker: "META", name: "Meta", cik: "0001326801", irUrl: "https://investor.atmeta.com/investor-events/default.aspx?ShowEvents=PAST", eventFeedUrl: "https://investor.atmeta.com/rss/event.aspx" },
];

const SEC_USER_AGENT = "Abdulkadir Intermarket Strategies/1.0 (abdulkadir.intermarket@gmail.com)";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

function cleanText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function earningsSnippets(text: string): string[] {
  const snippets: string[] = [];
  const pattern = /earnings/gi;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    snippets.push(text.slice(Math.max(0, index - 100), Math.min(text.length, index + 260)));
    if (snippets.length >= 8) break;
  }
  return snippets;
}

function discoverScheduledEvents(html: string, company: Company): ScheduledEvent[] {
  const text = cleanText(html) + " " + html.replace(/<[^>]*>/g, " ");
  const month = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const date = "(" + month + "\\s+\\d{1,2},?\\s+20\\d{2})";
  const events = new Map<string, ScheduledEvent>();
  const add = (quarter: string, year: string, dateText: string, sourceUrl = company.irUrl) => {
    const parsed = new Date(dateText + " 12:00:00 UTC");
    if (!Number.isFinite(parsed.getTime())) return;
    if (parsed.getUTCFullYear() < new Date().getUTCFullYear() - 3) return;
    const fiscalPeriod = "Q" + quarter + " FY" + year;
    events.set(fiscalPeriod, { fiscal_period: fiscalPeriod, report_at: parsed.toISOString(), source_url: sourceUrl });
  };

  if (company.ticker === "MSFT") {
    const pattern = new RegExp("\\bQ([1-4])\\s+" + date, "gi");
    for (const match of text.matchAll(pattern)) {
      const parsed = new Date(match[2] + " 12:00:00 UTC");
      if (!Number.isFinite(parsed.getTime())) continue;
      const fiscalYear = parsed.getUTCFullYear() + (parsed.getUTCMonth() >= 6 ? (company.fiscalYearOffset || 0) : 0);
      add(match[1], String(fiscalYear), match[2]);
    }
  }

  if (company.ticker === "AMZN") {
    const pattern = new RegExp("\\bQ([1-4])\\s+(20\\d{2})\\s+Amazon\\.com, Inc\\. Earnings Conference Call\\s+" + date, "gi");
    for (const match of text.matchAll(pattern)) add(match[1], match[2], match[3]);
  }

  if (company.ticker === "META") {
    const patterns = [
      new RegExp(date + "(?:\\s*[-–]\\s*\\d{1,2}:\\d{2}\\s+[AP]M\\s+(?:PST|PDT|PT))?\\s+Q([1-4])\\s+(20\\d{2})\\s+Earnings Call", "gi"),
      new RegExp("\\bQ([1-4])\\s+(20\\d{2})\\s+Earnings Call[^.]{0,45}?" + date, "gi"),
    ];
    for (const match of text.matchAll(patterns[0])) add(match[2], match[3], match[1]);
    for (const match of text.matchAll(patterns[1])) add(match[1], match[2], match[3]);
  }

  if (company.ticker === "GOOGL") {
    const patterns = [
      new RegExp("\\bQ([1-4])\\s+(20\\d{2})\\s+Earnings Call[^.]{0,90}?" + date, "gi"),
      new RegExp(date + "[^.]{0,90}?\\bQ([1-4])\\s+(20\\d{2})\\s+Earnings Call", "gi"),
      new RegExp("\\b(20\\d{2})\\s+Q([1-4])\\s+Earnings Call[^.]{0,90}?" + date, "gi"),
    ];
    for (const match of text.matchAll(patterns[0])) add(match[1], match[2], match[3]);
    for (const match of text.matchAll(patterns[1])) add(match[2], match[3], match[1]);
    for (const match of text.matchAll(patterns[2])) add(match[2], match[1], match[3]);
  }

  if (company.ticker === "NVDA") {
    const patterns = [
      new RegExp("\\bQ([1-4])\\s+(?:FY|Fiscal)\\s*(20\\d{2})[^.]{0,100}?(?:Earnings|Financial Results)\\s+(?:Conference )?Call[^.]{0,100}?" + date, "gi"),
      new RegExp(date + "[^.]{0,100}?\\bQ([1-4])\\s+(?:FY|Fiscal)\\s*(20\\d{2})[^.]{0,80}?(?:Earnings|Financial Results)\\s+(?:Conference )?Call", "gi"),
    ];
    for (const match of text.matchAll(patterns[0])) add(match[1], match[2], match[3]);
    for (const match of text.matchAll(patterns[1])) add(match[2], match[3], match[1]);
  }

  return [...events.values()];
}


async function discoverAlphabetEvents(indexHtml: string, company: Company): Promise<ScheduledEvent[]> {
  const links: string[] = [];
  const anchors = indexHtml.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi);
  for (const anchor of anchors) {
    const href = anchor[1].replace(/&amp;/g, "&");
    if (!/news-details/i.test(href)) continue;
    const url = new URL(href, company.irUrl).toString();
    if (!links.includes(url)) links.push(url);
  }

  const events: ScheduledEvent[] = [];
  for (const url of links.slice(0, 20)) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) continue;
      const text = cleanText(await response.text());
      const title = text.match(/Alphabet Announces Date of (First|Second|Third|Fourth) Quarter (20\d{2}) Financial Results Conference Call/i);
      if (!title) continue;
      const quarterMap: Record<string, string> = { first: "1", second: "2", third: "3", fourth: "4" };
      const publication = text.match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},\s*(20\d{2})\b/i);
      const callDate = text.match(/\bon\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2})(?:,?\s*(20\d{2}))?/i);
      if (!publication || !callDate) continue;
      const publicationYear = Number(publication[1]);
      const publicationMonth = new Date(publication[0] + " UTC").getUTCMonth();
      const callMonth = new Date(callDate[1] + " 1, 2000 UTC").getUTCMonth();
      const eventYear = Number(callDate[2] || (callMonth < publicationMonth ? publicationYear + 1 : publicationYear));
      const parsed = new Date(callDate[1] + ", " + eventYear + " 12:00:00 UTC");
      if (!Number.isFinite(parsed.getTime())) continue;
      events.push({ fiscal_period: "Q" + quarterMap[title[1].toLowerCase()] + " FY" + title[2], report_at: parsed.toISOString(), source_url: url });
    } catch {
      // Continue when one IR news article is unavailable.
    }
  }
  return events;
}

async function discoverAmazonEvents(company: Company): Promise<ScheduledEvent[]> {
  const now = new Date();
  const currentQuarter = Math.floor(now.getUTCMonth() / 3) + 1;
  const baseIndex = now.getUTCFullYear() * 4 + currentQuarter - 1;
  const candidates: Array<{ quarter: number; fiscalYear: number; eventYear: number }> = [];
  for (let offset = -3; offset <= 2; offset++) {
    const index = baseIndex + offset;
    const fiscalYear = Math.floor(index / 4);
    const quarter = (index % 4) + 1;
    candidates.push({ quarter, fiscalYear, eventYear: fiscalYear + (quarter === 4 ? 1 : 0) });
  }
  const results = await Promise.all(candidates.map(async ({ quarter, fiscalYear, eventYear }) => {
    try {
      const path = "/events/event-details/" + eventYear + "/Q" + quarter + "-" + fiscalYear + "-Amazoncom-Inc-Earnings-Conference-Call/default.aspx";
      const url = new URL(path, company.irUrl).toString();
      const response = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return null;
      const text = cleanText(await response.text());
      const title = text.match(new RegExp("\\bQ" + quarter + "\\s+" + fiscalYear + "\\s+Amazon\\.com, Inc\\. Earnings Conference Call", "i"));
      const date = text.match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+20\d{2}\b/i);
      if (!title || !date) return null;
      const parsed = new Date(date[0] + " 12:00:00 UTC");
      if (!Number.isFinite(parsed.getTime())) return null;
      return { fiscal_period: "Q" + quarter + " FY" + fiscalYear, report_at: parsed.toISOString(), source_url: url } as ScheduledEvent;
    } catch {
      return null;
    }
  }));
  return results.filter((event): event is ScheduledEvent => !!event);
}

async function discoverNvidiaEvents(company: Company): Promise<ScheduledEvent[]> {
  const now = new Date();
  const fiscalYear = now.getUTCMonth() === 0 ? now.getUTCFullYear() : now.getUTCFullYear() + 1;
  const calendarQuarter = now.getUTCMonth() + 1;
  const fiscalQuarter = calendarQuarter === 1 ? 4 : Math.ceil((calendarQuarter - 1) / 3);
  const baseIndex = fiscalYear * 4 + fiscalQuarter - 1;
  const candidates: Array<{ quarter: number; fiscalYear: number; eventYear: number }> = [];
  for (let offset = -2; offset <= 2; offset++) {
    const index = baseIndex + offset;
    const year = Math.floor(index / 4);
    const quarter = (index % 4) + 1;
    candidates.push({ quarter, fiscalYear: year, eventYear: year - (quarter === 4 ? 0 : 1) });
  }
  const ordinal = ["1st", "2nd", "3rd", "4th"];
  const results = await Promise.all(candidates.map(async ({ quarter, fiscalYear, eventYear }) => {
    try {
      const path = "/events-and-presentations/events-and-presentations/event-details/" + eventYear + "/NVIDIA-" + ordinal[quarter - 1] + "-Quarter-FY" + String(fiscalYear).slice(-2) + "-Financial-Results/default.aspx";
      const url = new URL(path, company.irUrl).toString();
      const response = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return null;
      const text = cleanText(await response.text());
      if (!new RegExp("NVIDIA\\s+" + ordinal[quarter - 1] + "\\s+Quarter\\s+FY" + String(fiscalYear).slice(-2) + "\\s+Financial Results", "i").test(text)) return null;
      const date = text.match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+20\d{2}\b/i);
      if (!date) return null;
      const parsed = new Date(date[0] + " 12:00:00 UTC");
      if (!Number.isFinite(parsed.getTime())) return null;
      return { fiscal_period: "Q" + quarter + " FY" + fiscalYear, report_at: parsed.toISOString(), source_url: url } as ScheduledEvent;
    } catch {
      return null;
    }
  }));
  return results.filter((event): event is ScheduledEvent => !!event);
}



async function discoverAlphabetEvents(indexHtml: string, company: Company): Promise<ScheduledEvent[]> {
  const links: string[] = [];
  const anchors = indexHtml.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi);
  for (const anchor of anchors) {
    const href = anchor[1].replace(/&amp;/g, "&");
    if (!/news-details/i.test(href)) continue;
    const url = new URL(href, company.irUrl).toString();
    if (!links.includes(url)) links.push(url);
  }

  const events: ScheduledEvent[] = [];
  for (const url of links.slice(0, 20)) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) continue;
      const text = cleanText(await response.text());
      const title = text.match(/Alphabet Announces Date of (First|Second|Third|Fourth) Quarter (20\d{2}) Financial Results Conference Call/i);
      if (!title) continue;
      const quarterMap: Record<string, string> = { first: "1", second: "2", third: "3", fourth: "4" };
      const publication = text.match(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},\s*(20\d{2})\b/i);
      const callDate = text.match(/\bon\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2})(?:,?\s*(20\d{2}))?/i);
      if (!publication || !callDate) continue;
      const publicationYear = Number(publication[1]);
      const publicationMonth = new Date(publication[0] + " UTC").getUTCMonth();
      const callMonth = new Date(callDate[1] + " 1, 2000 UTC").getUTCMonth();
      const eventYear = Number(callDate[2] || (callMonth < publicationMonth ? publicationYear + 1 : publicationYear));
      const parsed = new Date(callDate[1] + ", " + eventYear + " 12:00:00 UTC");
      if (!Number.isFinite(parsed.getTime())) continue;
      events.push({ fiscal_period: "Q" + quarterMap[title[1].toLowerCase()] + " FY" + title[2], report_at: parsed.toISOString(), source_url: url });
    } catch {
      // Continue when one IR news article is unavailable.
    }
  }
  return events;
}

async function discoverAmazonEvents(indexHtml: string, company: Company): Promise<ScheduledEvent[]> {
  const links: string[] = [];
  const anchors = indexHtml.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi);
  for (const anchor of anchors) {
    const href = anchor[1].replace(/&amp;/g, "&");
    if (!/to-webcast/i.test(href)) continue;
    const url = new URL(href, company.announcementUrl || company.irUrl).toString();
    if (!links.includes(url)) links.push(url);
  }

  const events: ScheduledEvent[] = [];
  for (const url of links.slice(0, 20)) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) continue;
      const text = cleanText(await response.text());
      const title = text.match(/Amazon\.com to Webcast (First|Second|Third|Fourth) Quarter (20\d{2}) Financial Results Conference Call/i);
      const callDate = text.match(/\bon\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},\s*20\d{2})/i);
      if (!title || !callDate) continue;
      const quarterMap: Record<string, string> = { first: "1", second: "2", third: "3", fourth: "4" };
      const parsed = new Date(callDate[1] + " 12:00:00 UTC");
      if (!Number.isFinite(parsed.getTime())) continue;
      events.push({ fiscal_period: "Q" + quarterMap[title[1].toLowerCase()] + " FY" + title[2], report_at: parsed.toISOString(), source_url: url });
    } catch {
      // Continue when one IR news article is unavailable.
    }
  }
  return events;
}

function xmlTag(block: string, tag: string): string {
  const pattern = "<" + tag + "\\b[^>]*>([\\s\\S]*?)</" + tag + ">";
  const match = block.match(new RegExp(pattern, "i"));
  if (!match) return "";
  return match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ").trim();
}

function discoverRssEvents(xml: string, company: Company) {
  const events = new Map<string, ScheduledEvent>();
  const items = [...xml.matchAll(/<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi)];
  const month = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const datePattern = new RegExp("(" + month + "\\s+\\d{1,2},?\\s+20\\d{2})", "i");
  for (const item of items) {
    const block = item[1];
    const title = xmlTag(block, "title");
    const description = xmlTag(block, "description") || xmlTag(block, "content:encoded") || xmlTag(block, "summary") || xmlTag(block, "content");
    if (!/earnings call/i.test(title)) continue;
    const dateMatch = description.match(datePattern);
    if (!dateMatch) continue;
    const combined = title + " " + description;
    const sourceLink = xmlTag(block, "link");
    const quarter = combined.match(/\bQ([1-4])\s+(?:FY|Fiscal)?\s*(20\d{2})\b/i);
    if (!quarter) continue;
    const parsed = new Date(dateMatch[1] + " 12:00:00 UTC");
    if (!Number.isFinite(parsed.getTime()) || parsed.getUTCFullYear() < new Date().getUTCFullYear() - 3) continue;
    const fiscalPeriod = "Q" + quarter[1] + " FY" + quarter[2];
    events.set(fiscalPeriod, { fiscal_period: fiscalPeriod, report_at: parsed.toISOString(), source_url: sourceLink || company.eventFeedUrl || company.irUrl });
  }
  return [...events.values()];
}

function durationDays(fact: SecFact): number {
  if (!fact.start || !fact.end) return 0;
  return Math.round((Date.parse(fact.end) - Date.parse(fact.start)) / 86400000) + 1;
}

function factEntries(
  facts: any,
  tags: string[],
  unitMatcher: (unit: string) => boolean,
  filingMetadata: Map<string, { reportDate: string; form: string }>,
): SecFact[] {
  const gaap = facts?.facts?.["us-gaap"] ?? {};
  const collected: SecFact[] = [];
  const seen = new Set<string>();
  for (const tag of tags) {
    const units = gaap?.[tag]?.units ?? {};
    const unit = Object.keys(units).find(unitMatcher);
    if (!unit) continue;
    const entries = (units[unit] as SecFact[])
      .filter((item) => {
        if (!item) return false;
        const filing = filingMetadata.get(item.accn);
        return Number.isFinite(Number(item.val)) && item.filed && item.end &&
          (item.form === "10-Q" || item.form === "10-K") && item.fy && item.fp &&
          !!filing && filing.reportDate === item.end && filing.form === item.form;
      });
    for (const item of entries) {
      const key = [item.accn, item.start || "", item.end].join("|");
      if (!seen.has(key)) {
        seen.add(key);
        collected.push(item);
      }
    }
  }
  return collected;
}

function latestQuarterlyFacts(facts: any, filingMetadata: Map<string, { reportDate: string; form: string }>, releaseFilings: Array<{ filingDate: string; url: string }>) {
  const revenueFacts = factEntries(
    facts,
    ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet"],
    (unit) => unit === "USD",
    filingMetadata,
  );
  const epsFacts = factEntries(
    facts,
    ["EarningsPerShareDiluted"],
    (unit) => /share/i.test(unit),
    filingMetadata,
  );
  const byPeriod = new Map<string, { revenue?: SecFact; eps?: SecFact }>();
  const add = (kind: "revenue" | "eps", item: SecFact) => {
    const filing = filingMetadata.get(item.accn);
    if (!filing || filing.reportDate !== item.end || filing.form !== item.form) return;
    const days = durationDays(item);
    let period = "";
    if (item.fp === "FY" && days >= 300 && days <= 400) period = `FY${item.fy}`;
    else if (/^Q[1-3]$/.test(item.fp) && days >= 65 && days <= 125) period = `${item.fp} FY${item.fy}`;
    if (!period) return;
    const existing = byPeriod.get(period) ?? {};
    const current = existing[kind];
    if (!current || item.filed > current.filed) existing[kind] = item;
    byPeriod.set(period, existing);
  };
  revenueFacts.forEach((item) => add("revenue", item));
  epsFacts.forEach((item) => add("eps", item));
  return [...byPeriod.entries()]
    .map(([fiscal_period, values]) => {
      const periodEnd = values.revenue?.end || values.eps?.end || "";
      const release = releaseFilings
        .filter((item) => item.filingDate >= periodEnd && item.filingDate <= new Date(Date.parse(periodEnd + "T00:00:00Z") + 60 * 86400000).toISOString().slice(0, 10))
        .sort((a, b) => a.filingDate.localeCompare(b.filingDate))[0];
      return { fiscal_period, ...values, releaseDate: release?.filingDate || null, releaseUrl: release?.url || null };
    })
    .sort((a, b) => {
      const af = a.revenue?.filed || a.eps?.filed || "";
      const bf = b.revenue?.filed || b.eps?.filed || "";
      return bf.localeCompare(af);
    })
    .slice(0, 12);
}

async function fetchJson(url: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, {
    headers: { "User-Agent": SEC_USER_AGENT, "Accept": "application/json, text/html;q=0.9, */*;q=0.8", ...headers },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
  return response;
}

async function fetchCompanyIr(company: Company) {
  const response = await fetch(company.irUrl, {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`IR page returned HTTP ${response.status}`);
  return await response.text();
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  let serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) {
    try {
      const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}") as Record<string, string>;
      serviceKey = keys.default || Object.values(keys)[0] || null;
    } catch { serviceKey = null; }
  }
  if (!url || !serviceKey) return json({ error: "Supabase service credentials are unavailable" }, 503);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const suppliedToken = req.headers.get("x-ais-cron-token") || "";
  const { data: authorized, error: authError } = await admin.rpc("verify_earnings_cron_token", { candidate_token: suppliedToken });
  if (authError || authorized !== true) return json({ error: "Unauthorized scheduled ingestion" }, 401);

  let trigger = "scheduled";
  try {
    const body = await req.json();
    if (body?.trigger === "manual") trigger = "manual";
  } catch { /* An empty body is acceptable for scheduled runs. */ }

  const { data: run, error: runError } = await admin.from("earnings_ingestion_runs")
    .insert({ trigger_type: trigger, status: "running" })
    .select("id")
    .single();
  if (runError || !run) return json({ error: "Could not create ingestion run" }, 500);

  const errors: Array<{ ticker: string; source: string; message: string }> = [];
  let companiesChecked = 0;
  let eventsDiscovered = 0;
  let actualsUpdated = 0;
  const sourceDiagnostics: Array<{ticker:string;ir_url:string;html_length:number;preview:string;earnings_snippets:string[];date_matches:number;feed_status:string;feed_titles:string[];announcement_status:string;announcement_html_length:number;announcement_link_count:number;ir_news_link_count:number}> = [];
  const secDiagnostics: Array<{ticker:string;earnings_8k_count:number;sample_dates:string[]}> = [];
  const { data: previousSuccessfulRun } = await admin.from("earnings_ingestion_runs")
    .select("summary")
    .eq("status", "success")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const refreshFactsForPeriodFix = previousSuccessfulRun?.summary?.actualsVersion !== 7;

  for (const company of COMPANIES) {
    companiesChecked++;
    try {
      const irHtml = await fetchCompanyIr(company);
      const scheduled = discoverScheduledEvents(irHtml, company);
      if (company.ticker === "AMZN") scheduled.push(...await discoverAmazonEvents(company));
      if (company.ticker === "NVDA") scheduled.push(...await discoverNvidiaEvents(company));
      let announcementStatus = "not configured";
      let announcementHtmlLength = 0;
      let announcementLinkCount = 0;
      if (company.ticker === "GOOGL") {
        announcementLinkCount = (irHtml.match(/news-details/gi) || []).length;
        scheduled.push(...await discoverAlphabetEvents(irHtml, company));
      }
      if (company.ticker === "AMZN" && company.announcementUrl) {
        const announcementResponse = await fetch(company.announcementUrl, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" }, signal: AbortSignal.timeout(15000) });
        announcementStatus = "HTTP " + announcementResponse.status;
        if (announcementResponse.ok) {
          const announcementHtml = await announcementResponse.text();
          announcementHtmlLength = announcementHtml.length;
          announcementLinkCount = (announcementHtml.match(/to-webcast/gi) || []).length;
          scheduled.push(...await discoverAmazonEvents(announcementHtml, company));
        }
      }
      let feedStatus = "not configured";
      let feedTitles: string[] = [];
      if (company.eventFeedUrl) {
        const feedResponse = await fetch(company.eventFeedUrl, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Accept": "application/rss+xml, application/xml, text/xml", "Accept-Language": "en-US,en;q=0.9" }, signal: AbortSignal.timeout(15000) });
        feedStatus = "HTTP " + feedResponse.status;
        if (feedResponse.ok) {
          const feedXml = await feedResponse.text();
          feedTitles = [...feedXml.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)].slice(0, 8).map((match) => cleanText(match[1]));
          scheduled.push(...discoverRssEvents(feedXml, company));
        }
      }
      sourceDiagnostics.push({ ticker: company.ticker, ir_url: company.irUrl, html_length: irHtml.length, preview: cleanText(irHtml).slice(0, 220), earnings_snippets: earningsSnippets(cleanText(irHtml)), date_matches: scheduled.length, feed_status: feedStatus, feed_titles: feedTitles, announcement_status: announcementStatus, announcement_html_length: announcementHtmlLength, announcement_link_count: announcementLinkCount, ir_news_link_count: company.ticker === "GOOGL" ? announcementLinkCount : 0 });
      for (const event of scheduled) {
        const { data: existing } = await admin.from("earnings_events")
          .select("id,event_status,eps_actual,revenue_actual")
          .eq("ticker", company.ticker)
          .eq("fiscal_period", event.fiscal_period)
          .maybeSingle();

        const payload = {
          ticker: company.ticker,
          company_name: company.name,
          fiscal_period: event.fiscal_period,
          report_at: event.report_at,
          release_timing: "unknown",
          event_status: existing?.event_status || "scheduled",
          schedule_source_url: event.source_url || company.irUrl,
          source_checked_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        const write = existing
          ? await admin.from("earnings_events").update(payload).eq("id", existing.id)
          : await admin.from("earnings_events").insert(payload);
        if (write.error) throw new Error(`Schedule upsert: ${write.error.message}`);
        eventsDiscovered++;
      }
    } catch (error) {
      errors.push({ ticker: company.ticker, source: "company-ir", message: error instanceof Error ? error.message : "Unknown IR error" });
    }

    try {
      const submissionsResponse = await fetchJson(`https://data.sec.gov/submissions/CIK${company.cik}.json`);
      const submissions = await submissionsResponse.json();
      const recent = submissions?.filings?.recent;
      const forms: string[] = recent?.form ?? [];
      const accessions: string[] = recent?.accessionNumber ?? [];
      const primaryDocs: string[] = recent?.primaryDocument ?? [];
      const reportDates: string[] = recent?.reportDate ?? [];
      const filingDates: string[] = recent?.filingDate ?? [];
      const itemCodes: string[] = recent?.items ?? [];
      const releaseFilings = accessions.map((accession, index) => ({
        filingDate: filingDates[index] || "",
        url: `https://www.sec.gov/Archives/edgar/data/${Number(company.cik)}/${accession.replace(/-/g, "")}/`,
        items: itemCodes[index] || "",
        form: forms[index],
      })).filter((filing) => filing.form === "8-K" && filing.items.includes("2.02") && filing.filingDate);
      secDiagnostics.push({ ticker: company.ticker, earnings_8k_count: releaseFilings.length, sample_dates: releaseFilings.slice(0, 3).map((filing) => filing.filingDate) });
      const filingMetadata = new Map<string, { reportDate: string; form: string }>();
      accessions.forEach((accession, index) => {
        if (reportDates[index] && (forms[index] === "10-Q" || forms[index] === "10-K")) {
          filingMetadata.set(accession, { reportDate: reportDates[index], form: forms[index] });
        }
      });
      const latestFilingIndex = forms.findIndex((form) => form === "10-Q" || form === "10-K");
      if (latestFilingIndex < 0) continue;
      const latestAccession = accessions[latestFilingIndex];

      const { data: existingRows } = await admin.from("earnings_events")
        .select("sec_filing_url")
        .eq("ticker", company.ticker)
        .not("sec_filing_url", "is", null)
        .order("source_checked_at", { ascending: false })
        .limit(20);
      const knownAccessions = new Set((existingRows || []).map((row) => row.sec_filing_url?.match(/\/(\d{18})\//)?.[1]).filter(Boolean));
      const accessionDigits = latestAccession.replace(/-/g, "");
      if (knownAccessions.has(accessionDigits) && !refreshFactsForPeriodFix) continue;

      const factsResponse = await fetchJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${company.cik}.json`);
      const facts = await factsResponse.json();
      const periods = latestQuarterlyFacts(facts, filingMetadata, releaseFilings);
      for (const period of periods) {
        const revenue = period.revenue;
        const eps = period.eps;
        if (!revenue && !eps) continue;
        const filed = [revenue?.filed, eps?.filed].filter(Boolean).sort().at(-1);
        if (!filed) continue;
        const accession = revenue?.accn || eps?.accn || latestAccession;
        const document = `https://www.sec.gov/Archives/edgar/data/${Number(company.cik)}/${accession.replace(/-/g, "")}/`;
        const { data: existing } = await admin.from("earnings_events")
          .select("id,report_at,analyst_summary,nasdaq_implication,gold_implication,btc_implication,dxy_implication,invalidation,guidance_summary,schedule_source_url")
          .eq("ticker", company.ticker)
          .eq("fiscal_period", period.fiscal_period)
          .maybeSingle();

        const payload = {
          ticker: company.ticker,
          company_name: company.name,
          fiscal_period: period.fiscal_period,
          report_at: existing?.schedule_source_url ? existing.report_at : new Date(`${period.releaseDate || filed}T12:00:00Z`).toISOString(),
          release_timing: "unknown",
          event_status: existing?.event_status === "verified" ? "verified" : "released",
          eps_actual: eps?.val ?? null,
          revenue_actual: revenue?.val ?? null,
          sec_filing_url: document,
          release_url: period.releaseUrl || existing?.release_url || null,
          schedule_source_url: existing?.schedule_source_url || null,
          source_checked_at: new Date().toISOString(),
          analyst_summary: existing?.analyst_summary ?? null,
          nasdaq_implication: existing?.nasdaq_implication ?? null,
          gold_implication: existing?.gold_implication ?? null,
          btc_implication: existing?.btc_implication ?? null,
          dxy_implication: existing?.dxy_implication ?? null,
          invalidation: existing?.invalidation ?? null,
          guidance_summary: existing?.guidance_summary ?? null,
          updated_at: new Date().toISOString(),
        };
        const write = existing
          ? await admin.from("earnings_events").update(payload).eq("id", existing.id)
          : await admin.from("earnings_events").insert(payload);
        if (write.error) throw new Error(`SEC actuals upsert: ${write.error.message}`);
        actualsUpdated++;
      }
    } catch (error) {
      errors.push({ ticker: company.ticker, source: "sec-edgar", message: error instanceof Error ? error.message : "Unknown SEC error" });
    }
  }

  const status = errors.length === 0 ? "success" : companiesChecked > errors.length ? "partial" : "failed";
  const summary = {
    companies: COMPANIES.map((company) => company.ticker),
    actualsVersion: 7,
    sourceDiagnostics,
    secDiagnostics,
    consensus: "Unavailable from approved free sources; estimates are intentionally left blank.",
    actuals: "SEC XBRL reported values only; GAAP diluted EPS and reported revenue. Results remain Released until an independent company-release cross-check is available.",
    schedule: "Microsoft official IR FAQ, Meta Investor Events, Amazon event-detail records, and NVIDIA event-detail records are collected using company-specific adapters; Alphabet official news announcements are monitored where published; unmatched sources remain blank.",
    releaseDate: "SEC 8-K Item 2.02 filing dates are used as earnings-release dates where matched; otherwise the SEC 10-Q/10-K filing date is a clearly labelled proxy.",
  };
  const { error: finishError } = await admin.from("earnings_ingestion_runs").update({
    status,
    finished_at: new Date().toISOString(),
    companies_checked: companiesChecked,
    events_discovered: eventsDiscovered,
    actuals_updated: actualsUpdated,
    errors,
    summary,
  }).eq("id", run.id);

  if (finishError) return json({ error: "Ingestion completed but run status could not be saved", run_id: run.id }, 500);
  return json({ run_id: run.id, status, companies_checked: companiesChecked, events_discovered: eventsDiscovered, actuals_updated: actualsUpdated, errors, summary });
});
