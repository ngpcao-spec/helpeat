-- Installation séparée du pilote. Aucun changement de cadence.
begin;
set local lock_timeout = '500ms';
set local statement_timeout = '5s';

do $install$
declare
  source_definition text := pg_get_functiondef('private.retention_retire_source(uuid,text)'::regprocedure);
  deletion text := 'delete from public.historical_report_runs where id=p_source;';
begin
  if md5(source_definition) <> 'fd75005a870768f07b7e8372a3890789'
     or md5(pg_get_functiondef('private.tick_review_corpus_repairs()'::regprocedure)) <> '47b580c16726967d88c8d96e05cae4bc' then
    raise exception 'Les fonctions de rétention diffèrent de la version qualifiée';
  end if;
  if regexp_count(source_definition, deletion) <> 1 then
    raise exception 'Point de comptage du retrait introuvable';
  end if;
  execute replace(source_definition, deletion, deletion || $count$
 if found and pg_catalog.current_setting('home.corpus_trace_retired',true) ~ '^[0-9]{1,5}$' then
   perform pg_catalog.set_config('home.corpus_trace_retired',
     (pg_catalog.current_setting('home.corpus_trace_retired')::integer + 1)::text,true);
 end if;$count$);
end;
$install$;

-- A row predating deployment keeps NULL. Coalescing retains the first enqueue
-- time of the outstanding repair instead of re-dating the backlog.
alter table private.review_corpus_repair_queue add column if not exists enqueued_at timestamptz;
alter table private.review_corpus_repair_queue alter column enqueued_at set default clock_timestamp();

create function private.log_corpus_repair_attempt(
  p_attempt uuid, p_venue uuid, p_enqueued_at timestamptz, p_claimed_at timestamptz,
  p_finished_at timestamptz, p_result text, p_retired integer
) returns void language plpgsql set search_path = '' as $trace$
begin
  raise log 'CORPUS_REPAIR_TRACE_V1 %', jsonb_build_object(
    'attempt',p_attempt,'establishment',p_venue,'enqueued_at',p_enqueued_at,
    'claimed_at',p_claimed_at,'finished_at',p_finished_at,
    'resolved_at',case when p_result='resolved' then p_finished_at end,
    'total_ms',case when p_result='resolved' then
      round(extract(epoch from p_finished_at-p_enqueued_at)*1000,3) end,
    'result',p_result,'retired_sources',p_retired);
end;
$trace$;
revoke all on function private.log_corpus_repair_attempt(uuid,uuid,timestamptz,timestamptz,timestamptz,text,integer)
  from public, anon, authenticated, service_role;

create or replace procedure private.tick_review_corpus_repairs()
language plpgsql
as $tick$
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
  attempt uuid;
  claimed_at timestamptz;
  retired_sources integer;
  trace_result text;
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

    claimed_at := pg_catalog.clock_timestamp();
    claim_until := claimed_at + interval '12 minutes';
    update private.review_corpus_repair_queue set due_at = claim_until
    where establishment_id = venue and event_id = event.event_id;
    commit;
    attempt := pg_catalog.gen_random_uuid();
    perform private.log_corpus_repair_attempt(attempt, venue, event.enqueued_at, claimed_at, null, 'claimed', null);

    perform pg_catalog.set_config('transaction_timeout', '1500ms', true);
    perform pg_catalog.set_config('lock_timeout', '300ms', true);
    select exists (
      select 1 from public.review_corpus_policy p where p.id and p.enabled and not p.paused for share skip locked
    )
      into admitted;
    perform 1 from private.review_corpus_repair_queue
    where establishment_id = venue and event_id = event.event_id and due_at = claim_until;
    if not found then
      commit;
      perform private.log_corpus_repair_attempt(attempt, venue, event.enqueued_at, claimed_at,
        pg_catalog.clock_timestamp(), 'superseded', 0);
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
      perform private.log_corpus_repair_attempt(attempt, venue, event.enqueued_at, claimed_at,
        pg_catalog.clock_timestamp(), case when admitted then 'lock_deferred' else 'paused' end, 0);
      continue;
    end if;

    perform pg_catalog.set_config('home.corpus_trace_retired','0',true);
    outcome := private.repair_review_corpus_establishment(venue);
    retired_sources := pg_catalog.current_setting('home.corpus_trace_retired')::integer;
    if outcome is null then
      delete from private.review_corpus_repair_queue
      where establishment_id = venue and event_id = event.event_id and due_at = claim_until;
      repaired := repaired + 1;
      trace_result := 'resolved';
    else
      update private.review_corpus_repair_queue
      set attempts = least(event.attempts + 1, 10), last_error_sqlstate = outcome,
          due_at = pg_catalog.clock_timestamp()
            + pg_catalog.make_interval(mins => least(60, 1 << event.attempts))
      where establishment_id = venue and event_id = event.event_id and due_at = claim_until;
      deferred := deferred + 1;
      trace_result := outcome;
    end if;
    if not found then
      refreshed := refreshed + 1;
      trace_result := 'superseded';
    end if;
    commit;
    perform private.log_corpus_repair_attempt(attempt, venue, event.enqueued_at, claimed_at,
      pg_catalog.clock_timestamp(), trace_result, retired_sources);
  end loop;
  raise log 'CORPUS_REPAIR_AUTONOMOUS empty=false repaired=% busy=% deferred=% refreshed=% paused=%',
    repaired, busy, deferred, refreshed, paused;
end;
$tick$;

commit;
