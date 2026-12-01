begin;

create table private.helpeat_daily_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  visited_at timestamptz not null,
  location jsonb not null,
  locale text not null check (locale in ('fr','vi'))
);
create index helpeat_daily_activity_recent on private.helpeat_daily_activity(visited_at);
create table private.helpeat_daily_preparations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references private.helpeat_daily_activity(user_id) on delete cascade,
  meal_date date not null,
  meal text not null check (meal in ('breakfast','lunch','dinner')),
  scheduled_at timestamptz not null,
  expires_at timestamptz not null,
  location jsonb not null,
  locale text not null,
  prepared jsonb,
  unique (user_id, meal_date, meal)
);
create index helpeat_daily_preparation_expiry on private.helpeat_daily_preparations(expires_at);
alter table private.helpeat_daily_activity enable row level security;
alter table private.helpeat_daily_preparations enable row level security;
revoke all on private.helpeat_daily_activity, private.helpeat_daily_preparations
  from public, anon, authenticated, service_role;
alter table private.helpeat_daily_ai_runs add column server_timings jsonb;

-- Use the existing Helpeat readers for a previously authenticated Google
-- account. The assertions are transaction-local and restored before returning.
create function private.helpeat_daily_sources(p_user uuid, p_habits boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  claims text := current_setting('request.jwt.claims', true);
  result jsonb;
begin
  if not exists (select 1 from auth.identities where user_id=p_user and provider='google') then return null; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub',p_user,'role','authenticated',
    'app_metadata',jsonb_build_object('provider','google'),'amr','[{"method":"oauth"}]'::jsonb)::text,true);
  if p_habits then result := public.helpeat_habits();
  else result := public.helpeat_catalog(); end if;
  perform set_config('request.jwt.claims', coalesce(nullif(claims,''),'{}'),true);
  return result;
end;
$$;
revoke all on function private.helpeat_daily_sources(uuid,boolean) from public,anon,authenticated,service_role;

create function private.helpeat_daily_history(p_user uuid, p_date date)
returns jsonb language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('meal_date',m.meal_date,'meal_slot',m.meal_slot,'status',m.status,
    'helpeat_meal_items', coalesce((select jsonb_agg(jsonb_build_object('position',i.position,'name',i.name)
      order by i.position) from public.helpeat_meal_items i where i.meal_id=m.id and i.user_id=p_user),'[]'::jsonb))
    order by m.meal_date desc,m.meal_slot), '[]'::jsonb)
  from public.helpeat_meals m
  where m.user_id=p_user and m.status='confirmed' and m.meal_date between p_date-179 and p_date
$$;
revoke all on function private.helpeat_daily_history(uuid,date) from public,anon,authenticated,service_role;

create function private.helpeat_daily_digest(p_data jsonb)
returns text language sql immutable strict set search_path = ''
as $$ select encode(sha256(convert_to(p_data::text,'UTF8')),'hex') $$;
revoke all on function private.helpeat_daily_digest(jsonb) from public,anon,authenticated,service_role;

create function public.helpeat_daily_prepared(p_user uuid,p_date date,p_meal text,p_location jsonb,p_locale text,
  p_minute integer,p_version text,p_refresh boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  saved jsonb;
  scheduled timestamptz;
  published jsonb;
  meals jsonb;
  started timestamptz := clock_timestamp();
  phase timestamptz;
  catalogue_ms numeric;
  history_ms numeric;
begin
  -- Coordinate erasure with daily registration.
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
  select j.prepared,j.scheduled_at into saved,scheduled from private.helpeat_daily_preparations j
  where j.user_id=p_user and j.meal_date=p_date and j.meal=p_meal and j.location=p_location
    and j.locale=p_locale and j.expires_at>started and j.prepared->>'version'=p_version;
  if saved is null or saved->>'today' is distinct from (started at time zone 'Asia/Ho_Chi_Minh')::date::text
    or p_minute not between (saved->>'validFrom')::integer and (saved->>'validUntil')::integer-1
    or scheduled is distinct from ((p_date+coalesce((select case p_meal
      when 'breakfast' then n.breakfast when 'lunch' then n.lunch else n.dinner end
      from public.helpeat_notification_settings n where n.user_id=p_user),
      case p_meal when 'breakfast' then time '06:00' when 'lunch' then time '10:00' else time '16:30' end))
      at time zone 'Asia/Ho_Chi_Minh') then return null; end if;
  phase := clock_timestamp();
  published := private.helpeat_daily_sources(p_user,false);
  catalogue_ms := extract(epoch from clock_timestamp()-phase)*1000;
  phase := clock_timestamp();
  meals := private.helpeat_daily_history(p_user,(started at time zone 'Asia/Ho_Chi_Minh')::date);
  history_ms := extract(epoch from clock_timestamp()-phase)*1000;
  return jsonb_build_object('catalogueMs',catalogue_ms,'historyMs',history_ms,
    'validationMs',extract(epoch from clock_timestamp()-started)*1000)
  || case when private.helpeat_daily_digest(published)=saved->>'catalogueDigest'
      and private.helpeat_daily_digest(meals)=saved->>'historyDigest'
    then jsonb_build_object('prepared',saved)
    else jsonb_build_object('catalog',published,'meals',meals) end;
end;
$$;

create function private.helpeat_daily_prep_due(p_now timestamptz)
returns table(user_id uuid, meal_date date, meal text, scheduled_at timestamptz, location jsonb, locale text)
language sql stable set search_path = ''
as $$
  with timing as (
    select date_trunc('minute',p_now)+make_interval(mins=>minutes) as instant
    from generate_series(4,5) as offsets(minutes)
  )
  select a.user_id, local.day, slots.meal, (local.day+slots.hour) at time zone 'Asia/Ho_Chi_Minh',
    case when coalesce(nullif(p.zone,''),a.location->>'zone','') is distinct from a.location->>'zone'
      then jsonb_build_object('zone',p.zone,'coordinates',null) else a.location end,
    coalesce(p.locale,a.locale)
  from timing
  cross join lateral (select (instant at time zone 'Asia/Ho_Chi_Minh')::date as day,
    (instant at time zone 'Asia/Ho_Chi_Minh')::time as moment) local
  join private.helpeat_daily_activity a on a.visited_at>=p_now-interval '7 days'
  left join public.helpeat_profiles p on p.user_id=a.user_id
  left join public.helpeat_notification_settings n on n.user_id=a.user_id
  cross join lateral (values ('breakfast',coalesce(n.breakfast,time '06:00')),
    ('lunch',coalesce(n.lunch,time '10:00')),('dinner',coalesce(n.dinner,time '16:30'))) slots(meal,hour)
  where slots.hour>=local.moment and slots.hour-local.moment<interval '1 minute'
    and (coalesce(nullif(p.zone,''),a.location->>'zone','')<>'' or jsonb_typeof(a.location->'coordinates')='object')
    and public.helpeat_daily_ai_config(a.user_id) is not null
    and not exists (select 1 from private.helpeat_daily_preparations j
      where j.user_id=a.user_id and j.meal_date=local.day and j.meal=slots.meal)
$$;
revoke all on function private.helpeat_daily_prep_due(timestamptz) from public,anon,authenticated,service_role;

create function public.helpeat_daily_prep_claim(p_tick bigint)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  current_tick bigint := floor(extract(epoch from statement_timestamp()));
  published jsonb;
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
    published := coalesce(published,private.helpeat_daily_sources(job.user_id,false));
    meals := private.helpeat_daily_history(job.user_id,day);
    jobs := jobs || jsonb_build_array(jsonb_build_object('id',job.id,'date',job.meal_date,'meal',job.meal,
      'scheduledAt',job.scheduled_at,'location',job.location,'locale',job.locale,'today',day,'meals',meals,
      'historyDigest',private.helpeat_daily_digest(meals),'habits',private.helpeat_daily_sources(job.user_id,true),
      'settings',public.helpeat_daily_ai_config(job.user_id)));
  end loop;
  return jsonb_build_object('catalog',published,'catalogueDigest',private.helpeat_daily_digest(published),'jobs',jobs);
end;
$$;

create function public.helpeat_daily_prep_save(p_id uuid,p_prepared jsonb)
returns boolean language sql security definer set search_path = ''
as $$
  with saved as (update private.helpeat_daily_preparations set prepared=p_prepared
    where id=p_id and prepared is null and expires_at>statement_timestamp()
      and p_prepared is not null returning 1)
  select exists(select 1 from saved)
$$;

create function public.helpeat_daily_record_timings(p_run uuid,p_timings jsonb)
returns void language sql security definer set search_path = ''
as $$
  update private.helpeat_daily_ai_runs set server_timings=p_timings
    where id=p_run and state<>'pending' and server_timings is null and octet_length(p_timings::text)<=2048
$$;

revoke all on function public.helpeat_daily_prepared(uuid,date,text,jsonb,text,integer,text,boolean),
  public.helpeat_daily_prep_claim(bigint),public.helpeat_daily_prep_save(uuid,jsonb),
  public.helpeat_daily_record_timings(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.helpeat_daily_prepared(uuid,date,text,jsonb,text,integer,text,boolean),
  public.helpeat_daily_prep_claim(bigint),public.helpeat_daily_prep_save(uuid,jsonb),
  public.helpeat_daily_record_timings(uuid,jsonb) to service_role;

create function private.helpeat_daily_prep_tick()
returns void language plpgsql set search_path = ''
as $$
declare
  tick text := floor(extract(epoch from statement_timestamp()))::bigint::text;
  secret text;
begin
  delete from private.helpeat_daily_preparations where expires_at<=statement_timestamp();
  delete from private.helpeat_daily_activity where visited_at<statement_timestamp()-interval '7 days';
  if not exists(select 1 from private.helpeat_daily_prep_due(statement_timestamp())) then return; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='helpeat_push_cron_token';
  if secret is null then return; end if;
  perform net.http_post(url:='https://ihuztjkblywzjdruusdj.supabase.co/functions/v1/helpeat-daily-prepare',
    headers:=jsonb_build_object('Content-Type','application/json','X-Helpeat-Prepare-Time',tick,
      'X-Helpeat-Prepare-Signature',encode(extensions.hmac('helpeat-daily-prepare:'||tick,secret,'sha256'),'hex')),
    body:='{}'::jsonb,timeout_milliseconds:=55000);
end;
$$;
revoke all on function private.helpeat_daily_prep_tick() from public,anon,authenticated,service_role;

do $$
declare
  definition text := pg_get_functiondef('private.helpeat_erase_own_data()'::regprocedure);
  anchor text := 'delete from private.helpeat_daily_ai_runs where user_id = owner_id;';
begin
  if strpos(definition,anchor)=0 then raise exception 'HELPEAT_ERASURE_FLOW_CHANGED'; end if;
  execute replace(definition,anchor,
    'perform pg_advisory_xact_lock(hashtextextended(''helpeat-daily-activity:'' || owner_id::text, 0)); '
    ||'delete from private.helpeat_daily_activity where user_id = owner_id; '||anchor);
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    perform cron.schedule('helpeat-daily-preparation','* * * * *','select private.helpeat_daily_prep_tick()');
  end if;
end;
$$;
notify pgrst, 'reload schema';
commit;
