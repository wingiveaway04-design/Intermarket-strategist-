# AIS AI Economy Intelligence — Implementation Architecture

Status: Approved architecture
Feature branch: `feature/ai-economy-intelligence`
Base: `main`
Access model: Premium members only
Research model: AI-assisted, analyst-reviewed and analyst-published
Automation model: Automated data ingestion with human approval for research publication

## 1. Product objective

Add a first-class AI Economy Intelligence research terminal to the existing Intermarket Strategist (AIS) application. This is an additive feature: preserve current routes, authentication, subscriptions, trade ideas, research, COT, journal, messages and existing visual language. Do not replace the dashboard or introduce a separate application.

The section explains how AI infrastructure investment, semiconductor demand, data-centre construction, energy demand, productivity, corporate earnings and institutional capital allocation transmit into macroeconomic conditions and the following markets: XAUUSD, NAS100, BTCUSD and DXY.

## 2. Existing platform constraints

- Next.js 14 App Router, React 18, TypeScript 5, Tailwind CSS 3.
- Supabase Auth, PostgreSQL, RLS and Storage.
- Vercel hosting.
- Existing profile role and subscription records must remain the source of identity and entitlement.
- Existing database helpers include `is_admin()` and `has_premium_access(uuid)`; existing research policies already demonstrate published-content and Premium-entitlement checks.
- Keep the current `main` branch and production untouched during feature development. Work on `feature/ai-economy-intelligence` and merge only after verification and explicit approval.
- No fake/live-looking figures. Every data point must have a source, observation period, timestamp, unit, status and freshness indicator.

## 3. Navigation and routes

Add a Premium navigation entry named **AI Economy**. Suggested route tree:

- `/ai-economy` — Intelligence Overview
- `/ai-economy/infrastructure` — AI Infrastructure
- `/ai-economy/energy` — Energy & Commodities
- `/ai-economy/companies` — Corporate Intelligence
- `/ai-economy/capital-flows` — Institutional Capital Flows
- `/ai-economy/macro` — Macro Transmission
- `/ai-economy/markets` — Asset Impact (Gold, Nasdaq, BTC, DXY)
- `/ai-economy/scenarios` — Scenario Intelligence
- `/ai-economy/archive` — Research Archive
- `/admin/ai-economy` — Admin research and data management

Global page layout: existing AIS shell, compact section navigation, responsive two-column desktop layout, single-column mobile layout, consistent typography and spacing. Use the existing dark/ocean/emerald/purple design tokens; do not introduce a white theme or redesign unrelated pages.

## 4. Dashboard information architecture

### Overview
- Latest analyst-approved intelligence brief.
- Key data cards: AI capex (latest reported company data), spot Bitcoin ETF net flows (daily/weekly), energy/data-centre indicators, and AI productivity evidence.
- Freshness/source status on every card.
- Market transmission matrix for XAUUSD, NAS100, BTCUSD and DXY.
- Recent developments, upcoming known catalysts and links to full research.
- Clearly distinguish reported data, estimates, analyst interpretation and AI-generated draft material.

### Research modules
1. Infrastructure: hyperscaler capex, GPU/semiconductor supply chain, data-centre construction and capacity.
2. Energy & commodities: electricity demand, grid investment, generation, copper, natural gas and uranium/nuclear developments.
3. Corporate intelligence: company filings, earnings, capex guidance, revenue disclosures and management commentary.
4. Institutional capital: US spot BTC ETF creations/redemptions and net flows, AUM, corporate holdings where verifiable, stablecoin supply, exchange flows and positioning.
5. Macro transmission: productivity, GDP, labour-market evidence, inflation, Fed expectations, nominal yields, real yields and fiscal implications.
6. Asset impact: separate fundamental transmission and scenario analysis for gold, Nasdaq, Bitcoin and DXY.
7. Scenario intelligence: base/bull/bear or bullish/neutral/bearish scenarios, catalysts, confirmation, disconfirmation, invalidation and confidence rationale.
8. Archive: searchable, filterable published research with publication date, author, sources and revision history.

## 5. Research publishing workflow (hybrid)

1. Scheduled ingestion collects source material and structured observations.
2. Validation checks units, dates, duplicates, missing values, source availability and unusual changes.
3. AI prepares a draft summary, source-linked evidence list, transmission map and alternative scenarios.
4. Draft remains private and is labelled AI-assisted / unreviewed.
5. Admin/analyst reviews, edits, verifies citations and chooses market relevance.
6. Analyst explicitly publishes; only then is it visible to entitled Premium members.
7. Corrections and revisions preserve publication metadata and audit history.

AI output must never autonomously publish a directional trading call or fabricate sources, figures, consensus estimates or probabilities. Confidence should be qualitative or explicitly methodology-based, not an unsupported numerical probability.

## 6. Data architecture and speed

Use a provider-adapter pattern. External providers are called by server-side scheduled jobs or controlled API routes, never directly by browser components. Normalize provider responses into canonical internal records, validate them, then store them in Postgres. The dashboard reads compact precomputed snapshots from Supabase and renders immediately; charts and detail panels load progressively.

Suggested flow:

External sources -> scheduled ingestion -> provider adapters -> validation/normalization -> Postgres observations -> aggregate/snapshot tables -> cached server reads -> Next.js UI.

Performance principles:
- No fan-out to multiple external providers on the initial page request.
- Precompute daily/weekly aggregates and dashboard summaries.
- Cache read-only snapshots with explicit revalidation windows.
- Paginate research archive and long time series.
- Lazy-load noncritical charts and secondary modules.
- Use database indexes on provider, series key, observation time, publication status and category.
- Display last successful update and stale-data warnings; never present stale values as current.
- Use retries with bounded backoff, provider rate limits, timeouts and idempotent upserts.
- Target under 2 seconds for the initial dashboard on a good connection; measure real mobile performance before claiming it.

## 7. Proposed database model

Create new, feature-scoped tables rather than overloading existing news or analysis tables:

- `ai_economy_sources`: provider/source registry, source type, base URL, enabled flag and reliability metadata.
- `ai_economy_series`: canonical indicator definitions (e.g. BTC ETF net flow, hyperscaler capex, data-centre power demand), units, frequency and description.
- `ai_economy_observations`: timestamped values, period start/end, source, raw/normalized value, status (reported/estimate/preliminary/revised), source URL and ingestion metadata.
- `ai_economy_briefs`: analyst-authored research, slug, title, summary, body, category, asset tags, status (draft/review/published/archived), access level, author/reviewer and publication timestamps.
- `ai_economy_scenarios`: linked brief, scenario label, thesis, catalysts, confirmations, disconfirmations, invalidation and confidence rationale.
- `ai_economy_market_impacts`: linked brief/scenario, asset symbol, directional bias (bullish/bearish/neutral/conditional), time horizon, transmission explanation and invalidation.
- `ai_economy_ingestion_runs`: provider/job, start/end, status, counts, error summary and last successful timestamp.
- `ai_economy_audit_log`: administrative review, edits, approval, publication and archive events.

Use UUID primary keys, timestamptz for event/ingestion/publication timestamps, numeric for numeric observations, JSONB only for provider-specific payloads that cannot be normalized, and foreign keys between sources, series, observations and briefs. Add unique constraints for provider + external observation ID or series + period + source to make ingestion idempotent.

## 8. Access control and security

- Premium access is enforced server-side on every page/data endpoint and again through RLS. UI hiding is not authorization.
- Reuse the existing authenticated user, admin role, subscription expiry and `has_premium_access(auth.uid())` entitlement logic; verify exact helper signature and semantics in the migration before implementation.
- Admin writes require the existing trusted admin check (`is_admin()` / profile role) in both server actions and database policies.
- RLS enabled on every new table in the exposed schema.
- Anonymous users receive no access to this Premium section or its underlying research/data tables.
- Authenticated non-Premium users receive an access-denied/upgrade state, not protected records.
- Admin-only draft and audit data remain inaccessible to members.
- Never expose service-role credentials or provider API secrets to the client.
- Validate external URLs and sanitize rendered rich text/markdown.
- Avoid trusting user-editable profile metadata for authorization.

## 9. Source hierarchy and provenance

Prioritize official primary sources: company investor-relations releases and SEC filings; EIA/IEA and relevant grid operators for energy; Federal Reserve/FRED, BLS and BEA for macro data; CFTC for positioning; ETF issuers and transparent ETF flow aggregators for fund flows. Reuters and Al Jazeera can provide secondary news context. Each displayed record must retain its original source URL and source publication/observation date.

For ETF flow data, distinguish net creations/redemptions from trading volume, record the reporting date and currency, and show whether values are provider-reported, independently reconciled or preliminary. Do not imply ETF flow equals all institutional BTC demand.

## 10. Implementation phases

### Phase 0 — Compatibility and access audit
Inspect existing navigation, server Supabase helpers, entitlement functions, admin patterns, migrations and build scripts. Confirm the current production deployment status and access-protection configuration before any production rollout.

### Phase 1 — Secure foundation and shell
Create feature-scoped migration, RLS policies, TypeScript types, server-side entitlement guard, route layout, navigation entry and responsive overview shell using empty states (no invented market data).

### Phase 2 — Research CMS
Build admin source registry, brief editor, scenario/asset-impact editor, review workflow, publication controls and archive. Add audit history.

### Phase 3 — Data ingestion
Implement one provider adapter at a time, beginning with BTC spot ETF flows and official AI company capex disclosures. Add validation, idempotency, freshness status, ingestion logs and scheduled execution. Do not add providers without confirmed API terms, stable endpoints and credentials.

### Phase 4 — Macro and asset analytics
Add normalized time-series, weekly/monthly aggregates, comparison charts and analyst-controlled transmission/scenario views for XAUUSD, NAS100, BTCUSD and DXY.

### Phase 5 — Verification and release
Run typecheck, lint and production build; test Premium, non-Premium, expired subscription and admin access; verify RLS directly; test provider failures/stale data/mobile performance; inspect deployment logs. Merge to main and deploy production only after explicit release approval.

## 11. Acceptance criteria

- Existing AIS features and routes remain unchanged.
- Only active Premium members and admins can read the section; only admins can manage content and drafts.
- Every market observation has source, unit, period and freshness metadata.
- AI drafts cannot be published without analyst approval.
- Provider failure does not block the dashboard; stale status is visible.
- No external API key or service-role key reaches the browser.
- Dashboard initial rendering does not depend on live external API fan-out.
- Mobile layout is usable and charts are progressively loaded.
- Database RLS, typecheck, lint, build and entitlement tests pass.
- No production deployment occurs before explicit release approval.

## 12. Initial delivery scope

The first usable release should include the secure Premium route, responsive overview, BTC ETF flow history, AI company capex/earnings research, source-linked analyst briefs, scenario analysis and market-impact summaries for XAUUSD, NAS100, BTCUSD and DXY. Energy and broader productivity datasets can follow once their sources and update cadence are validated.
