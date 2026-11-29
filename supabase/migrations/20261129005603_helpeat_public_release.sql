begin;

alter table private.helpeat_daily_ai_config
  add column public_access boolean not null default false;

create table private.helpeat_erasure_guard (
  subject_hash text primary key,
  until_at timestamptz not null
);
alter table private.helpeat_erasure_guard enable row level security;
revoke all on private.helpeat_erasure_guard from public, anon, authenticated, service_role;

create or replace function public.helpeat_daily_ai_config(p_user uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('model', c.model, 'effort', c.effort)
  from private.helpeat_daily_ai_config c
  where c.singleton and c.enabled
    and (encode(sha256(convert_to(p_user::text, 'UTF8')), 'hex') = any(c.pilot_hashes)
      or (c.public_access and exists (
        select 1 from auth.identities i
        where i.user_id = p_user and i.provider = 'google'
      )))
    and not exists (
      select 1 from private.helpeat_erasure_guard g
      where g.subject_hash = encode(sha256(convert_to(p_user::text, 'UTF8')), 'hex')
        and g.until_at > statement_timestamp()
    )
$$;

create function private.helpeat_erase_own_data()
returns void language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := public.helpeat_google_user();
  cooldown timestamptz;
begin
  if owner_id is null then raise exception 'signInRequired' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('helpeat-daily:' || owner_id::text, 0));

  -- Clearing the journal must not also reset the current provider abuse window.
  delete from private.helpeat_erasure_guard where until_at <= statement_timestamp();
  select max(created_at) + interval '1 hour' into cooldown
    from private.helpeat_daily_ai_runs where user_id = owner_id;
  -- Give requests already fetching journal entries time to finish without saving a new result.
  cooldown := greatest(cooldown, statement_timestamp() + interval '2 minutes');
  insert into private.helpeat_erasure_guard as guard(subject_hash, until_at)
  values (encode(sha256(convert_to(owner_id::text, 'UTF8')), 'hex'), cooldown)
  on conflict (subject_hash) do update set until_at = greatest(guard.until_at, excluded.until_at);

  delete from private.helpeat_daily_ai_runs where user_id = owner_id;
  delete from public.helpeat_meals where user_id = owner_id;
  delete from public.helpeat_notification_settings where user_id = owner_id;
  delete from public.helpeat_profiles where user_id = owner_id;
end;
$$;

create function public.helpeat_erase_data()
returns void language sql set search_path = ''
as $$ select private.helpeat_erase_own_data() $$;

revoke all on function private.helpeat_erase_own_data(), public.helpeat_erase_data()
  from public, anon, authenticated, service_role;
grant usage on schema private to authenticated;
grant execute on function private.helpeat_erase_own_data(), public.helpeat_erase_data() to authenticated;
-- Deployed installations already have cron. The local test fixture has no extensions.
do $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('helpeat-erasure-guard-cleanup', '*/15 * * * *',
      'delete from private.helpeat_erasure_guard where until_at <= now()');
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
