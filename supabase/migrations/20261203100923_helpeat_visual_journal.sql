begin;

create function private.helpeat_journal_entries(p_from date, p_before date)
returns table (meal_date date, meal_slot text, status text, helpeat_meal_items jsonb)
language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := public.helpeat_google_user();
begin
  if actor is null then raise exception 'signInRequired' using errcode = '42501'; end if;
  if p_from is null or p_before is null or not isfinite(p_from) or not isfinite(p_before)
      or p_before - p_from not between 1 and 16 then
    raise exception 'invalid' using errcode = '22023';
  end if;

  return query
  select m.meal_date, m.meal_slot, m.status, items.dishes
  from public.helpeat_meals m
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'position', i.position, 'name', i.name,
      'dish_id', origin.dish_id, 'venue_id', origin.venue_id
    )) order by i.position), '[]'::jsonb) as dishes
    from public.helpeat_meal_items i
    left join lateral (
      select v.dish_id, v.venue_id
      from private.helpeat_recommendation_views v
      where v.meal_id = m.id and v.user_id = actor and v.selected_at is not null
        and v.dish_key = private.dish_key(i.name)
      order by v.selected_at desc, v.venue_id
      limit 1
    ) origin on true
    where i.meal_id = m.id and i.user_id = actor
  ) items
  where m.user_id = actor and m.meal_date >= p_from and m.meal_date < p_before
  order by m.meal_date desc, m.meal_slot
  limit 48;
end;
$$;

create function public.helpeat_journal_entries(p_from date, p_before date)
returns table (meal_date date, meal_slot text, status text, helpeat_meal_items jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from private.helpeat_journal_entries(p_from, p_before) $$;

revoke all on function public.helpeat_journal_entries(date,date),
  private.helpeat_journal_entries(date,date) from public, anon, authenticated, service_role;
grant execute on function public.helpeat_journal_entries(date,date),
  private.helpeat_journal_entries(date,date) to authenticated;

create table private.helpeat_journal_photo_quota (
  subject_hash text primary key,
  attempts smallint not null check (attempts between 1 and 6),
  expires_at timestamptz not null
);
alter table private.helpeat_journal_photo_quota enable row level security;
revoke all on private.helpeat_journal_photo_quota from public, anon, authenticated, service_role;
create index helpeat_journal_photo_quota_expiry on private.helpeat_journal_photo_quota(expires_at);

create function public.helpeat_reserve_journal_photo(p_actor uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  subject text := encode(sha256(convert_to('helpeat-journal-photo:' || p_actor::text, 'UTF8')), 'hex');
  now_at timestamptz := statement_timestamp();
begin
  if p_actor is null then return false; end if;
  delete from private.helpeat_journal_photo_quota q
  where q.expires_at <= now_at and q.subject_hash <> subject;
  insert into private.helpeat_journal_photo_quota as q (subject_hash, attempts, expires_at)
  values (subject, 1, now_at + interval '1 hour')
  on conflict (subject_hash) do update
  set attempts = case when q.expires_at <= now_at then 1 else q.attempts + 1 end,
      expires_at = case when q.expires_at <= now_at then excluded.expires_at else q.expires_at end
  where q.expires_at <= now_at or q.attempts < 6;
  return found;
end;
$$;
revoke all on function public.helpeat_reserve_journal_photo(uuid) from public, anon, authenticated, service_role;
grant execute on function public.helpeat_reserve_journal_photo(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
