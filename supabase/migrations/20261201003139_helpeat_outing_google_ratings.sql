begin;

create function private.helpeat_outing_google_ratings(p_establishment_ids uuid[])
returns table(establishment_id uuid, rating numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if public.helpeat_google_user() is null then
    raise exception 'signInRequired' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_establishment_ids), 0) not between 1 and 20 then
    return;
  end if;

  return query
    select e.id, coalesce(latest.rating, baseline.rating)::numeric
    from public.establishments e
    left join lateral (
      select s.rating
      from public.establishment_snapshots s
      where s.establishment_id = e.id and s.organization_id = e.organization_id
        and s.rating between 1 and 5 and s.total_reviews > 0
      order by s.captured_at desc, s.id desc
      limit 1
    ) latest on true
    left join lateral (
      select e.rating where e.rating between 1 and 5 and e.total_reviews > 0
    ) baseline on true
    where e.id = any(p_establishment_ids) and e.active and nullif(e.place_id, '') is not null
      and coalesce(latest.rating, baseline.rating) is not null;
end;
$$;

create function public.helpeat_outing_google_ratings(p_establishment_ids uuid[])
returns table(establishment_id uuid, rating numeric)
language sql stable security invoker set search_path = ''
as $$ select * from private.helpeat_outing_google_ratings(p_establishment_ids) $$;

revoke all on function private.helpeat_outing_google_ratings(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.helpeat_outing_google_ratings(uuid[]) from public, anon, authenticated, service_role;
grant execute on function private.helpeat_outing_google_ratings(uuid[]) to authenticated;
grant execute on function public.helpeat_outing_google_ratings(uuid[]) to authenticated;
notify pgrst, 'reload schema';

commit;
