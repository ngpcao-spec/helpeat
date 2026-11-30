begin;

alter table public.helpeat_notification_settings
  add column enabled boolean not null default false,
  add column timezone text not null default 'Asia/Ho_Chi_Minh' check (timezone = 'Asia/Ho_Chi_Minh'),
  add column onboarding_status text not null default 'pending' check (onboarding_status in ('pending', 'later', 'denied', 'enabled')),
  add column updated_at timestamptz not null default now(),
  add column last_test_at timestamptz;

-- Preserve the existing preferences RPC and owner RLS. Only the verified
-- push endpoint can record consent or change the account's enabled flag.
revoke insert, update on public.helpeat_notification_settings from authenticated;
grant insert (user_id, breakfast, lunch, dinner), update (breakfast, lunch, dinner)
  on public.helpeat_notification_settings to authenticated;

create function private.helpeat_touch_notification_settings()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := statement_timestamp();
  return new;
end;
$$;
revoke all on function private.helpeat_touch_notification_settings() from public, anon, authenticated;
create trigger helpeat_touch_notification_settings
before update on public.helpeat_notification_settings
for each row execute function private.helpeat_touch_notification_settings();

create index helpeat_notification_breakfast_idx on public.helpeat_notification_settings (breakfast) where enabled;
create index helpeat_notification_lunch_idx on public.helpeat_notification_settings (lunch) where enabled;
create index helpeat_notification_dinner_idx on public.helpeat_notification_settings (dinner) where enabled;

create table private.helpeat_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.helpeat_notification_settings(user_id) on delete cascade,
  installation_id uuid not null unique,
  endpoint text not null unique check (char_length(endpoint) <= 1500),
  p256dh text not null,
  auth_secret text not null,
  active boolean not null default true,
  revision uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index helpeat_push_subscriptions_owner_idx on private.helpeat_push_subscriptions (user_id, active);

create table private.helpeat_notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.helpeat_notification_settings(user_id) on delete cascade,
  installation_id uuid not null,
  subscription_id uuid references private.helpeat_push_subscriptions(id) on delete set null,
  subscription_revision uuid not null,
  meal_date date not null,
  meal_slot text not null check (meal_slot in ('breakfast','lunch','dinner')),
  scheduled_at timestamptz not null,
  status text not null default 'reserved' check (status in ('reserved','accepted','expired','failed','uncertain','skipped')),
  sent_at timestamptz,
  error_code integer,
  unique (user_id, installation_id, meal_date, meal_slot)
);
create index helpeat_notification_deliveries_schedule_idx on private.helpeat_notification_deliveries (scheduled_at);
create index helpeat_notification_deliveries_subscription_idx on private.helpeat_notification_deliveries (subscription_id);

create table private.helpeat_push_test_accounts (subject_hash text primary key);
-- Take a one-time copy of the existing authorized test accounts.
insert into private.helpeat_push_test_accounts
select unnest(pilot_hashes) from private.helpeat_daily_ai_config where singleton;

create table private.helpeat_push_runtime (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
insert into private.helpeat_push_runtime default values;

alter table private.helpeat_push_subscriptions enable row level security;
alter table private.helpeat_notification_deliveries enable row level security;
alter table private.helpeat_push_test_accounts enable row level security;
alter table private.helpeat_push_runtime enable row level security;
revoke all on private.helpeat_push_subscriptions, private.helpeat_notification_deliveries,
  private.helpeat_push_test_accounts, private.helpeat_push_runtime from public, anon, authenticated, service_role;

create function private.helpeat_push_due(p_now timestamptz)
returns table(user_id uuid, installation_id uuid, sub_id uuid, revision uuid, meal_date date,
  meal_slot text, scheduled_at timestamptz)
language sql stable set search_path = ''
as $$
  with clock as (
    select p_now at time zone 'Asia/Ho_Chi_Minh' as local_now,
      (p_now - interval '10 minutes') at time zone 'Asia/Ho_Chi_Minh' as local_start
  ), minutes as (
    select local_now::date as day,
      case when local_start::date = local_now::date then local_start::time else time '00:00' end as from_time,
      local_now::time as to_time from clock
    union all
    select local_start::date, local_start::time, time '24:00' from clock where local_start::date <> local_now::date
  ), slots as (
    select s.user_id, m.day, 'breakfast' as meal, s.breakfast as hour from minutes m
      join public.helpeat_notification_settings s on s.enabled and s.breakfast between m.from_time and m.to_time
    union all
    select s.user_id, m.day, 'lunch', s.lunch from minutes m
      join public.helpeat_notification_settings s on s.enabled and s.lunch between m.from_time and m.to_time
    union all
    select s.user_id, m.day, 'dinner', s.dinner from minutes m
      join public.helpeat_notification_settings s on s.enabled and s.dinner between m.from_time and m.to_time
  )
  select slots.user_id, sub.installation_id, sub.id, sub.revision, slots.day, slots.meal,
    (slots.day + slots.hour) at time zone 'Asia/Ho_Chi_Minh'
  from slots join private.helpeat_push_subscriptions sub on sub.user_id = slots.user_id and sub.active
  where not exists (
    select 1 from public.helpeat_meals meal where meal.user_id = slots.user_id
      and meal.meal_date = slots.day and meal.meal_slot = slots.meal and meal.status = 'confirmed'
  ) and not exists (
    select 1 from private.helpeat_notification_deliveries sent where sent.user_id = slots.user_id
      and sent.installation_id = sub.installation_id and sent.meal_date = slots.day and sent.meal_slot = slots.meal
  );
$$;
revoke all on function private.helpeat_push_due(timestamptz) from public, anon, authenticated, service_role;

create function public.helpeat_push_claim()
returns table(id uuid)
language sql security definer set search_path = ''
as $$
  insert into private.helpeat_notification_deliveries as delivery
    (user_id, installation_id, subscription_id, subscription_revision, meal_date, meal_slot, scheduled_at)
  select user_id, installation_id, sub_id, revision, meal_date, meal_slot, scheduled_at
    from private.helpeat_push_due(statement_timestamp())
    where exists (select 1 from private.helpeat_push_runtime where enabled)
    order by scheduled_at, sub_id, meal_slot limit 60
  on conflict (user_id, installation_id, meal_date, meal_slot) do nothing
  returning delivery.id;
$$;

create function public.helpeat_push_pending(p_delivery uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('endpoint', sub.endpoint, 'p256dh', sub.p256dh, 'auth', sub.auth_secret,
    'subscriptionId', sub.id, 'revision', sub.revision, 'date', d.meal_date, 'meal', d.meal_slot,
    'locale', coalesce(profile.locale, 'vi'))
  from private.helpeat_notification_deliveries d
  join private.helpeat_push_subscriptions sub on sub.id = d.subscription_id
    and sub.user_id = d.user_id and sub.revision = d.subscription_revision and sub.active
  join public.helpeat_notification_settings settings on settings.user_id = d.user_id and settings.enabled
  left join public.helpeat_profiles profile on profile.user_id = d.user_id
  where d.id = p_delivery and d.status = 'reserved' and d.scheduled_at >= statement_timestamp() - interval '10 minutes'
    and exists (select 1 from private.helpeat_push_runtime where enabled)
    and (d.meal_date + case d.meal_slot when 'breakfast' then settings.breakfast
      when 'lunch' then settings.lunch else settings.dinner end) at time zone settings.timezone = d.scheduled_at
    and not exists (select 1 from public.helpeat_meals meal where meal.user_id = d.user_id
      and meal.meal_date = d.meal_date and meal.meal_slot = d.meal_slot and meal.status = 'confirmed');
$$;

create function public.helpeat_push_finish(p_delivery uuid, p_subscription uuid, p_revision uuid,
  p_status text, p_error integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_status not in ('accepted','expired','failed','uncertain','skipped') then
    raise exception 'invalid' using errcode = '22023';
  end if;
  if p_delivery is not null then
    update private.helpeat_notification_deliveries set status = p_status, error_code = p_error,
      sent_at = case when p_status = 'accepted' then statement_timestamp() end
      where id = p_delivery and status = 'reserved';
  end if;
  if p_status in ('accepted','expired') then
    update private.helpeat_push_subscriptions set active = p_status <> 'expired',
      last_used_at = statement_timestamp()
      where id = p_subscription and revision = p_revision and active;
  end if;
end;
$$;

create function public.helpeat_push_device(p_user uuid, p_installation uuid, p_action text,
  p_subscription jsonb default null, p_endpoint text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  can_test boolean;
  test_data jsonb;
begin
  if p_user is null or p_installation is null then raise exception 'invalid' using errcode = '22023'; end if;
  if p_action = 'detach' then
    delete from private.helpeat_push_subscriptions where user_id = p_user and installation_id = p_installation;
    return '{}'::jsonb;
  end if;
  insert into public.helpeat_profiles(user_id) values (p_user) on conflict (user_id) do nothing;
  insert into public.helpeat_notification_settings(user_id) values (p_user) on conflict (user_id) do nothing;
  can_test := exists (select 1 from private.helpeat_push_test_accounts
    where subject_hash = encode(sha256(convert_to(p_user::text, 'UTF8')), 'hex'));

  if p_action in ('later','denied') then
    update public.helpeat_notification_settings set onboarding_status = p_action
      where user_id = p_user and onboarding_status = 'pending';
  elsif p_action = 'disable' then
    update public.helpeat_notification_settings set enabled = false, onboarding_status = 'later' where user_id = p_user;
  elsif p_action in ('enable','renew') then
    if p_action = 'renew' and not exists (select 1 from private.helpeat_push_subscriptions
      where user_id = p_user and installation_id = p_installation) then
      raise exception 'invalid' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('helpeat-push:' || (p_subscription->>'endpoint'), 0));
    delete from private.helpeat_push_subscriptions where endpoint = p_subscription->>'endpoint'
      and installation_id <> p_installation;
    insert into private.helpeat_push_subscriptions as sub (user_id, installation_id, endpoint, p256dh, auth_secret)
    values (p_user, p_installation, p_subscription->>'endpoint', p_subscription->>'p256dh', p_subscription->>'auth')
    on conflict (installation_id) do update set user_id = excluded.user_id, endpoint = excluded.endpoint,
      p256dh = excluded.p256dh, auth_secret = excluded.auth_secret, active = true, revision = gen_random_uuid()
    where (sub.user_id, sub.endpoint, sub.p256dh, sub.auth_secret, sub.active)
      is distinct from (excluded.user_id, excluded.endpoint, excluded.p256dh, excluded.auth_secret, true);
    if p_action = 'enable' then
      update public.helpeat_notification_settings set enabled = true, onboarding_status = 'enabled' where user_id = p_user;
    end if;
  elsif p_action = 'test' then
    if not can_test then return jsonb_build_object('error','forbidden'); end if;
    select jsonb_build_object('endpoint', sub.endpoint, 'p256dh', sub.p256dh, 'auth', sub.auth_secret,
      'subscriptionId', sub.id, 'revision', sub.revision, 'locale', coalesce(profile.locale,'vi'))
    into test_data from private.helpeat_push_subscriptions sub
    left join public.helpeat_profiles profile on profile.user_id = sub.user_id
    where sub.user_id = p_user and sub.installation_id = p_installation and sub.active and sub.endpoint = p_endpoint;
    if test_data is null then return jsonb_build_object('error','notifyUnavailable'); end if;
    update public.helpeat_notification_settings set last_test_at = statement_timestamp()
      where user_id = p_user and enabled and (last_test_at is null or last_test_at <= statement_timestamp() - interval '1 minute');
    if not found then return jsonb_build_object('error','rateLimit'); end if;
    return test_data;
  elsif p_action <> 'status' then
    raise exception 'invalid' using errcode = '22023';
  end if;

  return (select jsonb_build_object('enabled', settings.enabled, 'onboarding', settings.onboarding_status, 'testAllowed', can_test,
    'sending', exists (select 1 from private.helpeat_push_runtime where enabled), 'associated', sub.id is not null,
    'expired', coalesce(not sub.active and sub.endpoint = p_endpoint, false),
    'registered', coalesce(sub.active and sub.endpoint = coalesce(p_subscription->>'endpoint', p_endpoint), false))
    from public.helpeat_notification_settings settings
    left join private.helpeat_push_subscriptions sub on sub.installation_id = p_installation and sub.user_id = p_user
    where settings.user_id = p_user);
end;
$$;

revoke all on function public.helpeat_push_device(uuid,uuid,text,jsonb,text), public.helpeat_push_claim(),
  public.helpeat_push_pending(uuid), public.helpeat_push_finish(uuid,uuid,uuid,text,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.helpeat_push_device(uuid,uuid,text,jsonb,text), public.helpeat_push_claim(),
  public.helpeat_push_pending(uuid), public.helpeat_push_finish(uuid,uuid,uuid,text,integer) to service_role;

create function private.helpeat_push_tick()
returns void language plpgsql set search_path = ''
as $$
declare tick_secret text;
begin
  if not exists (select 1 from private.helpeat_push_runtime where enabled) then return; end if;
  if date_part('minute', statement_timestamp()) = 0 then
    delete from private.helpeat_notification_deliveries where scheduled_at < statement_timestamp() - interval '7 days';
  end if;
  if not exists (select 1 from private.helpeat_push_due(statement_timestamp())) then return; end if;
  select decrypted_secret into tick_secret from vault.decrypted_secrets where name = 'helpeat_push_cron_token';
  if tick_secret is null then return; end if;
  perform net.http_post(
    url := 'https://ihuztjkblywzjdruusdj.supabase.co/functions/v1/helpeat-meal-notifications',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || tick_secret),
    body := '{"action":"tick"}'::jsonb, timeout_milliseconds := 60000);
end;
$$;
revoke all on function private.helpeat_push_tick() from public, anon, authenticated, service_role;

do $$
declare job_id bigint;
begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    job_id := cron.schedule('helpeat-meal-notifications', '* * * * *', 'select private.helpeat_push_tick()');
    perform cron.alter_job(job_id, active := false);
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
