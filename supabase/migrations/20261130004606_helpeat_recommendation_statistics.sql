begin;

-- Platform administrators are provisioned out of band; an organization role
-- alone must never grant visibility over all restaurants or Helpeat activity.
create table private.home_reviews_platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table private.home_reviews_platform_admins enable row level security;
revoke all on private.home_reviews_platform_admins from public, anon, authenticated, service_role;

create function private.home_reviews_is_platform_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.home_reviews_platform_admins a where a.user_id = auth.uid())
$$;

create function public.home_reviews_admin_access()
returns boolean language sql stable security invoker set search_path = ''
as $$ select private.home_reviews_is_platform_admin() $$;

revoke all on function private.home_reviews_is_platform_admin(), public.home_reviews_admin_access()
  from public, anon, authenticated, service_role;
grant usage on schema private to authenticated;
grant execute on function private.home_reviews_is_platform_admin(), public.home_reviews_admin_access() to authenticated;

-- Reuse the deployed catalogue projection, including its address fallback and
-- provenance. HOME platform operators can inspect it through the dashboard.
do $catalog$
declare
  definition text := pg_get_functiondef('private.helpeat_read_catalog()'::regprocedure);
  anchor constant text := 'if public.helpeat_google_user() is null then';
begin
  if length(definition) - length(replace(definition,anchor,'')) <> length(anchor) then
    raise exception 'ADMIN_CATALOG_ACCESS_CHANGED';
  end if;
  execute replace(definition,anchor,
    'if public.helpeat_google_user() is null and not private.home_reviews_is_platform_admin() then');
end;
$catalog$;

-- Keep Google authentication on the existing Helpeat entry point.
create or replace function public.helpeat_catalog()
returns jsonb language plpgsql stable set search_path = ''
as $$
begin
  if public.helpeat_google_user() is null then
    raise exception 'HELPEAT_CATALOG_AUTH_REQUIRED' using errcode = '42501';
  end if;
  return private.helpeat_read_catalog();
end;
$$;

create function private.helpeat_catalog_offers()
returns table (venue_id uuid, venue_name text, zone text, dish_id text, dish_key text, dish_name text, source text)
language sql stable set search_path = ''
as $$
  select (p->>'id')::uuid, p->>'name', coalesce(p->>'zone',''), d->>'id',
    private.dish_key(d->>'name'), d->>'name',
    case d->>'source' when 'restaurant_name' then 'restaurant_name' when 'manual' then 'manual' else 'menu' end
  from jsonb_array_elements(private.helpeat_read_catalog()->'restaurants') p
  cross join lateral (
    select value as d from jsonb_array_elements(p->'dishes') where value->>'enabled' = 'true'
    union all
    select p->'nameSpecialty' where p->'nameSpecialty'->>'source' = 'restaurant_name'
      and not exists (select 1 from jsonb_array_elements(p->'dishes') item
        where item->>'enabled' = 'true'
          and private.dish_key(item->>'name') = private.dish_key(p->'nameSpecialty'->>'name'))
  ) offers
$$;
revoke all on function private.helpeat_catalog_offers() from public, anon, authenticated, service_role;

create table private.helpeat_recommendation_views (
  user_id uuid not null references auth.users(id) on delete cascade,
  target_date date not null,
  slot text not null check (slot in ('breakfast','lunch','dinner')),
  venue_id uuid not null,
  venue_name text not null,
  zone text not null,
  dish_id text not null,
  dish_key text not null,
  dish_name text not null,
  source text not null check (source in ('menu','manual','restaurant_name')),
  shown_on date not null default ((statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date),
  selected_at timestamptz,
  meal_id uuid references public.helpeat_meals(id) on delete set null,
  primary key (user_id, target_date, slot, dish_key, venue_id)
);
create index helpeat_recommendation_views_date on private.helpeat_recommendation_views(shown_on);
create index helpeat_recommendation_views_meal on private.helpeat_recommendation_views(meal_id) where meal_id is not null;
alter table private.helpeat_recommendation_views enable row level security;
revoke all on private.helpeat_recommendation_views from public, anon, authenticated, service_role;

create function private.helpeat_record_recommendation_views(p_date date, p_slot text, p_pairs jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.helpeat_google_user();
  today date := (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if actor is null then raise exception 'signInRequired' using errcode = '42501'; end if;
  if p_date is null or p_date not between today and today + 1
     or p_slot is null or p_slot not in ('breakfast','lunch','dinner')
     or jsonb_typeof(p_pairs) is distinct from 'array' then return; end if;
  if jsonb_array_length(p_pairs) not between 1 and 3 or octet_length(p_pairs::text) > 1024 then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('helpeat-daily:' || actor::text, 0));
  if exists (select 1 from private.helpeat_erasure_guard g
    where g.subject_hash = encode(sha256(convert_to(actor::text, 'UTF8')), 'hex')
      and g.until_at > statement_timestamp()) then return; end if;
  if not exists (select 1 from jsonb_array_elements(p_pairs) pair
    where not exists (select 1 from private.helpeat_recommendation_views v
      where v.user_id=actor and v.target_date=p_date and v.slot=p_slot
        and v.dish_id=pair->>'dish' and v.venue_id::text=pair->>'venue')) then return; end if;

  -- Accept only current catalogue associations. Names, sources and locations
  -- are read from HOME Reviews, never from client event metadata.
  insert into private.helpeat_recommendation_views
    (user_id,target_date,slot,venue_id,venue_name,zone,dish_id,dish_key,dish_name,source)
  select actor,p_date,p_slot,o.venue_id,o.venue_name,o.zone,o.dish_id,o.dish_key,o.dish_name,o.source
  from private.helpeat_catalog_offers() o
  where exists (select 1 from jsonb_array_elements(p_pairs) p
    where p->>'dish'=o.dish_id and p->>'venue'=o.venue_id::text)
  on conflict do nothing;
end;
$$;

create function public.helpeat_record_recommendation_views(p_date date, p_slot text, p_pairs jsonb)
returns void language sql set search_path = ''
as $$ select private.helpeat_record_recommendation_views(p_date,p_slot,p_pairs) $$;

-- Wrap the regular journal save in the same transaction. A view can only be
-- linked to this user's saved meal containing that very dish. When a planned
-- meal is confirmed, its existing link is kept without copying the attribution
-- into the journal or attaching it to an unrelated replacement dish.
create function private.helpeat_save_recommended_meal(
  p_date date, p_slot text, p_status text, p_dishes text[], p_suggestion jsonb
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := public.helpeat_google_user();
  saved uuid;
  origin_date date;
  chosen private.helpeat_recommendation_views;
  today date := (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if actor is null then raise exception 'signInRequired' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('helpeat-daily:' || actor::text, 0));
  saved := public.helpeat_save_meal(p_date,p_slot,p_status,p_dishes);
  begin
    update private.helpeat_recommendation_views v set meal_id = null
      where v.user_id=actor and v.meal_id=saved
        and not exists (select 1 from unnest(p_dishes) d where private.dish_key(d)=v.dish_key);
    if p_suggestion is not null and jsonb_typeof(p_suggestion) = 'object' then
      -- The suggested next meal may be tomorrow; the user can instead record
      -- that dish as eaten today. Never accept a caller-supplied date cast.
      origin_date := case when p_suggestion->>'date' = (today + 1)::text then today + 1
        when p_suggestion->>'date' = today::text then today else null end;
      if (origin_date = p_date and p_suggestion->>'slot' = p_slot)
          or (p_status='confirmed' and origin_date=today+1 and p_date=today and p_slot='dinner') then
        -- The authenticated UI supplies an origin only for a visible daily card.
        -- If its impression has not reached the server yet, record it here in
        -- the same transaction with the canonical catalogue values and key.
        perform private.helpeat_record_recommendation_views(origin_date,p_suggestion->>'slot',
          jsonb_build_array(jsonb_build_object('venue',p_suggestion->>'venue','dish',p_suggestion->>'dish')));
        select v.* into chosen from private.helpeat_recommendation_views v
        where v.user_id=actor and v.target_date=origin_date and v.slot=p_suggestion->>'slot'
          and v.venue_id::text=p_suggestion->>'venue' and (v.dish_id=p_suggestion->>'dish' or exists (
            select 1 from private.helpeat_catalog_offers() o
            where o.venue_id=v.venue_id and o.dish_key=v.dish_key and o.dish_id=p_suggestion->>'dish'))
          and exists (select 1 from unnest(p_dishes) d where private.dish_key(d)=v.dish_key);
        if found then
          -- A single journal item cannot confirm the same dish at two addresses.
          update private.helpeat_recommendation_views v set meal_id=null
          where v.user_id=actor and v.meal_id=saved and v.dish_key=chosen.dish_key;
          update private.helpeat_recommendation_views v
          set selected_at=coalesce(v.selected_at,statement_timestamp()), meal_id=saved
          where v.user_id=actor and v.target_date=chosen.target_date and v.slot=chosen.slot
            and v.venue_id=chosen.venue_id and v.dish_key=chosen.dish_key;
        end if;
      end if;
    end if;
  exception when others then
    raise warning 'HELPEAT_RECOMMENDATION_ATTRIBUTION_FAILED (%)',sqlstate;
  end;
  return saved;
end;
$$;

create function public.helpeat_save_recommended_meal(
  p_date date, p_slot text, p_status text, p_dishes text[], p_suggestion jsonb default null
) returns uuid language sql set search_path = ''
as $$ select private.helpeat_save_recommended_meal(p_date,p_slot,p_status,p_dishes,p_suggestion) $$;

revoke all on function private.helpeat_record_recommendation_views(date,text,jsonb),
  public.helpeat_record_recommendation_views(date,text,jsonb),
  private.helpeat_save_recommended_meal(date,text,text,text[],jsonb),
  public.helpeat_save_recommended_meal(date,text,text,text[],jsonb)
  from public, anon, authenticated, service_role;
grant execute on function private.helpeat_record_recommendation_views(date,text,jsonb),
  public.helpeat_record_recommendation_views(date,text,jsonb),
  private.helpeat_save_recommended_meal(date,text,text,text[],jsonb),
  public.helpeat_save_recommended_meal(date,text,text,text[],jsonb) to authenticated;
-- Extend the existing privacy erasure transaction and keep its advisory lock
-- and cooldown, which also protect the view recorder against late requests.
do $erasure$
declare
  definition text := pg_get_functiondef('private.helpeat_erase_own_data()'::regprocedure);
  anchor constant text := 'delete from private.helpeat_daily_ai_runs where user_id = owner_id;';
begin
  if length(definition) - length(replace(definition,anchor,'')) <> length(anchor) then
    raise exception 'ADMIN_ERASURE_ROUTING_CHANGED';
  end if;
  execute replace(definition,anchor,
    'delete from private.helpeat_recommendation_views where user_id = owner_id;' || chr(10) || '  ' || anchor);
end;
$erasure$;

create function private.home_reviews_dish_statistics(
  p_from date, p_to date, p_zone text, p_venue uuid, p_source text,
  p_dish text, p_never boolean, p_offset integer
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare snapshot jsonb;
begin
  if not private.home_reviews_is_platform_admin() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
      or p_to < p_from or p_to - p_from > 365 or coalesce(p_offset,-1) not between 0 and 100000
      or (p_source is not null and p_source not in ('menu','manual','restaurant_name'))
      or length(p_zone) > 200 or length(p_dish) > 200 then
    raise exception 'ADMIN_INVALID_FILTER' using errcode='22023';
  end if;
  with catalog as materialized (select * from private.helpeat_catalog_offers()),
  bounds as (select min(shown_on) as since from private.helpeat_recommendation_views),
  views as materialized (
    select v.*, (m.id is not null and exists (
      select 1 from public.helpeat_meal_items i where i.meal_id=m.id and i.user_id=m.user_id
        and private.dish_key(i.name)=v.dish_key
    )) as confirmed
    from private.helpeat_recommendation_views v
    left join public.helpeat_meals m on m.id=v.meal_id and m.user_id=v.user_id and m.status='confirmed'
    where v.shown_on between p_from and p_to
      and (p_zone is null or v.zone=p_zone) and (p_venue is null or v.venue_id=p_venue)
      and (p_source is null or v.source=p_source) and (p_dish is null or v.dish_key=p_dish)
  ), groups as (
    select v.dish_key, min(v.dish_name) as name,
      case when p_dish is not null then v.venue_id end as venue_id,
      case when p_dish is not null then min(v.venue_name) end as venue_name,
      count(*) as offered, count(v.selected_at) as selected, count(*) filter (where confirmed) as confirmed
    from views v group by v.dish_key, case when p_dish is not null then v.venue_id end
  ), eligible as (
    select c.dish_key, min(c.dish_name) as name,
      case when p_dish is not null then c.venue_id end as venue_id,
      case when p_dish is not null then min(c.venue_name) end as venue_name,
      0::bigint as offered, 0::bigint as selected, 0::bigint as confirmed
    from catalog c where (p_zone is null or c.zone=p_zone) and (p_venue is null or c.venue_id=p_venue)
      and (p_source is null or c.source=p_source) and (p_dish is null or c.dish_key=p_dish)
      and not exists (select 1 from groups g where g.dish_key=c.dish_key
        and (p_dish is null or g.venue_id=c.venue_id))
    group by c.dish_key, case when p_dish is not null then c.venue_id end
  ), requested as (
    select * from groups where not p_never
    union all select * from eligible where p_never and (select since <= p_to from bounds)
  ), page as (
    select * from requested order by offered desc,name,dish_key,venue_id limit 50 offset p_offset
  ), zones as (
    select zone from catalog union select distinct zone from private.helpeat_recommendation_views
  ), venues as (
    select venue_id,min(venue_name) as name
    from (select venue_id,venue_name from catalog union
      select distinct venue_id,venue_name from private.helpeat_recommendation_views) options
    group by venue_id
  )
  select jsonb_build_object(
    'since',(select since from bounds),
    'periodObserved',coalesce((select since <= p_to from bounds),false),
    'rows',coalesce((select jsonb_agg(to_jsonb(page) order by offered desc,name,dish_key,venue_id) from page),'[]'),
    'total',(select count(*) from requested),
    'offered',(select count(*) from views),
    'selected',(select count(selected_at) from views),
    'confirmed',(select count(*) from views where confirmed),
    'zones',coalesce((select jsonb_agg(zone order by zone) from zones),'[]'),
    'venues',coalesce((select jsonb_agg(jsonb_build_object('id',venue_id,'name',name) order by name,venue_id) from venues),'[]')
  ) into snapshot;
  return snapshot;
end;
$$;

create function public.home_reviews_dish_statistics(
  p_from date, p_to date, p_zone text default null, p_venue uuid default null, p_source text default null,
  p_dish text default null, p_never boolean default false, p_offset integer default 0
) returns jsonb language sql stable set search_path = ''
as $$ select private.home_reviews_dish_statistics(p_from,p_to,p_zone,p_venue,p_source,p_dish,p_never,p_offset) $$;
revoke all on function private.home_reviews_dish_statistics(date,date,text,uuid,text,text,boolean,integer),
  public.home_reviews_dish_statistics(date,date,text,uuid,text,text,boolean,integer)
  from public, anon, authenticated, service_role;
grant execute on function private.home_reviews_dish_statistics(date,date,text,uuid,text,text,boolean,integer),
  public.home_reviews_dish_statistics(date,date,text,uuid,text,text,boolean,integer) to authenticated;

do $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('helpeat-recommendation-statistics-retention', '19 20 * * *',
      'delete from private.helpeat_recommendation_views where shown_on <
        (statement_timestamp() at time zone ''Asia/Ho_Chi_Minh'')::date - 365');
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
