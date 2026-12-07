create table if not exists public.earnings_events (
  id uuid primary key default gen_random_uuid(),
  ticker text not null check (ticker in ('NVDA','MSFT','AMZN','GOOGL','META')),
  company_name text not null,
  fiscal_period text not null,
  report_at timestamptz not null,
  release_timing text not null default 'unknown' check (release_timing in ('pre_market','during_market','after_market','unknown')),
  event_status text not null default 'scheduled' check (event_status in ('scheduled','released','verified')),
  eps_estimate numeric,
  eps_actual numeric,
  revenue_estimate numeric,
  revenue_actual numeric,
  guidance_summary text,
  schedule_source_url text,
  consensus_source_url text,
  release_url text,
  sec_filing_url text,
  source_checked_at timestamptz,
  analyst_summary text,
  nasdaq_implication text,
  gold_implication text,
  btc_implication text,
  dxy_implication text,
  invalidation text,
  analyst_updated_at timestamptz,
  created_by uuid references public.profiles(id),
  updated_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (ticker, fiscal_period)
);

create index if not exists earnings_events_report_at_idx on public.earnings_events (report_at);
create index if not exists earnings_events_ticker_report_at_idx on public.earnings_events (ticker, report_at);

alter table public.earnings_events enable row level security;

create policy "Premium members read earnings events"
on public.earnings_events for select to authenticated
using (
  (select public.is_admin())
  or (select public.has_premium_access((select auth.uid())))
);

create policy "Admins manage earnings events"
on public.earnings_events for all to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

grant select on public.earnings_events to authenticated;
grant insert, update, delete on public.earnings_events to authenticated;