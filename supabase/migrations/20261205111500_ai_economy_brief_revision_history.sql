-- Preserve prior research content and workflow state whenever an administrator edits a brief.
create table if not exists public.ai_economy_brief_revisions (
  id uuid primary key default gen_random_uuid(),
  brief_id uuid not null references public.ai_economy_briefs(id) on delete cascade,
  title text not null,
  summary text not null,
  body_md text not null,
  status text not null,
  slug text not null,
  access_level text not null,
  ai_generated boolean not null,
  editor_id uuid references public.profiles(id) on delete set null,
  revision_reason text,
  revised_at timestamptz not null default now()
);

create index if not exists ai_economy_brief_revisions_brief_idx
  on public.ai_economy_brief_revisions(brief_id, revised_at desc);

alter table public.ai_economy_brief_revisions enable row level security;

create policy "Admins read AI economy brief revisions"
on public.ai_economy_brief_revisions for select to authenticated
using (public.is_admin());

create policy "Admins insert AI economy brief revisions"
on public.ai_economy_brief_revisions for insert to authenticated
with check (public.is_admin());

grant select, insert on public.ai_economy_brief_revisions to authenticated;

create or replace function public.capture_ai_economy_brief_revision()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.title is distinct from new.title
    or old.summary is distinct from new.summary
    or old.body_md is distinct from new.body_md
    or old.slug is distinct from new.slug
    or old.status is distinct from new.status
    or old.access_level is distinct from new.access_level
    or old.ai_generated is distinct from new.ai_generated
  then
    insert into public.ai_economy_brief_revisions (
      brief_id, title, summary, body_md, status, slug, access_level,
      ai_generated, editor_id, revised_at
    ) values (
      old.id, old.title, old.summary, old.body_md, old.status, old.slug,
      old.access_level, old.ai_generated, auth.uid(), now()
    );
  end if;
  return new;
end;
$$;

revoke all on function public.capture_ai_economy_brief_revision() from public, anon, authenticated;

drop trigger if exists ai_economy_brief_revision_trigger on public.ai_economy_briefs;
create trigger ai_economy_brief_revision_trigger
before update on public.ai_economy_briefs
for each row execute function public.capture_ai_economy_brief_revision();

comment on table public.ai_economy_brief_revisions is
  'Admin-only snapshots of prior AI Economy research brief versions; records content and workflow changes.';
