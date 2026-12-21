begin;
set local lock_timeout = '2s';

do $check$
begin
  if not exists(select 1 from cron.job where jobid=37 and schedule='3-59/6 * * * *'
      and command='call private.maintain_review_corpora_short_transactions()') then
    raise exception 'The full sweep command differs from the deployed release';
  end if;
  if exists(select 1 from cron.job where jobname='home-reviews-targeted-corpus-repair-v1' and username=current_user
      and command<>'call private.tick_review_corpus_repairs()') then
    raise exception 'The autonomous consumer command differs from the deployed release';
  end if;
end;
$check$;

select cron.unschedule(jobid) from cron.job
where jobname='home-reviews-targeted-corpus-repair-v1' and username=current_user;

select cron.alter_job(37, command => 'select private.maintain_recent_review_corpora_observed()');

drop procedure private.tick_review_corpus_repairs();
drop procedure private.maintain_review_corpora_short_transactions();
drop function private.repair_review_corpus_establishment(uuid);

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
drop function private.capture_review_corpus_repair();
drop function private.enqueue_detected_review_corpus_repairs(uuid);
drop function private.enqueue_review_corpus_fingerprint_repair(uuid);
drop function private.rebuild_review_corpus_counter(uuid);

-- The existing corpus repair queue and all of its events remain available.
commit;
