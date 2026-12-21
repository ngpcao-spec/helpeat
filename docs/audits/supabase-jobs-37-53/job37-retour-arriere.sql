begin;
set local lock_timeout = '2s';

do $check$
begin
  if md5(pg_get_functiondef('private.run_review_corpus_repairs(integer)'::regprocedure))
    is distinct from 'cb7ec362b8c732021aa14cbdefab5265' then
    raise exception 'The corpus repair worker differs from the tested candidate';
  end if;
end;
$check$;

-- Stop only the new worker, leaving the previous sweep in place.
select cron.unschedule(jobid)
from cron.job
where jobname = 'home-reviews-targeted-corpus-repair-v1' and username = current_user;

drop trigger if exists corpus_repair_establishment_insert on public.establishments;
drop trigger if exists corpus_repair_state_insert_delete on public.review_corpus_states;
drop trigger if exists corpus_repair_state_change on public.review_corpus_states;
drop trigger if exists corpus_repair_state_fingerprint on public.review_corpus_states;
drop trigger if exists corpus_repair_counter_insert_delete on public.home_review_counters;
drop trigger if exists corpus_repair_counter_change on public.home_review_counters;
drop trigger if exists corpus_repair_scope_insert on public.report_corpus_scopes;
drop trigger if exists corpus_repair_scope_change on public.report_corpus_scopes;
drop trigger if exists corpus_repair_scope_fingerprint on public.report_corpus_scopes;
drop trigger if exists corpus_repair_translation_insert on public.review_translations;
drop trigger if exists corpus_repair_translation_change on public.review_translations;
drop trigger if exists corpus_repair_translation_delete on public.review_translations;
drop trigger if exists corpus_repair_publication_insert on public.analysis_parallel_reports;
drop trigger if exists corpus_repair_publication_change on public.analysis_parallel_reports;
drop trigger if exists corpus_repair_source_change on public.historical_report_runs;
drop trigger if exists corpus_repair_policy_insert on public.review_corpus_policy;
drop trigger if exists corpus_repair_policy_change on public.review_corpus_policy;

CREATE OR REPLACE FUNCTION private.run_review_corpus_repairs(p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
 SET lock_timeout TO '300ms'
AS $function$
declare
  candidate private.review_corpus_repair_queue;
  source record;
  repaired integer:=0;
  skipped integer:=0;
  deferred integer:=0;
  outcome_code text;
begin
  if p_limit is null or p_limit not between 1 and 20 then
    raise exception 'CORPUS_REPAIR_BATCH_INVALID';
  end if;
  if not exists (select 1 from public.review_corpus_policy where enabled and not paused for share) then
    return jsonb_build_object('paused',true,'repaired',0,'skipped',0,'deferred',0);
  end if;
  for candidate in select * from private.review_corpus_repair_queue where due_at<=statement_timestamp()
    order by due_at,establishment_id limit p_limit for update skip locked
  loop
    if not pg_try_advisory_xact_lock(hashtextextended('recent-text-corpus:'||candidate.establishment_id::text,0)) then
      skipped:=skipped+1;
      continue;
    end if;
    outcome_code:=null;
    begin
      perform private.apply_recent_review_retention(candidate.establishment_id);
      for source in select event_id from private.review_corpus_repair_signals(candidate.establishment_id)
        where reason='source_superseded'
      loop
        perform private.retention_retire_source(source.event_id,'SUPERSEDED_REPORT');
      end loop;
      if exists(select 1 from private.review_corpus_repair_signals(candidate.establishment_id)) then
        outcome_code:='DEFERRED';
      end if;
    exception when others then
      get stacked diagnostics outcome_code=returned_sqlstate;
    end;
    if outcome_code is null then
      delete from private.review_corpus_repair_queue where establishment_id=candidate.establishment_id and event_id=candidate.event_id;
      repaired:=repaired+1;
    else
      update private.review_corpus_repair_queue
        set attempts=least(candidate.attempts+1,10),last_error_sqlstate=outcome_code,
          due_at=statement_timestamp()+make_interval(mins=>least(60,1<<candidate.attempts))
        where establishment_id=candidate.establishment_id and event_id=candidate.event_id;
      deferred:=deferred+1;
    end if;
  end loop;
  return jsonb_build_object('paused',false,'repaired',repaired,'skipped',skipped,'deferred',deferred);
end $function$;

drop function private.capture_review_corpus_repair();
drop function private.enqueue_detected_review_corpus_repairs(uuid);
drop function private.enqueue_review_corpus_fingerprint_repair(uuid);
drop function private.rebuild_review_corpus_counter(uuid);

-- Existing queued events are eligible for the previous repair path.
commit;
