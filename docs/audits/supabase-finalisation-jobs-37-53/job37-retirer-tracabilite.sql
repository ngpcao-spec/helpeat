-- Interrompre le pilote avec job37-arreter-pilote.sql avant ce retrait.
begin;
set local lock_timeout='500ms';
set local statement_timeout='5s';
do $restore$
begin
  if to_regclass('private.review_corpus_daily_pilot') is not null then
    if exists (select 1 from private.review_corpus_daily_pilot where stopped_at is null) then
      raise exception 'Le pilote est encore actif';
    end if;
  end if;
  if md5(pg_get_functiondef('private.retention_retire_source(uuid,text)'::regprocedure))<>'911d1bc625f01bbf24214810099c5ec5'
     or md5(pg_get_functiondef('private.tick_review_corpus_repairs()'::regprocedure))<>'15fb0d825898270c309dddd09d2b4027' then
    raise exception 'Le code de traçabilité diffère de la révision qualifiée';
  end if;
end;
$restore$;

-- Preserve the original routine body, including its three whitespace-only lines.
do $restore_source$
declare
  original_definition text := $saved_source$CREATE OR REPLACE FUNCTION private.retention_retire_source(p_source uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.historical_report_runs;b public.analysis_jev_batch_runs;sc public.report_corpus_scopes;r public.analysis_parallel_reports;t text;prior text;begin
@restore_single_space@

 if p_reason in ('CORPUS_REVIEW_REMOVED','CORPUS_CHANGED','REVIEW_METADATA_CHANGED','SUPERSEDED_REPORT','SHARED_FROZEN_DATA_EXPIRED')
  and exists(select 1 from private.manual_report_attempts where source_run_id=p_source) then return false; end if;
 select * into s from public.historical_report_runs where id=p_source;
 if s.id is null then return true;end if; perform pg_advisory_xact_lock(hashtextextended('recent-text-corpus:'||s.establishment_id::text,0)); select * into s from public.historical_report_runs where id=p_source for update; if s.id is null then return true;end if;
 if p_reason in('CORPUS_REVIEW_REMOVED','CORPUS_CHANGED','REVIEW_METADATA_CHANGED') and private.report_frozen_allowed(p_source) and s.status in('queued','running','retry') then return false;end if;
 if exists(select 1 from public.report_generation_requests where source_run_id=p_source and shared_jev_version is not null)
 and exists(select 1 from public.analysis_jev_batch_tasks bt join public.analysis_jev_batch_runs br on br.id=bt.run_id where br.current_source_run_id=p_source and bt.request_count=1 and bt.receipt is null and bt.lease_until>clock_timestamp()) then return false;end if; select * into b from public.analysis_jev_batch_runs where current_source_run_id=p_source;
 if b.id is not null and (exists(select 1 from public.analysis_jev_batch_tasks where run_id=b.id and status='reserved' and lease_until>now()) or b.sol_request_count=1 and b.sol_receipt is null and b.sol_lease_until>now()) then
  update public.analysis_jev_batch_runs set armed=false where id=b.id;
  update public.report_corpus_scopes set stale=true,stale_reason=p_reason where source_run_id=p_source;
  return false;
 end if;
 select * into sc from public.report_corpus_scopes where source_run_id=p_source;
 select * into r from public.analysis_parallel_reports where current_source_run_id=p_source;
 if sc.source_run_id is not null then insert into private.retired_report_scopes(establishment_id,language,organization_id,report_id,source_run_id,generated_at,review_count,period_start,period_end,reason)
  values(s.establishment_id,s.language,s.organization_id,r.id,s.id,r.generated_at,sc.review_count,sc.period_start,sc.period_end,p_reason)
  on conflict(establishment_id,language) do update set report_id=excluded.report_id,source_run_id=excluded.source_run_id,generated_at=excluded.generated_at,review_count=excluded.review_count,period_start=excluded.period_start,period_end=excluded.period_end,retired_at=now(),reason=excluded.reason;end if;
 perform private.record_retention_attempt('public.analysis_jev_batch_runs',to_jsonb(b));
 perform private.record_retention_attempt('public.analysis_jev_batch_tasks',to_jsonb(x)) from public.analysis_jev_batch_tasks x where run_id=b.id;
 insert into private.retired_generation_keys select id,source_run_id,now(),(select epoch from public.review_corpus_policy) from public.report_generation_requests where source_run_id=p_source on conflict do nothing;
 prior=current_setting('home.retention_maintenance',true);perform set_config('home.retention_maintenance','on',true);
 -- Explicit reviewed current-pipeline tables only. FK constraints remain on.
@restore_single_space@
 perform private.preserve_retiring_shared_jev(p_source);delete from private.shared_jev_consumers where consumer_id=p_source; delete from public.report_corpus_scopes where source_run_id=p_source;
 delete from public.report_generation_abandonments where source_run_id=p_source;
 delete from public.report_generation_requests where source_run_id=p_source;
 delete from public.analysis_jev_batch_tasks where run_id=b.id;
 delete from public.analysis_jev_batch_runs where id=b.id;
 delete from public.analysis_parallel_reports where current_source_run_id=p_source;
 delete from public.analysis_parallel_launch_preparations where current_source_run_id=p_source;
 delete from public.historical_report_runs where id=p_source;
@restore_single_space@
 perform set_config('home.retention_maintenance',coalesce(prior,''),true);return true;
end $function$$saved_source$;
begin
  execute replace(original_definition,'@restore_single_space@',chr(32));
  if md5(pg_get_functiondef('private.retention_retire_source(uuid,text)'::regprocedure))<>'fd75005a870768f07b7e8372a3890789' then
    raise exception 'La définition restaurée ne correspond pas à la source';
  end if;
end;
$restore_source$;

CREATE OR REPLACE PROCEDURE private.tick_review_corpus_repairs()
 LANGUAGE plpgsql
AS $procedure$
declare
  waiting uuid[];
  venue uuid;
  event private.review_corpus_repair_queue;
  claim_until timestamptz;
  outcome text;
  admitted boolean;
  repaired integer := 0;
  busy integer := 0;
  deferred integer := 0;
  refreshed integer := 0;
  paused boolean := false;
  stop_admitting_at timestamptz := pg_catalog.clock_timestamp() + interval '17 seconds';
begin
  select pg_catalog.array_agg(q.establishment_id order by q.due_at, q.establishment_id) into waiting
  from (
    select establishment_id, due_at from private.review_corpus_repair_queue
    where due_at <= pg_catalog.statement_timestamp()
    order by due_at, establishment_id limit 20
  ) q;
  if waiting is null then
    raise log 'CORPUS_REPAIR_AUTONOMOUS empty=true repaired=0 busy=0 deferred=0';
    return;
  end if;

  foreach venue in array waiting loop
    exit when pg_catalog.clock_timestamp() >= stop_admitting_at;
    perform pg_catalog.set_config('transaction_timeout', '1500ms', true);
    perform pg_catalog.set_config('lock_timeout', '300ms', true);
    if not exists (
      select 1 from public.review_corpus_policy p where p.id and p.enabled and not p.paused for share skip locked
    ) then
      paused := true;
      commit;
      exit;
    end if;

    select * into event from private.review_corpus_repair_queue
    where establishment_id = venue and due_at <= pg_catalog.statement_timestamp()
    for update skip locked;
    if not found then
      commit;
      continue;
    end if;
    if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('recent-text-corpus:' || venue::text, 0)) then
      busy := busy + 1;
      commit;
      continue;
    end if;

    -- Commit the reservation before repairing. If PostgreSQL has to terminate
    -- a slow transaction, the event remains and other venues can go next.
    claim_until := pg_catalog.clock_timestamp() + interval '12 minutes';
    update private.review_corpus_repair_queue set due_at = claim_until
    where establishment_id = venue and event_id = event.event_id;
    commit;

    perform pg_catalog.set_config('transaction_timeout', '1500ms', true);
    perform pg_catalog.set_config('lock_timeout', '300ms', true);
    select exists (
      select 1 from public.review_corpus_policy p where p.id and p.enabled and not p.paused for share skip locked
    )
      into admitted;
    -- Do not hold a queue row lock while repairing the corpus. A new trigger
    -- can invalidate this reservation, and the final write checks it again.
    perform 1 from private.review_corpus_repair_queue
    where establishment_id = venue and event_id = event.event_id and due_at = claim_until;
    if not found then
      commit;
      continue;
    end if;
    if not admitted or not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('recent-text-corpus:' || venue::text, 0)) then
      if admitted then
        busy := busy + 1;
      else
        paused := true;
      end if;
      update private.review_corpus_repair_queue set due_at = event.due_at
      where establishment_id = venue and event_id = event.event_id and due_at = claim_until;
      commit;
      continue;
    end if;

    outcome := private.repair_review_corpus_establishment(venue);
    if outcome is null then
      delete from private.review_corpus_repair_queue
      where establishment_id = venue and event_id = event.event_id and due_at = claim_until;
      repaired := repaired + 1;
    else
      update private.review_corpus_repair_queue
      set attempts = least(event.attempts + 1, 10), last_error_sqlstate = outcome,
          due_at = pg_catalog.clock_timestamp()
            + pg_catalog.make_interval(mins => least(60, 1 << event.attempts))
      where establishment_id = venue and event_id = event.event_id and due_at = claim_until;
      deferred := deferred + 1;
    end if;
    if not found then
      refreshed := refreshed + 1;
    end if;
    -- Release the corpus lock before moving on to the next establishment.
    commit;
  end loop;
  raise log 'CORPUS_REPAIR_AUTONOMOUS empty=false repaired=% busy=% deferred=% refreshed=% paused=%',
    repaired, busy, deferred, refreshed, paused;
end;
$procedure$;

alter table private.review_corpus_repair_queue alter column enqueued_at drop default;
drop function private.log_corpus_repair_attempt(uuid,uuid,timestamptz,timestamptz,timestamptz,text,integer);
commit;
