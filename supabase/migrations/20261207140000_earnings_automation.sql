create extension if not exists pg_cron with schema pg_catalog;

create table if not exists public.earnings_ingestion_runs (
  id uuid primary key default gen_random_uuid(),
  trigger_type text not null default 'scheduled' check (trigger_type in ('scheduled','manual')),
  status text not null default 'running' check (status in ('running','success','partial','failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  companies_checked integer not null default 0,
  events_discovered integer not null default 0,
  actuals_updated integer not null default 0,
  errors jsonb not null default '[]'::jsonb,
  summary jsonb not null default '{}'::jsonb
);

create index if not exists earnings_ingestion_runs_started_at_idx
  on public.earnings_ingestion_runs (started_at desc);

alter table public.earnings_ingestion_runs enable row level security;

drop policy if exists "Admins read earnings ingestion runs" on public.earnings_ingestion_runs;
create policy "Admins read earnings ingestion runs"
  on public.earnings_ingestion_runs for select to authenticated
  using ((select public.is_admin()));

grant select on public.earnings_ingestion_runs to authenticated;
grant all on public.earnings_ingestion_runs to service_role;

create or replace function public.verify_earnings_cron_token(candidate_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from vault.decrypted_secrets
    where name = 'ais_earnings_cron_token'
      and decrypted_secret = candidate_token
  );
$$;

revoke all on function public.verify_earnings_cron_token(text) from public, anon, authenticated;
grant execute on function public.verify_earnings_cron_token(text) to service_role;

do $$
begin
  if not exists (
    select 1 from vault.secrets where name = 'ais_earnings_cron_token'
  ) then
    perform vault.create_secret(
      gen_random_uuid()::text || gen_random_uuid()::text,
      'ais_earnings_cron_token',
      'Private authentication token for the scheduled AIS earnings ingestion job'
    );
  end if;
end;
$$;

select cron.schedule(
  'ais-earnings-intelligence-sync',
  '15 */6 * * *',
  $$
    select net.http_post(
      url := 'https://bqyciqssjixztynhiiwh.supabase.co/functions/v1/earnings-ingestion',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-ais-cron-token', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'ais_earnings_cron_token'
          limit 1
        )
      ),
      body := jsonb_build_object('trigger', 'scheduled', 'requested_at', now()),
      timeout_milliseconds := 10000
    );
  $$
);
