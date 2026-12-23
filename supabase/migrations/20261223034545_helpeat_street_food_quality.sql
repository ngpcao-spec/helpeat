begin;
set local lock_timeout = '500ms';

-- Read the published quality summary using the same access and venue identity
-- as the Daily catalogue. Keep the other report sections and sources private.
create function private.helpeat_street_food_quality(p_establishment uuid, p_language text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  quality jsonb;
begin
  if public.helpeat_google_user() is null then
    raise exception 'HELPEAT_CATALOG_AUTH_REQUIRED' using errcode = '42501';
  end if;

  select jsonb_strip_nulls(jsonb_build_object(
    'language', pub.language,
    'generatedAt', pub.generated_at,
    'summary', btrim(axis.value->>'text'),
    'positive', coalesce(nullif(stats.counts->'positive_including_mixed', 'null'), stats.counts->'positive_reviews'),
    'negative', coalesce(nullif(stats.counts->'negative_including_mixed', 'null'), stats.counts->'negative_reviews'),
    'mentioned', stats.counts->'distinct_mentioned_reviews',
    'analysed', coalesce(nullif(stats.counts->'denominator_reviews', 'null'), stats.scope->'analysed_text_reviews'),
    'googleAverage', case when frozen.matches then stats.source->'food_average' end,
    'googleCount', case when frozen.matches then stats.source->'food_review_count' end
  )) into quality
  from private.helpeat_common_catalog c
  join public.establishments e on e.id = c.establishment_id and e.active
    and e.place_id is not distinct from c.place_id
  join public.current_report_publications pub on pub.establishment_id = e.id
    and pub.organization_id = e.organization_id
  cross join lateral jsonb_array_elements(case
    when jsonb_typeof(pub.document#>'{derived_report,report,categories}') = 'array'
    then pub.document#>'{derived_report,report,categories}' else '[]'::jsonb end) axis(value)
  cross join lateral (
    select pub.document#>'{statistics,counts,categories,quality}' as counts,
      pub.document#>'{statistics,scope}' as scope, pub.document->'source_report' as source
  ) stats
  cross join lateral (
    select pub.document->>'current_source_run_id' is not null
      and stats.source->>'ai_status' = 'source_frozen'
      and stats.source->>'generation_id' = pub.document->>'reference_generation_id'
      and stats.source->'stored_reviews_count' = stats.scope->'source_reviews' as matches
  ) frozen
  where c.establishment_id = p_establishment and c.daily->>'venueType' = 'street_food'
    and p_language in ('fr', 'vi')
    and pub.document#>>'{controls,technical_checks_passed}' = 'true'
    and axis.value->>'category' = 'quality'
    and jsonb_typeof(axis.value->'text') = 'string'
    and nullif(btrim(axis.value->>'text'), '') is not null
  order by (pub.language = p_language) desc, pub.generated_at desc
  limit 1;
  return quality;
end;
$$;

create function public.helpeat_street_food_quality(p_establishment uuid, p_language text)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.helpeat_street_food_quality(p_establishment, p_language) $$;

revoke all on function public.helpeat_street_food_quality(uuid,text),
  private.helpeat_street_food_quality(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.helpeat_street_food_quality(uuid,text),
  private.helpeat_street_food_quality(uuid,text) to authenticated;

commit;
