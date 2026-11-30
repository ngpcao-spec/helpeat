begin;

alter table private.helpeat_push_runtime add column last_tick bigint not null default 0;

-- Only a verified, fresh Cron request is allowed to reserve a batch.
revoke execute on function public.helpeat_push_claim() from service_role;
create function public.helpeat_push_claim_tick(p_tick bigint)
returns table(id uuid)
language plpgsql security definer set search_path = ''
as $$
declare epoch bigint := floor(extract(epoch from statement_timestamp()));
begin
  if p_tick is null or p_tick < epoch - 90 or p_tick > epoch + 15 then return; end if;
  update private.helpeat_push_runtime set last_tick = p_tick
    where singleton and enabled and last_tick < p_tick;
  if not found then return; end if;
  return query select new_claim.id from public.helpeat_push_claim() new_claim;
end;
$$;
revoke all on function public.helpeat_push_claim_tick(bigint) from public, anon, authenticated, service_role;
grant execute on function public.helpeat_push_claim_tick(bigint) to service_role;

create or replace function private.helpeat_push_tick()
returns void language plpgsql set search_path = ''
as $$
declare
  tick_secret text;
  tick_time text := floor(extract(epoch from statement_timestamp()))::bigint::text;
  tick_signature text;
begin
  if not exists (select 1 from private.helpeat_push_runtime where enabled) then return; end if;
  if date_part('minute', statement_timestamp()) = 0 then
    delete from private.helpeat_notification_deliveries where scheduled_at < statement_timestamp() - interval '7 days';
  end if;
  if not exists (select 1 from private.helpeat_push_due(statement_timestamp())) then return; end if;
  select decrypted_secret into tick_secret from vault.decrypted_secrets where name = 'helpeat_push_cron_token';
  if tick_secret is null then return; end if;
  tick_signature := encode(extensions.hmac('helpeat-meal-notifications:' || tick_time, tick_secret, 'sha256'), 'hex');
  perform net.http_post(
    url := 'https://ihuztjkblywzjdruusdj.supabase.co/functions/v1/helpeat-meal-notifications',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Helpeat-Push-Time', tick_time,
      'X-Helpeat-Push-Signature', tick_signature),
    body := '{"action":"tick"}'::jsonb, timeout_milliseconds := 60000);
end;
$$;

notify pgrst, 'reload schema';
commit;
