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

-- Share the same offers with the application and administration. The only
-- catalogue change here is to let allowlisted HOME Reviews admins read it.
CREATE OR REPLACE FUNCTION private.helpeat_read_catalog()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result jsonb;
begin
  if public.helpeat_google_user() is null and not private.home_reviews_is_platform_admin() then
    raise exception 'HELPEAT_CATALOG_AUTH_REQUIRED' using errcode = '42501';
  end if;

  with places as (
    select e.id, e.organization_id, t.scope, t.published_source_run, p.specialty_id, p.specialty_origin,
      case when p.specialty_id is null and p.specialty_origin='automatic'
        and r.contract in ('menu-dish-ai-v11','menu-dish-ai-v12')
        and t.published_id=t.run_id and t.published_source_run is not distinct from t.source_run
        and private.dish_phrase(e.name,r.result#>>'{nameSpecialtyProposal,nameEvidence}')
        -- Keep an explicit manual removal authoritative.
        and not exists (
          select 1 from private.restaurant_dishes a
          join private.dish_names n on n.id=a.dish_id
          where a.scope=t.scope and a.origin='manual' and not a.enabled
            and n.key=private.dish_key(r.result#>>'{nameSpecialtyProposal,name}')
        )
        then nullif(btrim(r.result#>>'{nameSpecialtyProposal,name}'),'') end as name_specialty,
      coalesce(nullif(btrim(g.profile#>>'{identity,name}'), ''), e.name) as name,
      coalesce(nullif(btrim(g.profile#>>'{identity,city}'), ''),
        private.helpeat_zone_from_saved_address(e.address)) as zone,
      coalesce(nullif(btrim(g.profile#>>'{identity,address}'), ''), e.address) as address,
      case when jsonb_typeof(g.profile#>'{identity,coordinates,latitude}') = 'number'
        then (g.profile#>>'{identity,coordinates,latitude}')::numeric end as latitude,
      case when jsonb_typeof(g.profile#>'{identity,coordinates,longitude}') = 'number'
        then (g.profile#>>'{identity,coordinates,longitude}')::numeric end as longitude,
      case when e.google_maps_url ~ '^https://(www[.]google[.]com/maps/|maps[.]app[.]goo[.]gl/)'
        then e.google_maps_url end as maps_url,
      case when e.photo_url ~ '^https://[A-Za-z0-9.-]+/[^?#[:space:]]+$' then e.photo_url end as photo_url,
      g.profile#>'{hours,weekly}' as weekly_hours
    from private.menu_dish_ai_targets t
    join private.menu_dish_ai_runs r on r.id = t.published_id and r.status = 'succeeded'
    join public.establishments e on e.id = t.establishment_id and e.active and e.place_id = r.place_id
    left join private.restaurant_dish_profiles p on p.scope = t.scope
    left join private.google_place_profiles g on g.establishment_id = e.id and g.organization_id = e.organization_id
      and g.profile#>>'{identity,cid}' = e.google_id and g.profile#>>'{identity,place_id}' = e.place_id
    where r.result#>>'{restaurant_type,value}' = 'street_food'
      and t.scope = private.dish_scope(e.id)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'name', p.name, 'zone', p.zone, 'address', p.address,
    'venueType', 'street_food', 'photoUrl', p.photo_url, 'specialty', dishes.specialty,
    'specialtySource', case when dishes.specialty is not null
      then case when p.specialty_origin='manual' then 'manual' else 'menu' end end,
    'nameSpecialty', case when p.name_specialty is not null then jsonb_build_object(
      'id', 'name-'||encode(sha256(convert_to(private.dish_key(p.name_specialty),'UTF8')),'hex'),
      'name', p.name_specialty, 'source', 'restaurant_name'
    ) end,
    'latitude', p.latitude, 'longitude', p.longitude, 'mapsUrl', p.maps_url,
    'homeScore', score.global_score, 'homeScoreMax', 6, 'hours', hours.value,
    'dishes', coalesce(dishes.value,'[]'::jsonb)
  ) order by p.id), '[]'::jsonb)
  into result
  from places p
  left join lateral (
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'name', d.name, 'enabled', true,
      'source', case when a.origin='manual' then 'manual' else 'menu' end,
      'priceVnd', price.low, 'maxPriceVnd', price.high,
      'imageUrl', image.image_url, 'imageSource', image.image_source
    ) order by (d.id = p.specialty_id) desc nulls last, d.name, d.id) as value,
      max(d.name) filter (where d.id = p.specialty_id) as specialty
    from private.restaurant_dishes a
    join private.dish_names d on d.id = a.dish_id
    left join private.dish_images image on image.dish_id=d.id and image.image_url is not null
    left join lateral (
      select min(amount) as low, max(amount) as high
      from (
        select case when jsonb_typeof(m.original->'price') = 'number'
          then (m.original->>'price')::numeric end as amount
        from private.dish_menu_evidence m
        where m.scope = p.scope and m.run_id = p.published_source_run
          and m.dish_id = d.id and m.decision = 'associated' and m.original->>'currency' = 'VND'
      ) v where amount > 0
    ) price on true
    where a.scope = p.scope and a.enabled
  ) dishes on true
  left join lateral (
    select s.global_score
    from public.restaurant_recommendation_sheets s
    where s.establishment_id = p.id and s.organization_id = p.organization_id
      and not s.stale and s.global_score is not null
    order by s.report_generated_at desc nulls last, s.language
    limit 1
  ) score on true
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object(
      'day', day->'day', 'status', day->'status',
      'intervals', (select coalesce(jsonb_agg(jsonb_build_object('start', w->'start', 'end', w->'end')), '[]'::jsonb)
        from jsonb_array_elements(case when jsonb_typeof(day->'intervals') = 'array'
          then day->'intervals' else '[]'::jsonb end) w)
    ) order by day->'day'), '[]'::jsonb) as value
    from jsonb_array_elements(case when jsonb_typeof(p.weekly_hours) = 'array'
      then p.weekly_hours else '[]'::jsonb end) day
    where day->>'status' in ('parsed', 'closed')
  ) hours
  where dishes.value is not null or p.name_specialty is not null;

  return jsonb_build_object('source', 'HOME Reviews', 'version', 1, 'restaurants', result);
end;
$function$;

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
  primary key (user_id, target_date, slot, dish_id, venue_id)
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
      select v.* into chosen from private.helpeat_recommendation_views v
      where v.user_id=actor and v.target_date=origin_date and v.slot=p_suggestion->>'slot'
        and v.venue_id::text=p_suggestion->>'venue' and v.dish_id=p_suggestion->>'dish'
        and exists (select 1 from unnest(p_dishes) d where private.dish_key(d)=v.dish_key);
      if found then
        -- A single journal item cannot confirm the same dish at two addresses.
        update private.helpeat_recommendation_views v set meal_id=null
        where v.user_id=actor and v.meal_id=saved and v.dish_key=chosen.dish_key;
        update private.helpeat_recommendation_views v
        set selected_at=coalesce(v.selected_at,statement_timestamp()), meal_id=saved
        where v.user_id=actor and v.target_date=chosen.target_date and v.slot=chosen.slot
          and v.venue_id=chosen.venue_id and v.dish_id=chosen.dish_id;
      end if;
    end if;
  end if;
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
create or replace function private.helpeat_erase_own_data()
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

  delete from private.helpeat_recommendation_views where user_id = owner_id;
  delete from private.helpeat_daily_ai_runs where user_id = owner_id;
  delete from public.helpeat_meals where user_id = owner_id;
  delete from public.helpeat_notification_settings where user_id = owner_id;
  delete from public.helpeat_profiles where user_id = owner_id;
end;
$$;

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
