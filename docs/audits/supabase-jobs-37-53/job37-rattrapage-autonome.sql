begin;
set local lock_timeout = '2s';

do $check$
begin
  if md5(pg_get_functiondef('private.run_review_corpus_repairs(integer)'::regprocedure))
    is distinct from '3b9550be2139a23bbc93872a6ceb8ee7' then
    raise exception 'The existing corpus repair worker differs from the audited pilot';
  end if;
end;
$check$;

-- A pending row stands for the establishment, not only its first signal.
-- The worker rechecks all signals for that establishment before removing it.
create function private.enqueue_detected_review_corpus_repairs(p_establishment uuid)
returns integer
language sql
set search_path = ''
as $enqueue$
  with candidates as (
    select distinct on (s.establishment_id) s.establishment_id, s.event_id, s.reason
    from private.review_corpus_repair_signals(p_establishment) s
    order by s.establishment_id, s.reason, s.event_id
  ), inserted as (
    insert into private.review_corpus_repair_queue (establishment_id, event_id, reason)
    select establishment_id, event_id, reason from candidates
    order by establishment_id
    on conflict (establishment_id) do nothing
    returning 1
  )
  select count(*)::integer from inserted;
$enqueue$;

-- Corrections to FR/VI review text inputs can change the fingerprint
-- without changing the review count or the stored stale flag.
create function private.enqueue_review_corpus_fingerprint_repair(p_establishment uuid)
returns void
language sql
set search_path = ''
as $fingerprint$
  with corpus as materialized (
    select e.id, p.epoch, public.review_corpus_fingerprint(e.id) as fingerprint
    from public.establishments e
    cross join public.review_corpus_policy p
    where e.id = p_establishment and p.id
  )
  insert into private.review_corpus_repair_queue (establishment_id, event_id, reason)
  select c.id, c.epoch, 'source_correction' from corpus c
  where not exists (
    select 1 from public.review_corpus_states s
    where s.establishment_id = c.id and s.fingerprint is not distinct from c.fingerprint
  ) or exists (
    select 1 from public.report_corpus_scopes sc
    where sc.establishment_id = c.id and not sc.stale and sc.fingerprint <> c.fingerprint
  )
  on conflict (establishment_id) do nothing;
$fingerprint$;

create function private.capture_review_corpus_repair()
returns trigger
language plpgsql
security definer
set search_path = ''
as $capture$
declare
  current_venue uuid;
  previous_venue uuid;
  venue uuid;
begin
  if tg_table_name = 'review_corpus_policy' then
    -- A policy epoch or a resumption may affect all establishments.
    perform private.enqueue_detected_review_corpus_repairs(null);
    return null;
  end if;

  if tg_table_name = 'establishments' then
    current_venue := new.id;
  elsif tg_table_name = 'review_translations' then
    if tg_op <> 'INSERT' then
      if old.language in ('fr', 'vi') then
        select r.establishment_id into previous_venue from public.reviews r where r.id = old.review_id;
      end if;
    end if;
    if tg_op <> 'DELETE' then
      if new.language in ('fr', 'vi') then
        select r.establishment_id into current_venue from public.reviews r where r.id = new.review_id;
      end if;
    end if;
  else
    if tg_op <> 'INSERT' then
      previous_venue := old.establishment_id;
    end if;
    if tg_op <> 'DELETE' then
      current_venue := new.establishment_id;
    end if;
  end if;

  for venue in select distinct id from unnest(array[current_venue, previous_venue]) as v(id)
    where id is not null order by id
  loop
    if tg_argv[0] = 'fingerprint' then
      perform private.enqueue_review_corpus_fingerprint_repair(venue);
    else
      perform private.enqueue_detected_review_corpus_repairs(venue);
    end if;
  end loop;
  return null;
end;
$capture$;

-- The checks use the final committed shape of the caller's transaction. No
-- review or report is repaired by these triggers.
create constraint trigger corpus_repair_establishment_insert
after insert on public.establishments
deferrable initially deferred
for each row execute function private.capture_review_corpus_repair();

create constraint trigger corpus_repair_state_insert_delete
after insert or delete on public.review_corpus_states
deferrable initially deferred
for each row execute function private.capture_review_corpus_repair();

create constraint trigger corpus_repair_state_change
after update of establishment_id, policy_epoch, retained_count on public.review_corpus_states
deferrable initially deferred
for each row
when ((old.establishment_id, old.policy_epoch, old.retained_count)
      is distinct from (new.establishment_id, new.policy_epoch, new.retained_count))
execute function private.capture_review_corpus_repair();

create constraint trigger corpus_repair_state_fingerprint
after update of fingerprint on public.review_corpus_states
deferrable initially deferred
for each row
when (current_setting('home.retention_maintenance', true) is distinct from 'on'
      and old.fingerprint is distinct from new.fingerprint)
execute function private.capture_review_corpus_repair('fingerprint');

-- ingest_recent_reviews applies the retention law once before returning.
-- Its intermediate counter updates are already covered by that writer and by
-- the state/scope triggers. Evaluate this WHEN at the actual counter update.
create constraint trigger corpus_repair_counter_insert_delete
after insert or delete on public.home_review_counters
deferrable initially deferred
for each row
when (current_setting('home.retention_ingest', true) is distinct from 'on')
execute function private.capture_review_corpus_repair();

create constraint trigger corpus_repair_counter_change
after update of organization_id, establishment_id, review_count on public.home_review_counters
deferrable initially deferred
for each row
when (current_setting('home.retention_ingest', true) is distinct from 'on'
      and (old.organization_id, old.establishment_id, old.review_count)
          is distinct from (new.organization_id, new.establishment_id, new.review_count))
execute function private.capture_review_corpus_repair();

create constraint trigger corpus_repair_scope_insert
after insert on public.report_corpus_scopes
deferrable initially deferred
for each row execute function private.capture_review_corpus_repair();

create constraint trigger corpus_repair_scope_change
after update of source_run_id, establishment_id, stale on public.report_corpus_scopes
deferrable initially deferred
for each row
when ((old.source_run_id, old.establishment_id, old.stale)
      is distinct from (new.source_run_id, new.establishment_id, new.stale))
execute function private.capture_review_corpus_repair();

create constraint trigger corpus_repair_scope_fingerprint
after update of fingerprint on public.report_corpus_scopes
deferrable initially deferred
for each row
when (old.fingerprint is distinct from new.fingerprint)
execute function private.capture_review_corpus_repair('fingerprint');

create constraint trigger corpus_repair_translation_insert
after insert on public.review_translations
deferrable initially deferred
for each row
when (current_setting('home.retention_ingest', true) is distinct from 'on'
      and new.language in ('fr', 'vi'))
execute function private.capture_review_corpus_repair('fingerprint');

create constraint trigger corpus_repair_translation_change
after update of review_id, language, translated_text, source_text_sha256 on public.review_translations
deferrable initially deferred
for each row
when (current_setting('home.retention_ingest', true) is distinct from 'on'
      and (old.language in ('fr', 'vi') or new.language in ('fr', 'vi'))
      and (old.review_id, old.language, old.translated_text, old.source_text_sha256)
          is distinct from (new.review_id, new.language, new.translated_text, new.source_text_sha256))
execute function private.capture_review_corpus_repair('fingerprint');

create constraint trigger corpus_repair_translation_delete
after delete on public.review_translations
deferrable initially deferred
for each row
when (current_setting('home.retention_ingest', true) is distinct from 'on'
      and current_setting('home.retention_maintenance', true) is distinct from 'on'
      and old.language in ('fr', 'vi'))
execute function private.capture_review_corpus_repair('fingerprint');

create constraint trigger corpus_repair_publication_insert
after insert on public.analysis_parallel_reports
deferrable initially deferred
for each row
when (new.state in ('completed', 'needs_review'))
execute function private.capture_review_corpus_repair();

create constraint trigger corpus_repair_publication_change
after update of current_source_run_id, establishment_id, language, state on public.analysis_parallel_reports
deferrable initially deferred
for each row
when (new.state in ('completed', 'needs_review')
      and (old.current_source_run_id, old.establishment_id, old.language, old.state)
          is distinct from (new.current_source_run_id, new.establishment_id, new.language, new.state))
execute function private.capture_review_corpus_repair();

create constraint trigger corpus_repair_source_change
after update of status, created_at, establishment_id, language on public.historical_report_runs
deferrable initially deferred
for each row
when ((old.status, old.created_at, old.establishment_id, old.language)
      is distinct from (new.status, new.created_at, new.establishment_id, new.language))
execute function private.capture_review_corpus_repair();

create constraint trigger corpus_repair_policy_insert
after insert on public.review_corpus_policy
deferrable initially deferred
for each row
when (new.enabled and not new.paused)
execute function private.capture_review_corpus_repair();

create constraint trigger corpus_repair_policy_change
after update of enabled, paused, epoch on public.review_corpus_policy
deferrable initially deferred
for each row
when (new.enabled and not new.paused
      and (old.enabled, old.paused, old.epoch) is distinct from (new.enabled, new.paused, new.epoch))
execute function private.capture_review_corpus_repair();

-- Rebuild the same seven aggregates as the normal counter writer, for just
-- one establishment whose counter disagrees with the authoritative corpus.
create function private.rebuild_review_corpus_counter(p_establishment uuid)
returns void
language sql
set search_path = ''
as $counter$
  insert into public.home_review_counters as c (
    organization_id, establishment_id, review_count, rating_sum, negative_count,
    negative_pending, attention_total, attention_pending, attention_processed
  )
  select e.organization_id, e.id, count(r.id), coalesce(sum(r.rating), 0),
    count(*) filter (where r.rating between 1 and 3),
    count(*) filter (where r.rating between 1 and 3 and r.status in ('new', 'to_process')),
    count(*) filter (where r.rating between 1 and 3 or (r.rating = 4 and r.has_negative_feedback)),
    count(*) filter (
      where (r.rating between 1 and 3 or (r.rating = 4 and r.has_negative_feedback))
        and r.status in ('new', 'to_process')
    ),
    count(*) filter (
      where (r.rating between 1 and 3 or (r.rating = 4 and r.has_negative_feedback))
        and r.status = 'processed'
    )
  from public.establishments e
  left join public.reviews r on r.establishment_id = e.id and r.organization_id = e.organization_id
  where e.id = p_establishment
  group by e.organization_id, e.id
  on conflict (organization_id, establishment_id) do update
  set review_count = excluded.review_count, rating_sum = excluded.rating_sum,
      negative_count = excluded.negative_count, negative_pending = excluded.negative_pending,
      attention_total = excluded.attention_total, attention_pending = excluded.attention_pending,
      attention_processed = excluded.attention_processed
  where (c.review_count, c.rating_sum, c.negative_count, c.negative_pending,
         c.attention_total, c.attention_pending, c.attention_processed)
    is distinct from
        (excluded.review_count, excluded.rating_sum, excluded.negative_count, excluded.negative_pending,
         excluded.attention_total, excluded.attention_pending, excluded.attention_processed);
$counter$;

create or replace function private.run_review_corpus_repairs(p_limit integer)
returns jsonb
language plpgsql
set search_path = ''
set lock_timeout = '300ms'
as $repair$
declare
  candidate private.review_corpus_repair_queue;
  source record;
  retained integer;
  repaired integer := 0;
  skipped integer := 0;
  deferred integer := 0;
  outcome_code text;
begin
  if p_limit is null or p_limit not between 1 and 20 then
    raise exception 'CORPUS_REPAIR_BATCH_INVALID';
  end if;
  if not exists (select 1 from private.review_corpus_repair_queue where due_at <= statement_timestamp()) then
    return jsonb_build_object('empty', true, 'repaired', 0, 'skipped', 0, 'deferred', 0);
  end if;
  if not exists (select 1 from public.review_corpus_policy where enabled and not paused for share) then
    return jsonb_build_object('paused', true, 'repaired', 0, 'skipped', 0, 'deferred', 0);
  end if;

  for candidate in
    select * from private.review_corpus_repair_queue
    where due_at <= statement_timestamp()
    order by due_at, establishment_id limit p_limit for update skip locked
  loop
    if not pg_try_advisory_xact_lock(hashtextextended('recent-text-corpus:' || candidate.establishment_id::text, 0)) then
      skipped := skipped + 1;
      continue;
    end if;
    outcome_code := null;
    begin
      retained := (private.apply_recent_review_retention(candidate.establishment_id) ->> 'retained')::integer;
      if exists (
        select 1 from public.establishments e
        left join public.home_review_counters c on c.establishment_id = e.id and c.organization_id = e.organization_id
        where e.id = candidate.establishment_id and retained is distinct from coalesce(c.review_count, 0)
      ) then
        perform private.rebuild_review_corpus_counter(candidate.establishment_id);
      end if;

      for source in
        select event_id from private.review_corpus_repair_signals(candidate.establishment_id)
        where reason = 'source_superseded'
      loop
        perform private.retention_retire_source(source.event_id, 'SUPERSEDED_REPORT');
      end loop;
      if exists (select 1 from private.review_corpus_repair_signals(candidate.establishment_id)) then
        outcome_code := 'DEFERRED';
      end if;
    exception when others then
      get stacked diagnostics outcome_code = returned_sqlstate;
    end;

    if outcome_code is null then
      delete from private.review_corpus_repair_queue
      where establishment_id = candidate.establishment_id and event_id = candidate.event_id;
      repaired := repaired + 1;
    else
      update private.review_corpus_repair_queue
      set attempts = least(candidate.attempts + 1, 10), last_error_sqlstate = outcome_code,
          due_at = statement_timestamp() + make_interval(mins => least(60, 1 << candidate.attempts))
      where establishment_id = candidate.establishment_id and event_id = candidate.event_id;
      deferred := deferred + 1;
    end if;
  end loop;
  return jsonb_build_object('paused', false, 'repaired', repaired, 'skipped', skipped, 'deferred', deferred);
end;
$repair$;

revoke all on function private.enqueue_detected_review_corpus_repairs(uuid),
  private.enqueue_review_corpus_fingerprint_repair(uuid),
  private.capture_review_corpus_repair(), private.rebuild_review_corpus_counter(uuid),
  private.run_review_corpus_repairs(integer) from public, anon, authenticated, service_role;

-- Seed existing anomalies once during installation. Later events are captured
-- by the triggers, including if the old full-sweep Cron is disabled.
select private.enqueue_detected_review_corpus_repairs(null) as queued_existing_anomalies;
commit;
