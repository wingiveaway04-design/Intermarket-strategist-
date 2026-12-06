# AI Economy Intelligence — Ingestion Operations

## Scope

Daily ingestion collects the following datasets:

1. **Annual company-wide capital expenditure** from SEC CompanyFacts for Microsoft, Alphabet, Amazon, Meta, and NVIDIA, using the best available standard US-GAAP capex tag. This is a company-wide infrastructure-investment proxy, **not an AI-only capex measure**.
2. **Quarterly company-wide capital expenditure** from SEC CompanyFacts for the same issuers. Q1 is taken from the reported quarter duration where available. Q2 and Q3 are taken from direct quarter-duration facts when available, otherwise derived by subtracting the prior cumulative year-to-date fact. Q4 is derived by subtracting Q3 year-to-date from the annual 10-K amount. Fiscal period dates, XBRL tag, filing date, and accession are retained. Negative derived values and invalid periods are rejected.
3. **U.S. spot Bitcoin ETF aggregate net flows** from The Commoner Bitcoin ETF Tracker by TFTC. This is a secondary aggregated dataset denominated in USD and may be revised; source attribution and underlying-source notes are retained.
4. **Quarterly and annual company revenue** from SEC CompanyFacts for Microsoft, Alphabet, Amazon, Meta, and NVIDIA. Revenue remains a company-wide operating metric and is not treated as AI revenue.
5. **Quarterly and annual research and development expense** from SEC CompanyFacts for the same issuers. This is company-wide R&D, not an AI-only spending measure.

Official issuer earnings releases and management capex guidance are the next planned data layer. Revenue and R&D are now collected as separate SEC CompanyFacts series; neither should be interpreted as AI-specific without issuer-level segment evidence and analyst review. They must be stored as separately typed disclosures, not silently merged into reported cash-capex observations. AI-specific spending must likewise remain separate from company-wide capex and require analyst review.

The collectors upsert observations by series, source, period, and source URL. Re-running a collector is therefore idempotent for the same source-period combination.

## Security and environment

The route is `GET /api/ai-economy/ingest`. It requires:

- `CRON_SECRET`: a long random secret configured as a Vercel environment variable. Vercel Cron sends it as `Authorization: Bearer <CRON_SECRET>`.
- `NEXT_PUBLIC_SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

The service-role key is used only in the server-side route. It must never be exposed to browser code or prefixed with `NEXT_PUBLIC_`.

Generate a cron secret locally with:

```bash
openssl rand -hex 32
```

Add the resulting value to the Vercel project's environment variables before enabling a production schedule. Do not commit the value to GitHub or share it in chat.

## Schedule

`vercel.json` defines one daily run at 01:15 UTC. Vercel Cron runs against production deployments; a feature-branch preview does not activate the production schedule. The schedule becomes active only after the feature is approved and deployed to production.

## Monitoring

Every collector creates an `ai_economy_ingestion_runs` row with status, counts, timestamps, and a bounded error summary. The administrator control room displays the latest runs.

HTTP outcomes:
- `200`: both collectors succeeded.
- `207`: at least one collector produced usable data, but one or more jobs were partial or failed.
- `500`: no collector completed successfully or the ingestion service failed.
- `401`: missing or invalid bearer secret.
- `503`: `CRON_SECRET` is not configured.

## Publication controls

Ingestion only updates source and observation tables. It does not generate or publish research briefs, scenarios, or market impacts. Premium research remains behind the existing publication workflow and requires explicit administrator approval.

## Initial limitations

- SEC annual and quarterly capex series represent company-wide property, plant, and equipment purchases; they do not isolate AI infrastructure spending.
- Quarterly values can be calculated from cumulative SEC cash-flow facts. Metadata identifies the source method and fiscal quarter; analysts should inspect the original filing before relying on a material discrepancy.
- Management guidance and AI-specific investment commentary are not yet ingested as structured series. They remain a separate implementation step.
- TFTC ETF flow data is a secondary source and may be revised. The original source URL, collection timestamp, attribution, and per-fund values are retained in observation metadata.
- The collectors do not place trades, generate trading signals, or modify any existing AIS market data.
- Validate source terms, rate limits, parser behavior, fiscal-period calculations, and sample observations before production activation.
