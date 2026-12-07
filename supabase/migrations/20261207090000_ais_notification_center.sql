-- AIS notification centre: per-user delivery preferences and richer notification metadata.
alter table public.notifications
  add column if not exists notification_type text not null default 'platform',
  add column if not exists priority text not null default 'normal';

create table if not exists public.notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  community_messages boolean not null default true,
  direct_messages boolean not null default true,
  admin_announcements boolean not null default true,
  sound_enabled boolean not null default true,
  browser_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.notification_preferences enable row level security;
grant select, insert, update on public.notification_preferences to authenticated;

drop policy if exists "Users read own notification preferences" on public.notification_preferences;
create policy "Users read own notification preferences"
  on public.notification_preferences for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users create own notification preferences" on public.notification_preferences;
create policy "Users create own notification preferences"
  on public.notification_preferences for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "Users update own notification preferences" on public.notification_preferences;
create policy "Users update own notification preferences"
  on public.notification_preferences for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Community: keep existing reply and @mention alerts. Admin posts are delivered
-- to Premium members as high-priority AIS announcements.
create or replace function public.notify_premium_chat_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  sender_name text;
  sender_role text;
  recipient_id uuid;
  parent_author uuid;
begin
  select coalesce(p.display_name, p.username, 'A member'), p.role::text
    into sender_name, sender_role
    from public.profiles p where p.id = new.user_id;

  if sender_role = 'admin' then
    insert into public.notifications(user_id,title,body,href,audience,notification_type,priority)
    select p.id,
      'AIS Community announcement',
      case when nullif(btrim(new.body), '') is null then sender_name || ' published an announcement.'
           else left(btrim(new.body), 220) end,
      '/lounge',
      'premium',
      'community_announcement',
      'important'
    from public.profiles p
    where p.id <> new.user_id
      and public.has_premium_access(p.id)
      and coalesce((select np.admin_announcements from public.notification_preferences np where np.user_id=p.id), true);
  else
    if new.reply_to_id is not null then
      select m.user_id into parent_author
        from public.premium_chat_messages m where m.id = new.reply_to_id;
      if parent_author is not null and parent_author <> new.user_id
         and coalesce((select np.community_messages from public.notification_preferences np where np.user_id=parent_author), true) then
        insert into public.notifications(user_id,title,body,href,audience,notification_type,priority)
        values(parent_author,'New reply in AIS Community',sender_name || ' replied to your message.','/lounge','premium','community_reply','normal');
      end if;
    end if;

    foreach recipient_id in array coalesce(new.mentioned_user_ids, '{}'::uuid[]) loop
      if recipient_id is not null and recipient_id <> new.user_id
         and recipient_id is distinct from parent_author
         and coalesce((select np.community_messages from public.notification_preferences np where np.user_id=recipient_id), true) then
        insert into public.notifications(user_id,title,body,href,audience,notification_type,priority)
        values(recipient_id,'You were mentioned in AIS Community',sender_name || ' mentioned you in a message.','/lounge','premium','community_mention','normal');
      end if;
    end loop;
  end if;
  return new;
end;
$function$;

-- Direct messages notify only the other participant, respecting their preference.
create or replace function public.notify_private_direct_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_admin_id uuid;
  v_member_id uuid;
  v_recipient_id uuid;
  v_body text;
begin
  select c.admin_id, c.member_id
    into v_admin_id, v_member_id
    from public.premium_direct_conversations c
    where c.id = new.conversation_id;

  if not found then return new; end if;

  if new.sender_id = v_admin_id then
    v_recipient_id := v_member_id;
  elsif new.sender_id = v_member_id then
    v_recipient_id := v_admin_id;
  else
    return new;
  end if;

  if v_recipient_id is null or v_recipient_id = new.sender_id
     or not coalesce((select np.direct_messages from public.notification_preferences np where np.user_id=v_recipient_id), true) then
    return new;
  end if;

  v_body := case new.message_type
    when 'voice' then 'You received a voice message.'
    when 'image' then 'You received an image.'
    when 'video' then 'You received a video.'
    when 'file' then 'You received a file.'
    else left(coalesce(nullif(btrim(new.body), ''), 'You received a new private message.'), 220)
  end;

  insert into public.notifications(user_id,title,body,href,audience,notification_type,priority)
  values(v_recipient_id,'New AIS Direct message',v_body,'/messages','premium','direct_message','high');

  return new;
end;
$function$;

-- Trigger functions are invoked by their table triggers, not exposed as RPC endpoints.
revoke all on function public.notify_premium_chat_activity() from public, anon, authenticated;
revoke all on function public.notify_private_direct_message() from public, anon, authenticated;

create index if not exists notifications_user_unread_created_idx
  on public.notifications(user_id, created_at desc) where read_at is null;
