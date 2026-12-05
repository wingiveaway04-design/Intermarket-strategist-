# AI Economy Intelligence — Ingestion Operations

## Scope

The daily ingestion endpoint collects two datasets:

1. **Company-wide capital expenditure** from the SEC CompanyFacts API for Microsoft, Alphabet, Amazon, Meta, and NVIDIA. It uses the annual US-GAAP `PaymentsToAcquirePropertyPlantAndEquipment` fact from 10-K filings. This is a company-wide infrastructure-investment proxy, **not an AI-only capex measure**. Any AI-specific spending must be separately attributed from management disclosures and reviewed by an analyst.
2. **U.S. spot Bitcoin ETF aggregate net flows** from Farside Investors. This is a secondary aggregated dataset, denominated in USD millions, and should be checked against issuer disclosures before drawing material conclusions.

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

- SEC capex series represent company-wide property, plant, and equipment purchases; they do not isolate AI infrastructure spending.
- Farside ETF flow data is a secondary source and may be revised. The original source URL, collection timestamp, and per-fund values are retained in observation metadata.
- The collectors do not place trades, generate trading signals, or modify any existing AIS market data.
- Validate source terms, rate limits, parser behavior, and sample observations before production activation.
