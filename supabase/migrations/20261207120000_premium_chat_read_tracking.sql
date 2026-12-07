-- Per-member read cursor for the Premium Community.
create table if not exists public.premium_chat_reads (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_read_at timestamptz not null default 'epoch'::timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.premium_chat_reads enable row level security;

drop policy if exists "Members read own community read cursor" on public.premium_chat_reads;
create policy "Members read own community read cursor"
on public.premium_chat_reads for select to authenticated
using (
  user_id = (select auth.uid())
  and (public.is_admin() or public.has_premium_access((select auth.uid())))
);

drop policy if exists "Members create own community read cursor" on public.premium_chat_reads;
create policy "Members create own community read cursor"
on public.premium_chat_reads for insert to authenticated
with check (
  user_id = (select auth.uid())
  and (public.is_admin() or public.has_premium_access((select auth.uid())))
);

drop policy if exists "Members update own community read cursor" on public.premium_chat_reads;
create policy "Members update own community read cursor"
on public.premium_chat_reads for update to authenticated
using (
  user_id = (select auth.uid())
  and (public.is_admin() or public.has_premium_access((select auth.uid())))
)
with check (
  user_id = (select auth.uid())
  and (public.is_admin() or public.has_premium_access((select auth.uid())))
);

grant select, insert, update on public.premium_chat_reads to authenticated;
