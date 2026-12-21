begin;
set local lock_timeout = '1s';
set local statement_timeout = '5s';

do $pilot$
begin
  if current_setting('cron.timezone', true) is distinct from 'GMT' then
    raise exception 'The Cron timezone differs from the validated GMT schedule';
  end if;
  if not exists (
    select 1 from cron.job where jobid = 37 and active
      and jobname = 'home-reviews-recent-text-retention-v1'
      and schedule = '3-59/6 * * * *'
      and command = 'call private.maintain_review_corpora_short_transactions()'
      and username = 'postgres'
  ) then
    raise exception 'Job 37 differs from the validated pre-pilot configuration';
  end if;
  if not exists (
    select 1 from cron.job where jobid = 56 and active
      and schedule = '4-59/6 * * * *'
      and command = 'call private.tick_review_corpus_repairs()'
  ) or not exists (
    select 1 from cron.job where jobid = 53 and active and schedule = '2-59/6 * * * *'
      and md5(command) = 'e3996aa2a60869fe298679b430f86e37'
  ) then
    raise exception 'A protected job differs from the validated configuration';
  end if;
  if (select count(*) from pg_trigger where not tgisinternal and tgenabled = 'O'
      and tgname like 'corpus_repair_%') <> 17
     or md5(pg_get_functiondef('private.tick_review_corpus_repairs()'::regprocedure)) <> '47b580c16726967d88c8d96e05cae4bc'
     or md5(pg_get_functiondef('private.maintain_review_corpora_short_transactions()'::regprocedure)) <> '1e79498fb3db64bdff5607a7070ea5c1' then
    raise exception 'The autonomous capture or short-lock protection differs from the audited release';
  end if;
  if exists(select 1 from private.review_corpus_repair_queue)
     or not exists(select 1 from public.review_corpus_policy where id and enabled and not paused
       and not ingestions_paused and max_text_reviews = 150) then
    raise exception 'Pending repair or unverified retention policy';
  end if;

  perform cron.alter_job(37, schedule => '20 20 * * *');
end;
$pilot$;

with start as (select clock_timestamp() at)
select at as pilot_start_utc, at + interval '24 hours' as pilot_end_utc,
  (select runid from cron.job_run_details order by runid desc limit 1) as start_runid,
  (select schedule from cron.job where jobid=37) as schedule
from start;
commit;
