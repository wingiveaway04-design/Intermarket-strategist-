-- AIS browser push subscriptions. Existing Expo/mobile push tokens remain untouched.
alter table public.notification_preferences
  add column if not exists web_push_enabled boolean not null default false;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

drop policy if exists "Users manage own web push subscriptions" on public.push_subscriptions;
create policy "Users manage own web push subscriptions"
  on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions(user_id);
