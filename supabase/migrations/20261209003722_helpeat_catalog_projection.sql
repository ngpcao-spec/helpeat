begin;
set local lock_timeout = '3s';

-- Prices and labels share one pass over the authoritative V14 offers per scope.
create function private.helpeat_v14_offer_facts(p_scope text)
returns jsonb language sql stable set search_path = ''
as $$
  with facts as (
    select dish_id,
      count(*) filter (where offer->>'context' = 'base') as base_count,
      min((offer#>>'{price,byContext,general,minVnd}')::numeric) filter (where offer->>'context' = 'base') as low,
      max((offer#>>'{price,byContext,general,maxVnd}')::numeric) filter (where offer->>'context' = 'base') as high,
      min(offer->>'name') filter (where offer->>'context' = 'base') as base_label,
      case when count(*) filter (where offer->>'context' = 'general' and offer#>>'{price,amountVnd}' is null) = 0
        and count(distinct offer#>>'{price,amountVnd}') filter (where offer->>'context' = 'general') = 1
        then min((offer#>>'{price,amountVnd}')::numeric) filter (where offer->>'context' = 'general') end as general_price,
      case when count(*) = count(offer#>>'{variantOf,name}')
        and count(distinct offer#>>'{variantOf,name}') = 1 and count(distinct offer->>'name') = 1
        then jsonb_build_object('variantOf', min(offer#>>'{variantOf,name}'),
          'name', case when count(*) = count(offer->'dietaryLabel') and count(distinct offer->'display') = 1
            then min((offer->'display')::text)::jsonb else to_jsonb(min(offer->>'name')) end)
      end as variant
    from private.menu_v14_published_offers(p_scope)
    group by dish_id
  )
  select coalesce(jsonb_object_agg(dish_id, jsonb_build_object(
    'amount', case when base_count > 0 then low else general_price end,
    'ceiling', case when base_count > 0 then high else general_price end,
    'display_name', base_label, 'variant', variant
  )), '{}'::jsonb) from facts;
$$;

-- Keep the live builder for rollback. The worker uses this scoped equivalent.
create function private.helpeat_build_catalog_projection(p_ids uuid[])
returns jsonb language plpgsql stable set search_path = ''
as $$
declare
  result jsonb;
begin
  with places as materialized (
    select e.id, e.organization_id, t.scope, t.published_source_run, r.contract as menu_contract,
      case when p.specialty_origin='automatic' and p.specialty_evidence->>'reason'='restaurant_name' and not private.menu_v14_has_published_base(t.scope,p.specialty_id)
        then null else p.specialty_id end as specialty_id,
      p.specialty_origin, named.dish_id as name_specialty_id, documented.dish_id as menu_specialty_id,
      coalesce(named_dish.name, case when p.specialty_id is null and p.specialty_origin='automatic'
        and r.contract in ('menu-dish-ai-v11','menu-dish-ai-v12')
        and t.published_id=t.run_id and t.published_source_run is not distinct from t.source_run
        and private.dish_phrase(e.name,r.result#>>'{nameSpecialtyProposal,nameEvidence}')
        -- Keep an explicit manual removal authoritative.
        and not exists (
          select 1 from private.restaurant_dishes a
          join private.dish_names n on n.id=a.dish_id
          where a.scope=t.scope and a.origin='manual' and not a.enabled
            and (n.key=private.dish_key(r.result#>>'{nameSpecialtyProposal,name}')
              or private.dish_key(r.result#>>'{nameSpecialtyProposal,name}')=any(n.aliases))
        )
        then nullif(btrim(r.result#>>'{nameSpecialtyProposal,name}'),'') end) as name_specialty,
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
    left join private.current_named_restaurant_specialties named on named.scope=t.scope and not private.menu_v14_has_published_base(t.scope,p.specialty_id)
    left join private.published_menu_restaurant_specialties documented on documented.scope=t.scope
    left join private.dish_names named_dish on named_dish.id=named.dish_id
    left join private.google_place_profiles g on g.establishment_id = e.id and g.organization_id = e.organization_id
      and g.profile#>>'{identity,cid}' = e.google_id and g.profile#>>'{identity,place_id}' = e.place_id
    where r.result#>>'{restaurant_type,value}' = 'street_food'
      and t.scope = private.dish_scope(e.id)
      and (p_ids is null or e.id = any(p_ids))
  ), v14_facts as materialized (
    select s.scope, private.helpeat_v14_offer_facts(s.scope) as facts
    from (select distinct scope from places where menu_contract = 'menu-dish-ai-v14') s
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'name', p.name, 'zone', p.zone, 'address', p.address,
    'venueType', 'street_food', 'photoUrl', p.photo_url, 'specialty', dishes.specialty,
    'specialtySource', case when dishes.specialty is not null
      then case when p.specialty_origin='manual' then 'manual' else 'menu' end end,
    'nameSpecialty', case when p.name_specialty is not null then jsonb_build_object(
      'id', coalesce(p.name_specialty_id::text, legacy_dish.id::text,
        'name-'||encode(sha256(convert_to(private.dish_key(p.name_specialty),'UTF8')),'hex')),
      'name', coalesce(legacy_dish.name,p.name_specialty), 'source', 'restaurant_name',
      'imageUrl', name_image.image_url, 'imageSource', name_image.image_source
    ) end,
    'latitude', p.latitude, 'longitude', p.longitude, 'mapsUrl', p.maps_url,
    'hours', hours.value,
    'dishes', coalesce(dishes.value,'[]'::jsonb)
  ) order by p.id), '[]'::jsonb)
  into result
  from places p
  left join lateral (
    select d.id,d.name from private.dish_names d
    where p.name_specialty_id is null and p.name_specialty is not null
      and (d.key=private.dish_key(p.name_specialty) or private.dish_key(p.name_specialty)=any(d.aliases))
    order by (d.key=private.dish_key(p.name_specialty)) desc,d.key
    limit 1
  ) legacy_dish on true
  left join private.dish_images name_image on name_image.dish_id=coalesce(p.name_specialty_id,legacy_dish.id)
    and name_image.image_url is not null
  left join v14_facts facts on facts.scope = p.scope
   left join lateral (
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'name', coalesce(v14_price.display_name,d.name), 'enabled', true,
      'source', case when a.origin='manual' then 'manual' else 'menu' end,
      'priceVnd',case when p.menu_contract='menu-dish-ai-v14' then v14_price.amount else price.low end,
      'maxPriceVnd',case when p.menu_contract='menu-dish-ai-v14' then v14_price.ceiling else price.high end,
      'imageUrl', image.image_url, 'imageSource', image.image_source
    ) || coalesce(nullif(facts.facts->d.id::text->'variant','null'::jsonb),'{}'::jsonb)
      || case when a.origin='specialty_fallback' and p.menu_contract='menu-dish-ai-v14'
        then '{"specialtyFallback":true}'::jsonb else '{}'::jsonb end order by (d.id = p.specialty_id) desc nulls last, d.name, d.id) as value,
      max(coalesce(v14_price.display_name,d.name)) filter (where d.id = p.specialty_id) as specialty
    from (
      select a.dish_id,a.origin from private.restaurant_dishes a where a.scope=p.scope and a.enabled
      union all
      select p.menu_specialty_id,'specialty_fallback' where p.menu_specialty_id is not null
        and not exists(select 1 from private.restaurant_dishes a
          where a.scope=p.scope and a.dish_id=p.menu_specialty_id and a.enabled)
    ) a
    join private.dish_names d on d.id = a.dish_id
    left join private.dish_images image on image.dish_id=d.id and image.image_url is not null
    left join lateral (
      select min(amount) as low, max(amount) as high
      from (
        select case when jsonb_typeof(m.original->'price') = 'number'
          then (m.original->>'price')::numeric end as amount
        from private.dish_menu_evidence m
        where p.menu_contract is distinct from 'menu-dish-ai-v14'
          and m.scope = p.scope and m.run_id = p.published_source_run
          and m.dish_id = d.id and m.decision = 'associated' and m.original->>'currency' = 'VND'
      ) v where amount > 0
    ) price on p.menu_contract is distinct from 'menu-dish-ai-v14'
    left join lateral (
      select (facts.facts->d.id::text->>'amount')::numeric as amount,
        (facts.facts->d.id::text->>'ceiling')::numeric as ceiling,
        facts.facts->d.id::text->>'display_name' as display_name
    ) v14_price on true
    where a.dish_id is distinct from coalesce(p.name_specialty_id,legacy_dish.id)
  ) dishes on true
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

  return private.helpeat_add_review_ratings(private.helpeat_menu_cleanup_read(
    jsonb_build_object('source', 'HOME Reviews', 'version', 1, 'restaurants', result), 'daily'));
end;
$$;

create table private.helpeat_catalog_projection (
  establishment_id uuid primary key,
  place_id text,
  payload jsonb not null
);
create table private.helpeat_catalog_publication (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  revision bigint not null default 0,
  reconciled_at timestamptz
);
insert into private.helpeat_catalog_publication default values;

create sequence private.helpeat_catalog_change_seq;
create table private.helpeat_catalog_changes (
  establishment_id uuid primary key,
  change_id bigint not null default nextval('private.helpeat_catalog_change_seq'),
  changed_at timestamptz not null default statement_timestamp()
);

-- Publish a whole batch in one transaction. Source writes only queue work and
-- never acquire the worker advisory lock. Keep any event received during the build.
create function private.helpeat_refresh_catalog_projection(p_force boolean default false)
returns integer language plpgsql set search_path = ''
as $$
declare
  state private.helpeat_catalog_publication;
  taken jsonb;
  affected uuid[];
  full_build boolean;
  replacement jsonb;
  source_identities jsonb;
  removed integer;
  written integer;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('helpeat-catalog-projection', 0)) then return 0; end if;
  select * into state from private.helpeat_catalog_publication;
  if not state.enabled and not p_force then return 0; end if;
  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) into taken from private.helpeat_catalog_changes q;
  full_build := p_force or state.reconciled_at is null
    or state.reconciled_at < statement_timestamp() - interval '6 hours'
    or exists (select 1 from jsonb_to_recordset(taken) q(establishment_id uuid)
      where q.establishment_id = '00000000-0000-0000-0000-000000000000');
  if not full_build then
    select array_agg(q.establishment_id) into affected
    from jsonb_to_recordset(taken) q(establishment_id uuid);
    if affected is null then return 0; end if;
    -- A cleanup experiment becomes eligible only while both lots are valid.
    select array_agg(distinct id) into affected from (
      select unnest(affected) as id
      union all
      select partner.establishment_id from private.helpeat_menu_cleanup_lots l
      join private.helpeat_menu_cleanup_lots partner on partner.batch_id = l.batch_id
      where l.establishment_id = any(affected)
    ) peers;
  end if;

  select private.helpeat_build_catalog_projection(affected)->'restaurants',
    jsonb_object_agg(e.id, e.place_id) into replacement, source_identities
  from public.establishments e where e.active and (full_build or e.id = any(affected));
  delete from private.helpeat_catalog_projection p
    where (full_build or p.establishment_id = any(affected))
      and not exists (select 1 from jsonb_array_elements(replacement) v
        where (v->>'id')::uuid = p.establishment_id);
  get diagnostics removed = row_count;

  insert into private.helpeat_catalog_projection as p (establishment_id, place_id, payload)
    select e.id, e.place_id, v from jsonb_array_elements(replacement) v
    join public.establishments e on e.id = (v->>'id')::uuid and e.active
      and e.place_id is not distinct from (source_identities->>e.id::text)
    on conflict (establishment_id) do update set place_id = excluded.place_id, payload = excluded.payload
      where (p.place_id, p.payload) is distinct from (excluded.place_id, excluded.payload);
  get diagnostics written = row_count;

  if full_build or removed + written > 0 then
    update private.helpeat_catalog_publication set
      revision = revision + case when removed + written > 0 or reconciled_at is null then 1 else 0 end,
      reconciled_at = case when full_build then statement_timestamp() else reconciled_at end;
  end if;
  delete from private.helpeat_catalog_changes q using jsonb_to_recordset(taken) v(establishment_id uuid, change_id bigint)
    where q.establishment_id = v.establishment_id and q.change_id = v.change_id;
  return removed + written;
end;
$$;

-- Filtering against the current venue identity prevents a disabled or replaced
-- restaurant from surviving until the next publication. Including these IDs
-- in the revision also invalidates client and preparation caches immediately.
create function private.helpeat_catalog_revision()
returns text language sql stable set search_path = ''
as $$
  select s.revision::text || ':' || md5(coalesce((
    select string_agg(p.establishment_id::text, ',' order by p.establishment_id)
    from private.helpeat_catalog_projection p left join public.establishments e
      on e.id = p.establishment_id and e.active and e.place_id is not distinct from p.place_id
    where e.id is null
  ), ''))
  from private.helpeat_catalog_publication s where s.enabled and s.reconciled_at is not null;
$$;

create function private.helpeat_projected_catalog()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('source', 'HOME Reviews', 'version', 1, 'restaurants',
    coalesce(jsonb_agg(p.payload order by p.establishment_id), '[]'::jsonb))
  from private.helpeat_catalog_projection p join public.establishments e
    on e.id = p.establishment_id and e.active and e.place_id is not distinct from p.place_id;
$$;

-- Switch the reader atomically. A reactivation always rebuilds from the
-- current HOME Reviews source before making the projection visible.
create function private.helpeat_set_catalog_projection(p_enabled boolean)
returns bigint language plpgsql set search_path = ''
as $$
declare
  published_revision bigint;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('helpeat-catalog-projection', 0)) then
    raise exception 'HELPEAT_CATALOG_REBUILD_RUNNING' using errcode = '55P03';
  end if;
  if p_enabled then
    perform private.helpeat_refresh_catalog_projection(true);
    update private.helpeat_catalog_publication set enabled = true returning revision into published_revision;
  else
    update private.helpeat_catalog_publication set enabled = false, reconciled_at = null
      returning revision into published_revision;
  end if;
  return published_revision;
end;
$$;
revoke all on function private.helpeat_set_catalog_projection(boolean) from public, anon, authenticated, service_role;

create or replace function private.helpeat_read_rated_catalog()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if public.helpeat_google_user() is null then
    raise exception 'HELPEAT_CATALOG_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if private.helpeat_catalog_revision() is not null then return private.helpeat_projected_catalog(); end if;
  return private.helpeat_add_review_ratings(private.helpeat_read_catalog());
end;
$$;

create function private.helpeat_check_catalog(p_revision text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  current_revision text;
begin
  if public.helpeat_google_user() is null then
    raise exception 'HELPEAT_CATALOG_AUTH_REQUIRED' using errcode = '42501';
  end if;
  current_revision := private.helpeat_catalog_revision();
  return jsonb_build_object('revision', current_revision, 'catalog', case
    when current_revision is null then private.helpeat_read_rated_catalog()
    when current_revision is distinct from p_revision then private.helpeat_projected_catalog() end);
end;
$$;

create function public.helpeat_catalog_state(p_revision text default null)
returns jsonb language sql stable set search_path = ''
as $$ select private.helpeat_check_catalog(p_revision) $$;

revoke all on function private.helpeat_v14_offer_facts(text), private.helpeat_build_catalog_projection(uuid[]),
  private.helpeat_refresh_catalog_projection(boolean), private.helpeat_catalog_revision(), private.helpeat_projected_catalog(),
  private.helpeat_check_catalog(text), public.helpeat_catalog_state(text)
  from public, anon, authenticated, service_role;
grant execute on function private.helpeat_check_catalog(text), public.helpeat_catalog_state(text) to authenticated;

revoke all on private.helpeat_catalog_projection, private.helpeat_catalog_publication,
  private.helpeat_catalog_changes
  from public, anon, authenticated, service_role;
revoke all on sequence private.helpeat_catalog_change_seq from public, anon, authenticated, service_role;
alter table private.helpeat_catalog_projection enable row level security;
alter table private.helpeat_catalog_publication enable row level security;
alter table private.helpeat_catalog_changes enable row level security;

create function private.helpeat_queue_catalog_changes()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  rows_sql text;
  affected_sql text;
  kind text := tg_argv[0];
begin
  -- Record changes even with the direct reader enabled so transactions
  -- concurrent with a reactivation are picked up by the next refresh.
  -- Transition relations keep a bulk import to one queue write per venue.
  if tg_op = 'UPDATE' and kind = 'reviews' then
    rows_sql := 'select o.establishment_id from old_rows o left join new_rows n using(id)
        where (o.rating,o.establishment_id,o.organization_id) is distinct from (n.rating,n.establishment_id,n.organization_id)
      union select n.establishment_id from new_rows n left join old_rows o using(id)
        where (o.rating,o.establishment_id,o.organization_id) is distinct from (n.rating,n.establishment_id,n.organization_id)';
  elsif tg_op = 'UPDATE' and kind = 'image' then
    rows_sql := 'select o.dish_id from old_rows o left join new_rows n using(dish_id)
        where (o.image_url,o.image_source) is distinct from (n.image_url,n.image_source)
      union select n.dish_id from new_rows n left join old_rows o using(dish_id)
        where (o.image_url,o.image_source) is distinct from (n.image_url,n.image_source)';
  elsif kind = 'global' then
    rows_sql := case when tg_op = 'DELETE' then 'select 1 from old_rows' else 'select 1 from new_rows' end;
  else
    rows_sql := case when tg_op = 'INSERT' then 'select * from new_rows'
      when tg_op = 'DELETE' then 'select * from old_rows'
      else 'select * from old_rows union all select * from new_rows' end;
  end if;
  affected_sql := case kind
    when 'global' then 'select ''00000000-0000-0000-0000-000000000000''::uuid from changed limit 1'
    when 'establishment' then 'select id from changed'
    when 'scope' then 'select t.establishment_id from changed c join private.menu_dish_ai_targets t on t.scope = c.scope'
    when 'run' then 'select t.establishment_id from changed c join private.menu_dish_ai_targets t on t.published_id = c.id'
    when 'receipt' then 'select t.establishment_id from changed c join private.menu_dish_ai_targets t
      on t.establishment_id = c.establishment_id and t.published_source_run = c.run_id
      where c.status = ''completed'''
    when 'image' then 'select t.establishment_id from changed c
        join private.restaurant_dishes a on a.dish_id = c.dish_id and a.enabled
        join private.menu_dish_ai_targets t on t.scope = a.scope
      union select t.establishment_id from changed c
        join private.restaurant_dish_profiles p on p.specialty_id = c.dish_id
        join private.menu_dish_ai_targets t on t.scope = p.scope
      union select t.establishment_id from changed c
        join private.dish_names d on d.id = c.dish_id
        join private.menu_dish_ai_runs r on r.contract in (''menu-dish-ai-v11'',''menu-dish-ai-v12'')
          and (d.key = private.dish_key(r.result#>>''{nameSpecialtyProposal,name}'')
            or private.dish_key(r.result#>>''{nameSpecialtyProposal,name}'') = any(d.aliases))
        join private.menu_dish_ai_targets t on t.published_id = r.id'
    else 'select establishment_id from changed' end;
  execute format('insert into private.helpeat_catalog_changes (establishment_id)
    with changed as (%s), affected(id) as (%s)
    select distinct id from affected where id is not null order by id
    on conflict (establishment_id) do update set change_id = excluded.change_id, changed_at = excluded.changed_at',
    rows_sql, affected_sql);
  return null;
end;
$$;
revoke all on function private.helpeat_queue_catalog_changes() from public, anon, authenticated, service_role;

do $$
declare
  source record;
  mutation text;
  relations text;
begin
  for source in select * from (values
    ('public.establishments', 'establishment'),
    ('public.reviews', 'reviews'),
    ('public.rainminer_menu_jobs', 'receipt'),
    ('private.google_place_profiles', 'direct'),
    ('private.menu_dish_ai_targets', 'direct'),
    ('private.menu_dish_ai_runs', 'run'),
    ('private.restaurant_dish_profiles', 'scope'),
    ('private.restaurant_dishes', 'scope'),
    ('private.dish_menu_evidence', 'scope'),
    ('private.menu_v14_variant_reviews', 'scope'),
    ('private.dish_names', 'global'),
    ('private.dish_images', 'image'),
    ('private.menu_dish_ai_settings', 'global'),
    ('private.helpeat_menu_cleanup_batches', 'global'),
    ('private.helpeat_menu_cleanup_lots', 'global')
  ) as sources(table_name, kind) loop
    foreach mutation in array array['INSERT','UPDATE','DELETE'] loop
      relations := case mutation
        when 'INSERT' then 'new table as new_rows'
        when 'DELETE' then 'old table as old_rows'
        else 'old table as old_rows new table as new_rows' end;
      execute format('create trigger %I after %s on %s referencing %s for each statement
        execute function private.helpeat_queue_catalog_changes(%L)',
        'helpeat_catalog_' || lower(mutation), mutation, source.table_name, relations, source.kind);
    end loop;
  end loop;
end
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('helpeat-catalog-projection', '*/2 * * * *',
      'select private.helpeat_refresh_catalog_projection()');
  end if;
end
$$;


-- Warm requests validate the publication revision without rebuilding its JSON.
CREATE OR REPLACE FUNCTION public.helpeat_daily_prepared(p_user uuid, p_date date, p_meal text, p_location jsonb, p_locale text, p_minute integer, p_version text, p_refresh boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  saved jsonb;
  saved_location jsonb;
  valid_window jsonb;
  revision text;
  scheduled timestamptz;
  published jsonb;
  meals jsonb;
  started timestamptz := clock_timestamp();
  phase timestamptz;
  catalogue_ms numeric;
  history_ms numeric;
begin
  -- Coordinate erasure with daily registration.
  if not exists (select 1 from auth.identities where user_id = p_user and provider = 'google') then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('helpeat-daily-activity:'||p_user::text,0));
  if exists (select 1 from private.helpeat_erasure_guard g
    where g.subject_hash=encode(sha256(convert_to(p_user::text,'UTF8')),'hex') and g.until_at>started) then return null; end if;
  if p_locale not in ('fr','vi') or jsonb_typeof(p_location) is distinct from 'object'
    or length(p_location::text)>600 then return null; end if;
  insert into private.helpeat_daily_activity as a values(p_user,started,p_location,p_locale)
  on conflict(user_id) do update set visited_at=excluded.visited_at,location=excluded.location,locale=excluded.locale
  where a.visited_at < excluded.visited_at-interval '5 minutes'
    or a.location is distinct from excluded.location or a.locale is distinct from excluded.locale;
  if p_refresh then return null; end if;
  select j.prepared,j.scheduled_at,j.location into saved,scheduled,saved_location from private.helpeat_daily_preparations j
  where j.user_id=p_user and j.meal_date=p_date and j.meal=p_meal and (j.location=p_location or (
    j.location->>'zone' is not distinct from p_location->>'zone'
    and abs((j.location#>>'{coordinates,lat}')::numeric-(p_location#>>'{coordinates,lat}')::numeric)<=0.002
    and abs((j.location#>>'{coordinates,lng}')::numeric-(p_location#>>'{coordinates,lng}')::numeric)<=0.002
  ))
    and j.locale=p_locale and j.expires_at>started and j.prepared->>'version'=p_version;
  if saved is null or saved->>'today' is distinct from (started at time zone 'Asia/Ho_Chi_Minh')::date::text
    or scheduled is distinct from ((p_date+coalesce((select case p_meal
      when 'breakfast' then n.breakfast when 'lunch' then n.lunch else n.dinner end
      from public.helpeat_notification_settings n where n.user_id=p_user),
      case p_meal when 'breakfast' then time '06:00' when 'lunch' then time '10:00' else time '16:30' end))
      at time zone 'Asia/Ho_Chi_Minh') then return null; end if;
  select w into valid_window from jsonb_array_elements(coalesce(saved->'windows',jsonb_build_array(saved))) w
    where p_minute >= (w->>'validFrom')::integer and p_minute < (w->>'validUntil')::integer
    limit 1;
  if valid_window is null then return null; end if;
  phase := clock_timestamp();
  revision := private.helpeat_catalog_revision();
  if revision is null then
    published := private.helpeat_daily_sources(p_user,false);
    revision := private.helpeat_daily_digest(published);
  elsif revision is distinct from saved->>'catalogueDigest' then
    return null;
  end if;
  catalogue_ms := extract(epoch from clock_timestamp()-phase)*1000;
  phase := clock_timestamp();
  meals := private.helpeat_daily_history(p_user,(started at time zone 'Asia/Ho_Chi_Minh')::date);
  history_ms := extract(epoch from clock_timestamp()-phase)*1000;
  return jsonb_build_object('catalogueMs',catalogue_ms,'historyMs',history_ms,
    'validationMs',extract(epoch from clock_timestamp()-started)*1000)
  || case when revision=saved->>'catalogueDigest'
      and private.helpeat_daily_digest(meals)=saved->>'historyDigest'
    then jsonb_build_object('prepared',(saved-'windows') || valid_window, 'locationMatches', saved_location = p_location)
    else jsonb_build_object('catalog',published,'meals',meals) end;
end;
$function$;

CREATE OR REPLACE FUNCTION public.helpeat_daily_prep_claim(p_tick bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_tick bigint := floor(extract(epoch from statement_timestamp()));
  published jsonb;
  catalogue_revision text;
  jobs jsonb := '[]'::jsonb;
  job private.helpeat_daily_preparations;
  meals jsonb;
  day date := (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if p_tick is null or p_tick<current_tick-90 or p_tick>current_tick+15 then return '{}'::jsonb; end if;
  for job in
    insert into private.helpeat_daily_preparations(user_id,meal_date,meal,scheduled_at,expires_at,location,locale)
    select d.user_id,d.meal_date,d.meal,d.scheduled_at,d.scheduled_at+interval '2 hours',d.location,d.locale
    from private.helpeat_daily_prep_due(to_timestamp(p_tick)) d order by d.user_id,d.meal limit 50
    on conflict(user_id,meal_date,meal) do nothing returning *
  loop
    if published is null then
      select v.revision, case when v.revision is not null then private.helpeat_projected_catalog() end
        into catalogue_revision, published from (select private.helpeat_catalog_revision() as revision) v;
      if catalogue_revision is null then
        published := private.helpeat_daily_sources(job.user_id,false);
        catalogue_revision := private.helpeat_daily_digest(published);
      end if;
    end if;
    meals := private.helpeat_daily_history(job.user_id,day);
    jobs := jobs || jsonb_build_array(jsonb_build_object('id',job.id,'date',job.meal_date,'meal',job.meal,
      'scheduledAt',job.scheduled_at,'expiresAt',job.expires_at,'location',job.location,'locale',job.locale,'today',day,'meals',meals,
      'historyDigest',private.helpeat_daily_digest(meals),'habits',private.helpeat_daily_sources(job.user_id,true),
      'settings',public.helpeat_daily_ai_config(job.user_id)));
  end loop;
  return jsonb_build_object('catalog',published,'catalogueDigest',catalogue_revision,'jobs',jobs);
end;
$function$;

revoke all on function public.helpeat_daily_prepared(uuid,date,text,jsonb,text,integer,text,boolean),
  public.helpeat_daily_prep_claim(bigint) from public, anon, authenticated, service_role;
grant execute on function public.helpeat_daily_prepared(uuid,date,text,jsonb,text,integer,text,boolean),
  public.helpeat_daily_prep_claim(bigint) to service_role;

commit;
