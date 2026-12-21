begin;

create table private.helpeat_daily_refreshes (
  user_id uuid not null references auth.users(id) on delete cascade,
  target_date date not null,
  meal_slot text not null check (meal_slot in ('breakfast', 'lunch', 'dinner')),
  generation integer not null default 0 check (generation >= 0),
  primary_picks jsonb not null default '[]'::jsonb,
  discovery_picks jsonb not null default '[]'::jsonb,
  excluded_families text[] not null default '{}'::text[],
  source text check (source in ('ai', 'fallback', 'exhausted')),
  scope text,
  manual boolean not null default false,
  pending_since timestamptz,
  writer_token uuid,
  provider_claimed boolean not null default false,
  primary key (user_id, target_date, meal_slot),
  check ((pending_since is null) = (writer_token is null))
);
create index helpeat_daily_refreshes_target_date on private.helpeat_daily_refreshes(target_date);
alter table private.helpeat_daily_refreshes enable row level security;
revoke all on private.helpeat_daily_refreshes from public, anon, authenticated, service_role;
create policy helpeat_daily_refreshes_owner on private.helpeat_daily_refreshes to authenticated
  using (user_id = (select public.helpeat_google_user()))
  with check (user_id = (select public.helpeat_google_user()));

create function private.helpeat_daily_refresh_metadata(p_row private.helpeat_daily_refreshes)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'generation', coalesce(p_row.generation, 0),
    'status', case when p_row.user_id is null then 'new' when p_row.pending_since is null then 'ready' else 'pending' end,
    'manual', coalesce(p_row.manual, false),
    'recoverable', coalesce(p_row.pending_since <= statement_timestamp() - interval '2 minutes', false),
    'primary', coalesce(p_row.primary_picks, '[]'::jsonb),
    'discoveries', coalesce(p_row.discovery_picks, '[]'::jsonb),
    'excludedFamilies', case when p_row.pending_since is not null then p_row.excluded_families else array(
      select family from unnest(p_row.excluded_families) family
      where not exists (select 1 from jsonb_array_elements(p_row.primary_picks || p_row.discovery_picks) pick
        where pick->>'family' = family) order by family) end,
    'source', p_row.source, 'scope', p_row.scope)
$$;

create function private.helpeat_previous_confirmed_meal(p_actor uuid, p_date date, p_slot text)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('date', m.meal_date, 'meal', m.meal_slot, 'status', m.status, 'dishes', (
    select coalesce(jsonb_agg(jsonb_build_object('dishId', origin.dish_id, 'name', i.name) order by i.position), '[]'::jsonb)
    from public.helpeat_meal_items i
    left join lateral (
      select v.dish_id
      from private.helpeat_recommendation_views v
      where v.meal_id = m.id and v.user_id = p_actor and v.selected_at is not null
        and v.dish_key = private.dish_key(i.name)
      order by v.selected_at desc, v.venue_id
      limit 1
    ) origin on true
    where i.meal_id = m.id and i.user_id = p_actor
  ))
  from public.helpeat_meals m
  where m.user_id = p_actor and m.status = 'confirmed' and m.meal_date <= p_date
    and (m.meal_date < p_date or array_position(array['breakfast', 'lunch', 'dinner'], m.meal_slot)
      < array_position(array['breakfast', 'lunch', 'dinner'], p_slot))
  order by m.meal_date desc, array_position(array['breakfast', 'lunch', 'dinner'], m.meal_slot) desc
  limit 1
$$;

create function private.helpeat_daily_refresh_allowed_date(p_date date, p_slot text)
returns boolean language sql stable set search_path = ''
as $$
  select coalesce(p_date between today and today + 1 and p_slot in ('breakfast', 'lunch', 'dinner'), false)
  from (select (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date as today) local_clock
$$;

create function private.helpeat_daily_refresh_state(p_date date, p_slot text, p_summary boolean)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := public.helpeat_google_user();
  saved private.helpeat_daily_refreshes;
begin
  if actor is null then raise exception 'signInRequired' using errcode = '42501'; end if;
  if not private.helpeat_daily_refresh_allowed_date(p_date, p_slot) then
    raise exception 'invalid' using errcode = '22023';
  end if;
  select * into saved from private.helpeat_daily_refreshes r
  where r.user_id = actor and r.target_date = p_date and r.meal_slot = p_slot;
  return private.helpeat_daily_refresh_metadata(saved) || case when p_summary then '{}'::jsonb
    else private.helpeat_discovery_state(p_date) end
    || jsonb_build_object('previousMeal', private.helpeat_previous_confirmed_meal(actor, p_date, p_slot));
end;
$$;

create function private.helpeat_daily_refresh_begin(p_date date, p_slot text, p_expected integer, p_manual boolean, p_scope text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.helpeat_google_user();
  saved private.helpeat_daily_refreshes;
  instant timestamptz := statement_timestamp();
begin
  if actor is null then raise exception 'signInRequired' using errcode = '42501'; end if;
  if not private.helpeat_daily_refresh_allowed_date(p_date, p_slot) or coalesce(p_expected, -1) < 0 or p_manual is null
    or (p_scope is not null and p_scope !~ '^[a-f0-9]{64}$') then
    raise exception 'invalid' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('helpeat-daily:' || actor::text, 0));
  select * into saved from private.helpeat_daily_refreshes r
  where r.user_id = actor and r.target_date = p_date and r.meal_slot = p_slot;
  if coalesce(saved.generation, 0) <> p_expected
    or (not p_manual and saved.user_id is not null and saved.pending_since is null
      and (p_scope is null or p_scope is not distinct from saved.scope))
    or exists (select 1 from private.helpeat_erasure_guard g
    where g.subject_hash = encode(sha256(convert_to(actor::text, 'UTF8')), 'hex') and g.until_at > instant) then
    return private.helpeat_daily_refresh_metadata(saved) || jsonb_build_object('started', false);
  end if;

  if saved.pending_since is not null then
    if p_manual or saved.pending_since > instant - interval '2 minutes' then
      return private.helpeat_daily_refresh_metadata(saved) || jsonb_build_object('started', false);
    end if;
    -- Replace a disconnected writer without creating another provider permit.
    update private.helpeat_daily_refreshes r set pending_since = instant, writer_token = gen_random_uuid(),
      manual = false, provider_claimed = true
    where r.user_id = actor and r.target_date = p_date and r.meal_slot = p_slot returning * into saved;
  elsif saved.user_id is null then
    insert into private.helpeat_daily_refreshes (user_id, target_date, meal_slot, generation, manual, pending_since, writer_token)
    values (actor, p_date, p_slot, case when p_manual then 1 else 0 end, p_manual, instant, gen_random_uuid())
    returning * into saved;
  else
    update private.helpeat_daily_refreshes r
    set generation = r.generation + 1, manual = p_manual, pending_since = instant, writer_token = gen_random_uuid(),
      provider_claimed = not p_manual, excluded_families = array(
        select distinct family from unnest(r.excluded_families || array(
          select pick->>'family' from jsonb_array_elements(r.primary_picks || r.discovery_picks) pick
        )) family order by family
      )
    where r.user_id = actor and r.target_date = p_date and r.meal_slot = p_slot returning * into saved;
  end if;
  return private.helpeat_daily_refresh_metadata(saved)
    || private.helpeat_discovery_state(p_date)
    || jsonb_build_object('started', true, 'writerToken', saved.writer_token,
      'previousMeal', private.helpeat_previous_confirmed_meal(actor, p_date, p_slot));
end;
$$;

create function private.helpeat_daily_refresh_finish(p_date date, p_slot text, p_generation integer,
  p_primary jsonb, p_discoveries jsonb, p_source text, p_scope text, p_writer_token uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.helpeat_google_user();
  saved private.helpeat_daily_refreshes;
  existing_placements jsonb;
  discovery_write jsonb;
  clean_primary jsonb;
  clean_discoveries jsonb;
  instant timestamptz := statement_timestamp();
begin
  if actor is null then raise exception 'signInRequired' using errcode = '42501'; end if;
  if not private.helpeat_daily_refresh_allowed_date(p_date, p_slot) or coalesce(p_generation, -1) < 0
    or jsonb_typeof(p_primary) is distinct from 'array' or jsonb_typeof(p_discoveries) is distinct from 'array'
    or p_source is null or p_source not in ('ai', 'fallback', 'exhausted')
    or coalesce(p_scope, '') !~ '^[a-f0-9]{64}$' then
    raise exception 'invalid' using errcode = '22023';
  end if;
  if jsonb_array_length(p_primary) > 10 or jsonb_array_length(p_discoveries) > 5
    or octet_length((p_primary || p_discoveries)::text) > 32768
    or exists (select 1 from jsonb_array_elements(p_primary || p_discoveries) pick
      where jsonb_typeof(pick->'family') is distinct from 'string'
        or jsonb_typeof(pick->'dishId') is distinct from 'string'
        or jsonb_typeof(pick->'venueId') is distinct from 'string'
        or char_length(btrim(pick->>'family')) not between 1 and 200
        or char_length(btrim(pick->>'dishId')) not between 1 and 100
        or char_length(btrim(pick->>'venueId')) not between 1 and 100
        or (pick ? 'reason' and (jsonb_typeof(pick->'reason') is distinct from 'string'
          or char_length(pick->>'reason') > 1000))
        or (pick ? 'locale' and (jsonb_typeof(pick->'locale') is distinct from 'string'
          or pick->>'locale' not in ('fr', 'vi'))))
    or (select count(distinct pick->>'family') from jsonb_array_elements(p_primary || p_discoveries) pick)
      <> jsonb_array_length(p_primary || p_discoveries) then
    raise exception 'invalid' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('helpeat-daily:' || actor::text, 0));
  select * into saved from private.helpeat_daily_refreshes r
  where r.user_id = actor and r.target_date = p_date and r.meal_slot = p_slot;
  if saved.user_id is null or saved.generation <> p_generation or saved.pending_since is null
    or saved.writer_token is distinct from p_writer_token
    or exists (select 1 from private.helpeat_erasure_guard g
      where g.subject_hash = encode(sha256(convert_to(actor::text, 'UTF8')), 'hex') and g.until_at > instant) then
    return private.helpeat_daily_refresh_metadata(saved) || jsonb_build_object('accepted', false);
  end if;

  -- Only a correction can retain a family already in the visible snapshot.
  -- A family retired by an earlier refresh cannot enter either list again.
  if exists (select 1 from jsonb_array_elements(p_primary || p_discoveries) pick
    where pick->>'family' = any(saved.excluded_families) and (saved.manual or not exists (
      select 1 from jsonb_array_elements(saved.primary_picks || saved.discovery_picks) current_pick
      where current_pick->>'family' = pick->>'family'))) then
    raise exception 'invalid' using errcode = '22023';
  end if;

  if jsonb_array_length(p_discoveries) > 0 then
    perform pg_advisory_xact_lock(hashtextextended('helpeat-discovery:' || actor::text, 0));
    existing_placements := private.helpeat_discovery_placements(actor, p_date);
    discovery_write := private.helpeat_save_discovery_selection(p_date, p_slot, (
      select jsonb_agg(jsonb_build_object('mainDish', pick->>'family', 'dishId', pick->>'dishId') order by position)
      from jsonb_array_elements(p_discoveries) with ordinality picks(pick, position)
    ), jsonb_array_length(existing_placements));
    if not (discovery_write->>'accepted')::boolean then
      return private.helpeat_daily_refresh_metadata(saved)
        || (discovery_write - 'accepted') || jsonb_build_object('accepted', false);
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('dishId', pick->>'dishId',
    'venueId', pick->>'venueId', 'family', pick->>'family', 'reason', pick->>'reason', 'locale', pick->>'locale'))
    order by position), '[]'::jsonb)
    into clean_primary from jsonb_array_elements(p_primary) with ordinality picks(pick, position);
  select coalesce(jsonb_agg(jsonb_build_object('dishId', pick->>'dishId', 'venueId', pick->>'venueId',
    'family', pick->>'family') order by position), '[]'::jsonb)
    into clean_discoveries from jsonb_array_elements(p_discoveries) with ordinality picks(pick, position);

  update private.helpeat_daily_refreshes r set primary_picks = clean_primary, discovery_picks = clean_discoveries,
    source = p_source, scope = p_scope, manual = false, pending_since = null, writer_token = null
  where r.user_id = actor and r.target_date = p_date and r.meal_slot = p_slot returning * into saved;
  return private.helpeat_daily_refresh_metadata(saved)
    || coalesce(discovery_write - 'accepted', '{}'::jsonb) || jsonb_build_object('accepted', true);
end;
$$;

create function public.helpeat_daily_refresh_claim(p_user uuid, p_date date, p_slot text, p_generation integer)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if p_user is null or not private.helpeat_daily_refresh_allowed_date(p_date, p_slot) or coalesce(p_generation, -1) < 0 then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('helpeat-daily:' || p_user::text, 0));
  update private.helpeat_daily_refreshes r set provider_claimed = true
  where r.user_id = p_user and r.target_date = p_date and r.meal_slot = p_slot and r.generation = p_generation
    and (r.manual or r.generation = 0) and not r.provider_claimed
    and r.pending_since > statement_timestamp() - interval '2 minutes';
  return found;
end;
$$;

create function public.helpeat_daily_refresh_state(p_date date, p_slot text, p_summary boolean default false)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.helpeat_daily_refresh_state(p_date, p_slot, p_summary) $$;

create function public.helpeat_daily_refresh_begin(p_date date, p_slot text, p_expected integer,
  p_manual boolean default true, p_scope text default null)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.helpeat_daily_refresh_begin(p_date, p_slot, p_expected, p_manual, p_scope) $$;

create function public.helpeat_daily_refresh_finish(p_date date, p_slot text, p_generation integer,
  p_primary jsonb, p_discoveries jsonb, p_source text, p_scope text, p_writer_token uuid default null)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.helpeat_daily_refresh_finish(p_date, p_slot, p_generation, p_primary, p_discoveries,
  p_source, p_scope, p_writer_token) $$;

revoke all on function private.helpeat_daily_refresh_metadata(private.helpeat_daily_refreshes),
  private.helpeat_previous_confirmed_meal(uuid,date,text), private.helpeat_daily_refresh_allowed_date(date,text),
  private.helpeat_daily_refresh_state(date,text,boolean), public.helpeat_daily_refresh_state(date,text,boolean),
  private.helpeat_daily_refresh_begin(date,text,integer,boolean,text), public.helpeat_daily_refresh_begin(date,text,integer,boolean,text),
  private.helpeat_daily_refresh_finish(date,text,integer,jsonb,jsonb,text,text,uuid),
  public.helpeat_daily_refresh_finish(date,text,integer,jsonb,jsonb,text,text,uuid),
  public.helpeat_daily_refresh_claim(uuid,date,text,integer)
from public, anon, authenticated, service_role;

grant execute on function private.helpeat_daily_refresh_state(date,text,boolean), public.helpeat_daily_refresh_state(date,text,boolean),
  private.helpeat_daily_refresh_begin(date,text,integer,boolean,text), public.helpeat_daily_refresh_begin(date,text,integer,boolean,text),
  private.helpeat_daily_refresh_finish(date,text,integer,jsonb,jsonb,text,text,uuid),
  public.helpeat_daily_refresh_finish(date,text,integer,jsonb,jsonb,text,text,uuid)
to authenticated;
grant execute on function public.helpeat_daily_refresh_claim(uuid,date,text,integer) to service_role;

do $erasure$
declare
  definition text := pg_get_functiondef('private.helpeat_erase_own_data()'::regprocedure);
  anchor constant text := 'delete from private.helpeat_daily_ai_runs where user_id = owner_id;';
begin
  if length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'HELPEAT_ERASURE_FLOW_CHANGED';
  end if;
  execute replace(definition, anchor,
    'delete from private.helpeat_daily_refreshes where user_id = owner_id;' || chr(10) || '  ' || anchor);
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('helpeat-daily-refresh-cleanup', '40 19 * * *',
      'delete from private.helpeat_daily_refreshes where target_date < '
      || '(statement_timestamp() at time zone ''Asia/Ho_Chi_Minh'')::date - 7');
  end if;
end;
$erasure$;

notify pgrst, 'reload schema';
commit;
