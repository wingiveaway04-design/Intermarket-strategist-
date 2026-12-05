-- AI Economy Intelligence: secure Premium research foundation.
-- Data ingestion is server-side; analyst approval is required before publication.

create table if not exists public.ai_economy_sources (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  name text not null,
  category text not null check (category in ('official','market_data','news','research')),
  base_url text,
  trust_level text not null default 'primary' check (trust_level in ('primary','secondary','tertiary')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_economy_series (
  id uuid primary key default gen_random_uuid(),
  series_key text not null unique,
  label text not null,
  category text not null check (category in ('ai_capex','semiconductors','data_centres','energy','capital_flows','macro','productivity','other')),
  unit text not null,
  frequency text not null default 'irregular',
  description text,
  source_id uuid references public.ai_economy_sources(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_economy_observations (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null references public.ai_economy_series(id) on delete cascade,
  source_id uuid references public.ai_economy_sources(id) on delete set null,
  period_start date not null,
  period_end date,
  observed_at timestamptz not null default now(),
  value numeric not null,
  unit text not null,
  source_url text not null,
  source_label text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (series_id, source_id, period_start, source_url)
);

create table if not exists public.ai_economy_briefs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  summary text not null,
  body_md text not null default '',
  status text not null default 'draft' check (status in ('draft','review','published','archived')),
  access_level text not null default 'premium' check (access_level = 'premium'),
  ai_generated boolean not null default false,
  analyst_notes text,
  created_by uuid references public.profiles(id) on delete set null,
  reviewed_by uuid references public.profiles(id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'published' or published_at is not null)
);

create table if not exists public.ai_economy_scenarios (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  scenario_key text not null check (scenario_key in ('bull','base','bear','tail_risk')),
  probability numeric check (probability between 0 and 100),
  horizon text not null,
  thesis text not null,
  catalysts jsonb not null default '[]'::jsonb,
  invalidation text,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_by uuid references public.profiles(id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'published' or published_at is not null)
);

create table if not exists public.ai_economy_market_impacts (
  id uuid primary key default gen_random_uuid(),
  brief_id uuid references public.ai_economy_briefs(id) on delete cascade,
  scenario_id uuid references public.ai_economy_scenarios(id) on delete cascade,
  asset text not null check (asset in ('XAUUSD','NAS100','BTCUSD','DXY')),
  bias text not null check (bias in ('bullish','bearish','neutral','mixed')),
  confidence text not null default 'medium' check (confidence in ('low','medium','high')),
  horizon text not null,
  rationale text not null,
  invalidation text,
  created_at timestamptz not null default now(),
  check (brief_id is not null or scenario_id is not null)
);

create table if not exists public.ai_economy_ingestion_runs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.ai_economy_sources(id) on delete set null,
  job_key text not null,
  status text not null check (status in ('running','succeeded','partial','failed')),
  records_received integer not null default 0,
  records_written integer not null default 0,
  error_summary text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists public.ai_economy_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists ai_economy_observations_series_period_idx
  on public.ai_economy_observations(series_id, period_start desc);
create index if not exists ai_economy_briefs_status_published_idx
  on public.ai_economy_briefs(status, published_at desc);
create index if not exists ai_economy_scenarios_status_idx
  on public.ai_economy_scenarios(status, published_at desc);
create index if not exists ai_economy_impacts_asset_idx
  on public.ai_economy_market_impacts(asset, created_at desc);
create index if not exists ai_economy_ingestion_runs_started_idx
  on public.ai_economy_ingestion_runs(started_at desc);

alter table public.ai_economy_sources enable row level security;
alter table public.ai_economy_series enable row level security;
alter table public.ai_economy_observations enable row level security;
alter table public.ai_economy_briefs enable row level security;
alter table public.ai_economy_scenarios enable row level security;
alter table public.ai_economy_market_impacts enable row level security;
alter table public.ai_economy_ingestion_runs enable row level security;
alter table public.ai_economy_audit_log enable row level security;

-- Premium members can read the research dataset; only admins can manage it.
create policy "Premium members read AI economy sources"
on public.ai_economy_sources for select to authenticated
using (public.is_admin() or public.has_premium_access((select auth.uid())));
create policy "Admins manage AI economy sources"
on public.ai_economy_sources for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "Premium members read AI economy series"
on public.ai_economy_series for select to authenticated
using (public.is_admin() or public.has_premium_access((select auth.uid())));
create policy "Admins manage AI economy series"
on public.ai_economy_series for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "Premium members read AI economy observations"
on public.ai_economy_observations for select to authenticated
using (public.is_admin() or public.has_premium_access((select auth.uid())));
create policy "Admins manage AI economy observations"
on public.ai_economy_observations for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "Premium members read published AI economy briefs"
on public.ai_economy_briefs for select to authenticated
using (
  public.is_admin()
  or (status = 'published' and public.has_premium_access((select auth.uid())))
);
create policy "Admins manage AI economy briefs"
on public.ai_economy_briefs for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "Premium members read published AI economy scenarios"
on public.ai_economy_scenarios for select to authenticated
using (
  public.is_admin()
  or (status = 'published' and public.has_premium_access((select auth.uid())))
);
create policy "Admins manage AI economy scenarios"
on public.ai_economy_scenarios for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "Premium members read published AI economy impacts"
on public.ai_economy_market_impacts for select to authenticated
using (
  public.is_admin()
  or (
    public.has_premium_access((select auth.uid()))
    and (
      (brief_id is not null and exists (
        select 1 from public.ai_economy_briefs b
        where b.id = ai_economy_market_impacts.brief_id and b.status = 'published'
      ))
      or (scenario_id is not null and exists (
        select 1 from public.ai_economy_scenarios s
        where s.id = ai_economy_market_impacts.scenario_id and s.status = 'published'
      ))
    )
  )
);
create policy "Admins manage AI economy impacts"
on public.ai_economy_market_impacts for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "Admins read AI economy ingestion runs"
on public.ai_economy_ingestion_runs for select to authenticated
using (public.is_admin());
create policy "Admins manage AI economy ingestion runs"
on public.ai_economy_ingestion_runs for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "Admins read AI economy audit log"
on public.ai_economy_audit_log for select to authenticated
using (public.is_admin());
create policy "Admins write AI economy audit log"
on public.ai_economy_audit_log for insert to authenticated
with check (public.is_admin());

grant select on public.ai_economy_sources, public.ai_economy_series,
  public.ai_economy_observations, public.ai_economy_briefs,
  public.ai_economy_scenarios, public.ai_economy_market_impacts
to authenticated;
grant select, insert, update, delete on public.ai_economy_sources,
  public.ai_economy_series, public.ai_economy_observations,
  public.ai_economy_briefs, public.ai_economy_scenarios,
  public.ai_economy_market_impacts, public.ai_economy_ingestion_runs
to authenticated;
grant select, insert on public.ai_economy_audit_log to authenticated;

-- No anonymous access. External ingestion uses a server-only service role;
-- AI-generated content remains draft until an administrator publishes it.
