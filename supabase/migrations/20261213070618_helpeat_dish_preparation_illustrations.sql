-- Install the HOME Reviews dish_preparation_illustrations migration first.
-- Enrich the two existing Daily readers at publication time, keeping the shared projection intact.
begin;

create function private.helpeat_publish_dish_illustrations(p_catalog jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  restaurants jsonb;
begin
  if jsonb_typeof(p_catalog->'restaurants') is distinct from 'array'
    or not exists (select 1 from private.dish_illustration_references where reference_id is not null)
  then return p_catalog;
  end if;

  select coalesce(jsonb_agg(restaurant.value
    || case when illustrated.dishes is not null then jsonb_build_object('dishes', illustrated.dishes)
        else '{}'::jsonb end
    || case when specialty.reference_id is not null then jsonb_build_object('nameSpecialty',
      restaurant.value->'nameSpecialty' || jsonb_build_object('imageReference',
        jsonb_strip_nulls(jsonb_build_object('id', specialty.reference_id,
          'imageUrl', coalesce(specialty_image.image_url, specialty_borrowed.image_url),
          'imageDishId', case when specialty_image.image_url is null then specialty.image_dish_id end))))
        else '{}'::jsonb end
    order by restaurant.position), '[]'::jsonb) into restaurants
  from jsonb_array_elements(p_catalog->'restaurants') with ordinality restaurant(value, position)
  cross join lateral (select private.dish_scope((restaurant.value->>'id')::uuid) as scope) scoped
  left join lateral (
    select jsonb_agg(dish.value || case when ref.reference_id is not null
      then jsonb_build_object('imageReference',
        jsonb_strip_nulls(jsonb_build_object('id', ref.reference_id,
          'imageUrl', coalesce(image.image_url, borrowed.image_url),
          'imageDishId', case when image.image_url is null then ref.image_dish_id end)))
      else '{}'::jsonb end order by dish.position) as dishes
    from jsonb_array_elements(coalesce(nullif(restaurant.value->'dishes', 'null'::jsonb), '[]'::jsonb))
      with ordinality dish(value, position)
    left join private.dish_illustration_references ref
      on ref.scope = scoped.scope and ref.dish_id::text = dish.value->>'id'
    left join private.dish_images image on image.dish_id = ref.reference_id
    left join private.dish_images borrowed on borrowed.dish_id = ref.image_dish_id
    having count(ref.reference_id) > 0
  ) illustrated on true
  left join private.dish_illustration_references specialty on specialty.scope = scoped.scope
    and specialty.dish_id::text = restaurant.value#>>'{nameSpecialty,id}'
  left join private.dish_images specialty_image on specialty_image.dish_id = specialty.reference_id
  left join private.dish_images specialty_borrowed on specialty_borrowed.dish_id = specialty.image_dish_id;

  return jsonb_set(p_catalog, '{restaurants}', restaurants);
end;
$$;
revoke all on function private.helpeat_publish_dish_illustrations(jsonb) from public, anon, authenticated, service_role;

create or replace function private.helpeat_read_rated_catalog()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if public.helpeat_google_user() is null then
    raise exception 'HELPEAT_CATALOG_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if private.helpeat_catalog_revision() is not null then
    return private.helpeat_publish_dish_illustrations(private.helpeat_projected_catalog());
  end if;
  return private.helpeat_publish_dish_illustrations(
    private.helpeat_add_review_ratings(private.helpeat_read_catalog()));
end;
$$;

create or replace function private.helpeat_check_catalog(p_revision text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  current_revision text;
  image_revision text;
begin
  if public.helpeat_google_user() is null then
    raise exception 'HELPEAT_CATALOG_AUTH_REQUIRED' using errcode = '42501';
  end if;
  current_revision := private.helpeat_catalog_revision();
  if current_revision is null then
    return jsonb_build_object('revision', null, 'catalog', private.helpeat_read_rated_catalog());
  end if;

  select md5(jsonb_agg(jsonb_build_array(ref.scope, ref.dish_id, ref.reference_id,
    ref.image_dish_id, coalesce(image.image_url, borrowed.image_url))
    order by ref.scope, ref.dish_id)::text) into image_revision
  from private.dish_illustration_references ref
  left join private.dish_images image on image.dish_id = ref.reference_id
  left join private.dish_images borrowed on borrowed.dish_id = ref.image_dish_id
  where ref.reference_id is not null;

  if image_revision is not null then current_revision := current_revision || ':images:' || image_revision; end if;
  return jsonb_build_object('revision', current_revision, 'catalog', case
    when current_revision is distinct from p_revision
    then private.helpeat_publish_dish_illustrations(private.helpeat_projected_catalog()) end);
end;
$$;

commit;
