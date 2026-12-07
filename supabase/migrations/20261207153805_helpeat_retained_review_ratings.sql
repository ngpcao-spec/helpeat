begin;

-- HOME Reviews already retains the latest unique reviews in public.reviews.
-- Use the same rated rows as its establishment screen and return only aggregates.
create function private.helpeat_add_review_ratings(p_catalogue jsonb)
returns jsonb language sql stable set search_path = ''
as $$
  with venues as materialized (
    select value, ordinality, (value->>'id')::uuid as id
    from jsonb_array_elements(p_catalogue->'restaurants') with ordinality
  ), ratings as (
    select e.id, avg(r.rating) as rating, count(r.rating) as review_count
    from (select distinct id from venues) v
    join public.establishments e on e.id = v.id
    join public.reviews r on r.establishment_id = e.id and r.organization_id = e.organization_id
    group by e.id
  )
  select jsonb_set(p_catalogue, '{restaurants}', coalesce((
    select jsonb_agg(v.value || jsonb_build_object(
      'homeScore', r.rating, 'homeScoreMax', 5, 'homeReviewCount', coalesce(r.review_count, 0)
    ) order by v.ordinality)
    from venues v left join ratings r on r.id = v.id
  ), '[]'::jsonb));
$$;
revoke all on function private.helpeat_add_review_ratings(jsonb) from public, anon, authenticated, service_role;

create function private.helpeat_read_rated_catalog()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if public.helpeat_google_user() is null then
    raise exception 'HELPEAT_CATALOG_AUTH_REQUIRED' using errcode = '42501';
  end if;
  return private.helpeat_add_review_ratings(private.helpeat_read_catalog());
end;
$$;
revoke all on function private.helpeat_read_rated_catalog() from public, anon, authenticated, service_role;
grant execute on function private.helpeat_read_rated_catalog() to authenticated;

create or replace function public.helpeat_catalog()
returns jsonb language sql stable set search_path = ''
as $$ select private.helpeat_read_rated_catalog(); $$;

-- Keep the organisation-facing source and report scores separate.
create function public.restaurant_light_v12_helpeat_source(p_language text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select private.helpeat_add_review_ratings(public.restaurant_light_v12_test_source(null, p_language));
$$;
revoke all on function public.restaurant_light_v12_helpeat_source(text) from public, anon, authenticated, service_role;
grant execute on function public.restaurant_light_v12_helpeat_source(text) to service_role;

-- Older installed shells must not continue fetching Google ratings.
revoke execute on function public.helpeat_outing_google_ratings(uuid[]),
  private.helpeat_outing_google_ratings(uuid[]) from authenticated;

commit;
