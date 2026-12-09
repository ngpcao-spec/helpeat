-- Frozen legacy functions used to check output and timing against the previous architecture.

alter table private.dish_names add column aliases text[] not null default '{}';
alter table private.menu_dish_ai_targets add column published_normalized_offers jsonb, add column admission_error text, add column source_raw jsonb;
alter table private.restaurant_dish_profiles add column specialty_evidence jsonb, add column source_run text, add column revision integer;
alter table private.dish_menu_evidence add column source_row integer not null default 1;
create index on private.dish_menu_evidence (scope, run_id, source_row);
create index on public.reviews (establishment_id);
create table private.dish_images (dish_id uuid primary key, image_url text, image_source text);
create table private.menu_v14_variant_reviews (
  scope text, dish_id uuid, base_dish_id uuid, base_name text, variant_name text, source_row integer,
  source_run text, proof_url text, classification_id uuid, reviewed_at timestamptz
);
create index on private.menu_v14_variant_reviews (scope, classification_id, source_run, source_row);
create table private.helpeat_menu_cleanup_batches (id uuid primary key, active boolean);
create table private.helpeat_menu_cleanup_lots (
  batch_id uuid, establishment_id uuid, scope text, place_id text, source_run text, published_id uuid,
  profile_revision integer, menu_sha256 text, manual_sha256 text, daily_extra jsonb, outing_menu jsonb
);
create table private.menu_dish_ai_settings (singleton boolean, enabled boolean, admission_contract text);
create table public.rainminer_menu_jobs (establishment_id uuid, run_id text, status text, raw jsonb);
create function public.helpeat_google_user() returns uuid language sql stable as $$
  select case when current_setting('request.jwt.claims',true)::jsonb#>>'{app_metadata,provider}'='google'
    then auth.uid() end;
$$;
create function private.home_reviews_is_platform_admin() returns boolean language sql stable as $$ select false $$;
create function public.restaurant_light_v12_test_source(uuid,text) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function private.helpeat_zone_from_saved_address(text) returns text language sql stable as $$ select null::text $$;
create table auth.identities(user_id uuid,provider text);
create table private.helpeat_daily_ai_runs(id uuid,state text,user_id uuid);
create table private.helpeat_erasure_guard(subject_hash text,until_at timestamptz);
create table public.helpeat_profiles(user_id uuid,locale text,zone text);
create table public.helpeat_notification_settings(user_id uuid,breakfast time,lunch time,dinner time);
create table public.helpeat_meals(id uuid,user_id uuid,meal_date date,meal_slot text,status text);
create table public.helpeat_meal_items(meal_id uuid,user_id uuid,position integer,name text);
create function public.helpeat_daily_ai_config(uuid) returns jsonb language sql as
 $$ select '{"model":"gpt-6.1-terra","effort":"low"}'::jsonb $$;
create function public.helpeat_habits() returns jsonb language sql as $$ select '{}'::jsonb $$;
create function private.helpeat_erase_own_data() returns void language plpgsql as $$
declare owner_id uuid := auth.uid();
begin
  delete from private.helpeat_daily_ai_runs where user_id = owner_id;
end
$$;
create view private.current_named_restaurant_specialties as  SELECT p.scope,
    p.specialty_id AS dish_id
   FROM (((private.restaurant_dish_profiles p
     JOIN private.menu_dish_ai_targets t ON (((t.scope = p.scope) AND (((t.published_id = t.run_id) AND (NOT (t.published_source_run IS DISTINCT FROM t.source_run))) OR (t.admission_error = 'MENU_AI_SPECIALTY_REVIEW_REQUIRED'::text)) AND (NOT (p.source_run IS DISTINCT FROM t.published_source_run)) AND ((t.admission_error IS NULL) OR (t.admission_error = 'MENU_AI_SPECIALTY_REVIEW_REQUIRED'::text)))))
     JOIN private.menu_dish_ai_runs r ON (((r.id = t.published_id) AND (r.status = 'succeeded'::text))))
     JOIN establishments e ON (((e.id = t.establishment_id) AND e.active AND (e.place_id = r.place_id))))
  WHERE ((p.specialty_id IS NOT NULL) AND (p.specialty_origin = 'automatic'::text) AND ((p.specialty_evidence ->> 'reason'::text) = 'restaurant_name'::text) AND ((p.specialty_evidence ->> 'classificationId'::text) = (r.id)::text) AND (t.scope = private.dish_scope(e.id)) AND (private.dish_key((p.specialty_evidence ->> 'nameEvidence'::text)) <> ''::text) AND private.dish_phrase(private.dish_key(e.name), private.dish_key((p.specialty_evidence ->> 'nameEvidence'::text))) AND (NOT (EXISTS ( SELECT 1
           FROM private.restaurant_dishes a
          WHERE ((a.scope = p.scope) AND (a.dish_id = p.specialty_id) AND (a.origin = 'manual'::text) AND (NOT a.enabled))))));
create view private.published_menu_restaurant_specialties as  SELECT p.scope,
    p.specialty_id AS dish_id
   FROM (((private.restaurant_dish_profiles p
     JOIN private.menu_dish_ai_targets t ON (((t.scope = p.scope) AND (NOT (t.published_source_run IS DISTINCT FROM p.source_run)))))
     JOIN private.menu_dish_ai_runs r ON (((r.id = t.published_id) AND (r.status = 'succeeded'::text) AND (r.contract = ANY (ARRAY['menu-dish-ai-v13'::text, 'menu-dish-ai-v14'::text])))))
     JOIN establishments e ON (((e.id = t.establishment_id) AND e.active AND (e.place_id = r.place_id))))
  WHERE ((p.specialty_id IS NOT NULL) AND (p.specialty_origin = 'automatic'::text) AND ((p.specialty_evidence ->> 'reason'::text) = 'ai_menu_classification'::text) AND (t.scope = private.dish_scope(e.id)) AND (NOT (EXISTS ( SELECT 1
           FROM private.restaurant_dishes a
          WHERE ((a.scope = p.scope) AND (a.dish_id = p.specialty_id) AND (a.origin = 'manual'::text) AND (NOT a.enabled))))));
CREATE OR REPLACE FUNCTION private.menu_v14_reviewed_receipt_raw(p_establishment uuid, p_source_run text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select j.raw
 from (
   select r.raw,count(*) over () as matches
   from public.rainminer_menu_jobs r
   where r.establishment_id=p_establishment and r.run_id=p_source_run
     and r.status='completed' and jsonb_typeof(r.raw)='array'
 ) j
 where j.matches=1
$function$;

CREATE OR REPLACE FUNCTION private.menu_v14_published_offers(p_scope text)
 RETURNS TABLE(dish_id uuid, offer jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select link.dish_id,case
  when link.origin='manual' and o.value ? 'variantOf' then
    (o.value-'variantOf')||jsonb_build_object('name',link.dish_name,
     'display',jsonb_build_object('fr',link.dish_name,'vi',link.dish_name))
  when reviewed.source_row is not null then
    o.value||jsonb_build_object('name',reviewed.variant_name,
     'display',jsonb_build_object('fr',reviewed.variant_name,'vi',reviewed.variant_name),
     'variantOf',jsonb_build_object('name',reviewed.base_name,'evidence','reviewed_photo',
      'row',reviewed.source_row,'photo',reviewed.proof_url,
      'sourceRun',reviewed.source_run,'reviewClassificationId',reviewed.classification_id))
  else o.value end
 from private.menu_dish_ai_targets t
 join private.menu_dish_ai_runs published on published.id=t.published_id and published.status='succeeded'
   and published.contract='menu-dish-ai-v14'
 cross join lateral jsonb_array_elements(coalesce(t.published_normalized_offers,published.result->'normalizedOffers')) o
 cross join lateral (
   select ev.dish_id,ev.source_row,ev.original,a.origin,n.name dish_name from private.dish_menu_evidence ev
   join private.restaurant_dishes a on a.scope=t.scope and a.dish_id=ev.dish_id and a.enabled
   join private.dish_names n on n.id=a.dish_id
   where ev.scope=t.scope and ev.run_id=t.published_source_run and (o.value->'rows') @> jsonb_build_array(ev.source_row)
   order by ev.source_row limit 1
 ) link
 left join lateral (
   select v.* from private.menu_v14_variant_reviews v
   join private.dish_names base on base.id=v.base_dish_id and base.key=private.dish_key(v.base_name)
   -- A replay can publish a new classification while retaining the same
   -- provider receipt, dish identity and photograph already reviewed.
   where link.origin<>'manual' and v.scope=t.scope
     and v.source_run=t.published_source_run and v.source_row=link.source_row and v.dish_id=link.dish_id
     and not exists(select 1 from private.restaurant_dishes a where a.scope=t.scope
       and a.dish_id=v.base_dish_id and a.origin='manual' and not a.enabled)
     and link.original=(private.menu_v14_reviewed_receipt_raw(t.establishment_id,v.source_run)->(v.source_row-1))
     and (v.classification_id=published.id or not (o.value ? 'variantOf'))
     and v.proof_url=link.original->>'menuImageUrl' and jsonb_array_length(o.value->'rows')=1
   order by (v.classification_id=published.id) desc,v.reviewed_at desc,v.classification_id
   limit 1
 ) reviewed on true
 where t.scope=p_scope
$function$;

CREATE OR REPLACE FUNCTION private.menu_v14_daily_price(p_scope text, p_dish uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select case when count(*)>0 and count(o.offer#>>'{price,amountVnd}')=count(*)
   and count(distinct o.offer#>>'{price,amountVnd}')=1
   then min((o.offer#>>'{price,amountVnd}')::numeric) end
 from private.menu_v14_published_offers(p_scope) o where o.dish_id=p_dish and o.offer->>'context'='general'
$function$;

CREATE OR REPLACE FUNCTION private.menu_v14_daily_price_bounds(p_scope text, p_dish uuid)
 RETURNS TABLE(amount numeric, ceiling numeric, display_name text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with offers as materialized (
  select o.offer from private.menu_v14_published_offers(p_scope) o where o.dish_id=p_dish
 ), grouped as (
  select min((offer#>>'{price,byContext,general,minVnd}')::numeric) as low,
    max((offer#>>'{price,byContext,general,maxVnd}')::numeric) as high,min(offer->>'name') as display_name
  from offers where offer->>'context'='base' having count(*)>0
 )
 select low,high,display_name from grouped
 union all
 select legacy.price,legacy.price,null
 from (select private.menu_v14_daily_price(p_scope,p_dish) price) legacy
 where not exists(select 1 from grouped)
$function$;

CREATE OR REPLACE FUNCTION private.menu_v14_catalog_variants(p_scope text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_object_agg(x.dish_id,jsonb_build_object(
   'name',case when x.has_label then x.display else to_jsonb(x.name) end,
   'variantOf',x.base_name
 )),'{}'::jsonb)
 from (
   select p.dish_id,min(p.offer->>'name') as name,min(p.offer#>>'{variantOf,name}') as base_name,
     min((p.offer->'display')::text)::jsonb as display,
     count(*)=count(p.offer->'dietaryLabel') and count(distinct p.offer->'display')=1 as has_label
   from private.menu_v14_published_offers(p_scope) p
   group by p.dish_id
   having count(*)=count(p.offer#>>'{variantOf,name}')
     and count(distinct p.offer#>>'{variantOf,name}')=1
     and count(distinct p.offer->>'name')=1
 ) x
$function$;

CREATE OR REPLACE FUNCTION private.menu_v14_has_published_base(p_scope text, p_dish uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select exists(
  select 1 from private.menu_dish_ai_targets t
  join private.restaurant_dishes a on a.scope=t.scope and a.dish_id=p_dish and a.enabled
  join private.dish_names d on d.id=a.dish_id
  cross join lateral jsonb_array_elements(t.published_normalized_offers) o
  where t.scope=p_scope and o ? 'baseOfferProofs' and private.dish_key(o->>'catalogueName')=d.key
 )
$function$;

CREATE OR REPLACE FUNCTION private.helpeat_menu_cleanup_ready(p_batch uuid)
 RETURNS TABLE(establishment_id uuid, daily_extra jsonb, outing_menu jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with valid as materialized (
    select l.establishment_id,l.daily_extra,l.outing_menu
    from private.helpeat_menu_cleanup_lots l
    join public.establishments e on e.id=l.establishment_id and e.active and e.place_id=l.place_id
    join private.menu_dish_ai_targets t on t.establishment_id=e.id and t.scope=l.scope
      and t.source_run=l.source_run and t.published_source_run=l.source_run
      and t.published_id=l.published_id and t.run_id=t.published_id
    join private.restaurant_dish_profiles p on p.scope=t.scope and p.revision=l.profile_revision
    where l.batch_id=p_batch
      and l.scope=private.dish_scope(e.id)
      and encode(sha256(convert_to(t.source_raw::text,'UTF8')),'hex')=l.menu_sha256
      and l.manual_sha256=(
        select encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(a) order by a.dish_id),'[]'::jsonb)::text,'UTF8')),'hex')
        from private.restaurant_dishes a where a.scope=t.scope and a.origin='manual'
      )
      and exists(select 1 from private.menu_dish_ai_settings s where s.singleton and s.enabled and s.admission_contract in ('menu-dish-ai-v13','menu-dish-ai-v14'))
  )
  select * from valid where (select count(*) from valid)=2
$function$;

CREATE OR REPLACE FUNCTION private.helpeat_menu_cleanup_read(p_catalogue jsonb, p_path text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with changes as materialized (
    select ready.* from private.helpeat_menu_cleanup_batches b
    cross join lateral private.helpeat_menu_cleanup_ready(b.id) ready
    where b.active
      and ((p_path='daily' and ready.daily_extra <> '[]'::jsonb)
        or (p_path='outing' and ready.outing_menu <> '{}'::jsonb))
  )
  select case when not exists(select 1 from changes) then p_catalogue
    else jsonb_set(p_catalogue,'{restaurants}',coalesce((
      select jsonb_agg(
        case when c.establishment_id is null then r.value
          when p_path='daily' then jsonb_set(r.value,'{dishes}', coalesce(r.value->'dishes','[]'::jsonb) || c.daily_extra)
          else r.value || jsonb_build_object('menuCleanupPilot',c.outing_menu)
        end order by r.ordinality
      )
      from jsonb_array_elements(p_catalogue->'restaurants') with ordinality r(value,ordinality)
      left join changes c on c.establishment_id::text=r.value->>'id'
    ),'[]'::jsonb))
  end
$function$;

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
    'homeScore', score.global_score, 'homeScoreMax', 6, 'hours', hours.value,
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
  left join lateral (
    select private.menu_v14_catalog_variants(p.scope) as names where p.menu_contract='menu-dish-ai-v14'
  ) v14_variants on true
   left join lateral (
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'name', coalesce(v14_price.display_name,d.name), 'enabled', true,
      'source', case when a.origin='manual' then 'manual' else 'menu' end,
      'priceVnd',case when p.menu_contract='menu-dish-ai-v14' then v14_price.amount else price.low end,
      'maxPriceVnd',case when p.menu_contract='menu-dish-ai-v14' then v14_price.ceiling else price.high end,
      'imageUrl', image.image_url, 'imageSource', image.image_source
    ) || coalesce(v14_variants.names->d.id::text,'{}'::jsonb)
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
        where m.scope = p.scope and m.run_id = p.published_source_run
          and m.dish_id = d.id and m.decision = 'associated' and m.original->>'currency' = 'VND'
      ) v where amount > 0
    ) price on true
    left join lateral (
      select bounds.amount,bounds.ceiling,bounds.display_name
      from private.menu_v14_daily_price_bounds(p.scope,d.id) bounds where p.menu_contract='menu-dish-ai-v14'
    ) v14_price on true
    where a.dish_id is distinct from coalesce(p.name_specialty_id,legacy_dish.id)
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

  return private.helpeat_menu_cleanup_read(jsonb_build_object('source', 'HOME Reviews', 'version', 1, 'restaurants', result),'daily');
end;
$function$;
