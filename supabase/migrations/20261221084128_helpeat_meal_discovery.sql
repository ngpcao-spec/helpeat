begin;

create table private.helpeat_discoveries (
  user_id uuid not null references auth.users(id) on delete cascade,
  target_date date not null,
  meal_slot text not null check (meal_slot in ('breakfast', 'lunch', 'dinner')),
  main_dish text not null check (char_length(btrim(main_dish)) between 1 and 200),
  dish_id text not null check (char_length(btrim(dish_id)) between 1 and 100),
  position integer not null check (position > 0),
  shown_on date,
  primary key (user_id, target_date, main_dish),
  unique (user_id, target_date, position),
  check (shown_on is null or shown_on in (target_date - 1, target_date))
);
create index helpeat_discoveries_target_date on private.helpeat_discoveries (target_date);
alter table private.helpeat_discoveries enable row level security;
revoke all on private.helpeat_discoveries from public, anon, authenticated, service_role;
create policy helpeat_discoveries_owner on private.helpeat_discoveries to authenticated
  using (user_id = (select public.helpeat_google_user()))
  with check (user_id = (select public.helpeat_google_user()));

-- The number of full local calendar days following an impression.
create function private.helpeat_discovery_cooldown_days()
returns integer language sql immutable set search_path = ''
as $$ select 7 $$;

create function private.helpeat_discovery_placements(p_actor uuid, p_date date)
returns jsonb language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('mainDish', d.main_dish, 'dishId', d.dish_id,
    'meal', d.meal_slot, 'position', d.position) order by d.position), '[]'::jsonb)
  from private.helpeat_discoveries d
  where d.user_id = p_actor and d.target_date = p_date
$$;

-- The upcoming meal can switch to tomorrow's breakfast before midnight.
-- Reserve families across both dates while those lists can share a local day.
create function private.helpeat_discovery_blockers(p_actor uuid, p_date date, p_today date)
returns jsonb language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(d.main_dish order by d.position), '[]'::jsonb)
  from private.helpeat_discoveries d
  where d.user_id = p_actor
    and d.target_date = case when p_date = p_today then p_today + 1 else p_today end
$$;

create function private.helpeat_discovery_state(p_date date)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := public.helpeat_google_user();
  today date := (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
  cooldown_days integer := private.helpeat_discovery_cooldown_days();
  history jsonb;
  consumed jsonb;
begin
  if actor is null then raise exception 'signInRequired' using errcode = '42501'; end if;
  if p_date is null or p_date not between today and today + 1 then
    raise exception 'invalid' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('mainDish', h.main_dish, 'date', h.shown_on, 'meal', h.meal_slot)
    order by h.main_dish, h.meal_slot), '[]'::jsonb) into history
  from (
    select d.main_dish, d.meal_slot, max(d.shown_on) as shown_on
    from private.helpeat_discoveries d
    where d.user_id = actor and d.target_date between today - cooldown_days and today + 1
      and d.shown_on between today - cooldown_days and today
    group by d.main_dish, d.meal_slot
  ) h;

  -- Lifetime counts distinguish never eaten from occasional. The recent
  -- count uses the same confirmed 180-day window as helpeat_habits().
  with confirmed as (
    select m.id, m.meal_date, i.name, private.dish_key(i.name) as dish_key,
      3 * (today - m.meal_date) + case m.meal_slot when 'breakfast' then 0 when 'lunch' then 1 else 2 end as meal_key
    from public.helpeat_meals m
    join public.helpeat_meal_items i on i.user_id = m.user_id and i.meal_id = m.id
    where m.user_id = actor and m.status = 'confirmed' and m.meal_date <= today
  ), attributed as (
    select distinct on (i.meal_id, i.dish_key) i.meal_id, i.dish_key, i.dish_id
    from private.helpeat_recommendation_views i
    where i.user_id = actor and i.meal_id is not null and i.selected_at is not null
    order by i.meal_id, i.dish_key, i.selected_at desc, i.venue_id
  ), digest as (
    select min(c.name) as name, v.dish_id,
      count(distinct c.id) as count,
      count(distinct c.id) filter (where c.meal_date >= today - 179) as recent_count,
      array_agg(distinct c.meal_key order by c.meal_key) filter (where c.meal_date >= today - 179) as recent_meals
    from confirmed c
    left join attributed v on v.meal_id = c.id and v.dish_key = c.dish_key
    group by c.dish_key, v.dish_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('dishId', d.dish_id, 'name', d.name,
      'count', d.count, 'recentCount', d.recent_count, 'recentMeals', coalesce(d.recent_meals, '{}'::integer[]))
      order by d.name, d.dish_id), '[]'::jsonb)
    into consumed from digest d;

  return jsonb_build_object('date', p_date, 'today', today, 'cooldownDays', cooldown_days,
    'placements', private.helpeat_discovery_placements(actor, p_date),
    'blockers', private.helpeat_discovery_blockers(actor, p_date, today), 'history', history, 'consumed', consumed);
end;
$$;

create function private.helpeat_save_discovery_selection(p_date date, p_slot text, p_picks jsonb, p_expected integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.helpeat_google_user();
  today date := (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
  placements jsonb;
  blockers jsonb;
begin
  if actor is null then raise exception 'signInRequired' using errcode = '42501'; end if;
  if p_date is null or p_date not between today and today + 1
     or p_slot is null or p_slot not in ('breakfast', 'lunch', 'dinner')
     or p_expected is null or p_expected < 0
     or jsonb_typeof(p_picks) is distinct from 'array' then
    raise exception 'invalid' using errcode = '22023';
  end if;
  if jsonb_array_length(p_picks) not between 1 and 5 or octet_length(p_picks::text) > 8192
     or exists (select 1 from jsonb_array_elements(p_picks) p
       where jsonb_typeof(p->'mainDish') is distinct from 'string'
         or jsonb_typeof(p->'dishId') is distinct from 'string'
         or char_length(btrim(p->>'mainDish')) not between 1 and 200
         or char_length(btrim(p->>'dishId')) not between 1 and 100)
     or (select count(distinct p->>'mainDish') from jsonb_array_elements(p_picks) p)
        <> jsonb_array_length(p_picks) then
    raise exception 'invalid' using errcode = '22023';
  end if;

  -- A main dish retains its assignment even if it leaves the current search
  -- area, so a second device or a delayed impression cannot move it to a
  -- different slot. The append-only placement count is the write revision.
  perform pg_advisory_xact_lock(hashtextextended('helpeat-discovery:' || actor::text, 0));
  placements := private.helpeat_discovery_placements(actor, p_date);
  blockers := private.helpeat_discovery_blockers(actor, p_date, today);
  if p_expected <> jsonb_array_length(placements)
     or exists (select 1 from private.helpeat_erasure_guard g
       where g.subject_hash = encode(sha256(convert_to(actor::text, 'UTF8')), 'hex')
         and g.until_at > statement_timestamp())
     or exists (select 1 from jsonb_array_elements(p_picks) p where blockers ? (p->>'mainDish'))
     or exists (select 1 from private.helpeat_discoveries d
       where d.user_id = actor and d.target_date = p_date and d.meal_slot <> p_slot
         and d.main_dish in (select p->>'mainDish' from jsonb_array_elements(p_picks) p)) then
    return jsonb_build_object('accepted', false, 'placements', placements, 'blockers', blockers);
  end if;

  insert into private.helpeat_discoveries (user_id, target_date, meal_slot, main_dish, dish_id, position)
  select actor, p_date, p_slot, p.pick->>'mainDish', p.pick->>'dishId',
    p_expected + (row_number() over (order by p.ordinal))::integer
  from jsonb_array_elements(p_picks) with ordinality p(pick, ordinal)
  where not exists (select 1 from private.helpeat_discoveries d
    where d.user_id = actor and d.target_date = p_date and d.main_dish = p.pick->>'mainDish');

  return jsonb_build_object('accepted', true, 'placements', private.helpeat_discovery_placements(actor, p_date),
    'blockers', blockers);
end;
$$;

create function private.helpeat_record_discovery_views(p_date date, p_slot text, p_keys text[])
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.helpeat_google_user();
  today date := (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if actor is null then raise exception 'signInRequired' using errcode = '42501'; end if;
  if p_date is null or p_date not between today and today + 1
     or p_slot is null or p_slot not in ('breakfast', 'lunch', 'dinner')
     or coalesce(array_ndims(p_keys), 0) <> 1 or cardinality(p_keys) not between 1 and 5
     or exists (select 1 from unnest(p_keys) k where k is null or char_length(btrim(k)) not between 1 and 200) then
    raise exception 'invalid' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('helpeat-discovery:' || actor::text, 0));
  if exists (select 1 from private.helpeat_erasure_guard g
    where g.subject_hash = encode(sha256(convert_to(actor::text, 'UTF8')), 'hex')
      and g.until_at > statement_timestamp()) then return false; end if;

  update private.helpeat_discoveries d set shown_on = today
  where d.user_id = actor and d.target_date = p_date and d.meal_slot = p_slot
    and d.main_dish = any(p_keys) and (d.shown_on is null or d.shown_on < today);
  return true;
end;
$$;

create function public.helpeat_discovery_state(p_date date)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.helpeat_discovery_state(p_date) $$;

create function public.helpeat_save_discovery_selection(p_date date, p_slot text, p_picks jsonb, p_expected integer)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.helpeat_save_discovery_selection(p_date, p_slot, p_picks, p_expected) $$;

create function public.helpeat_record_discovery_views(p_date date, p_slot text, p_keys text[])
returns boolean language sql security invoker set search_path = ''
as $$ select private.helpeat_record_discovery_views(p_date, p_slot, p_keys) $$;

revoke all on function private.helpeat_discovery_cooldown_days(), private.helpeat_discovery_placements(uuid,date),
  private.helpeat_discovery_blockers(uuid,date,date),
  private.helpeat_discovery_state(date), public.helpeat_discovery_state(date),
  private.helpeat_save_discovery_selection(date,text,jsonb,integer), public.helpeat_save_discovery_selection(date,text,jsonb,integer),
  private.helpeat_record_discovery_views(date,text,text[]), public.helpeat_record_discovery_views(date,text,text[])
  from public, anon, authenticated, service_role;
grant execute on function private.helpeat_discovery_state(date), public.helpeat_discovery_state(date),
  private.helpeat_save_discovery_selection(date,text,jsonb,integer), public.helpeat_save_discovery_selection(date,text,jsonb,integer),
  private.helpeat_record_discovery_views(date,text,text[]), public.helpeat_record_discovery_views(date,text,text[])
  to authenticated;

do $erasure$
declare
  definition text := pg_get_functiondef('private.helpeat_erase_own_data()'::regprocedure);
  anchor constant text := 'delete from private.helpeat_daily_ai_runs where user_id = owner_id;';
begin
  if length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'HELPEAT_ERASURE_FLOW_CHANGED';
  end if;
  execute replace(definition, anchor,
    'perform pg_advisory_xact_lock(hashtextextended(''helpeat-discovery:'' || owner_id::text, 0));' || chr(10) || '  '
    || 'delete from private.helpeat_discoveries where user_id = owner_id;' || chr(10) || '  ' || anchor);
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('helpeat-discovery-cleanup', '35 19 * * *',
      'delete from private.helpeat_discoveries where target_date < '
      || '(statement_timestamp() at time zone ''Asia/Ho_Chi_Minh'')::date '
      || '- greatest(30, private.helpeat_discovery_cooldown_days())');
  end if;
end;
$erasure$;

notify pgrst, 'reload schema';
commit;
