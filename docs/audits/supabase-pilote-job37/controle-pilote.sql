-- Replace the timestamp with the verified start recorded in lancement.json.
begin read only;
set local lock_timeout = '350ms';
set local statement_timeout = '5s';

with boundary as (select timestamptz '__PILOT_START_UTC__' as since),
status_window as materialized (
  select j.jobid, j.runid, j.start_time, j.end_time, j.status
  from cron.job_run_details j
  where j.runid >= (select runid-500 from cron.job_run_details order by runid desc limit 1)
    and j.jobid in (7,8,9,36,37,38,53,55,56)
), review_counts as materialized (
  select establishment_id, count(*) n from public.reviews group by establishment_id
), anomalies as materialized (
  select establishment_id, reason from private.review_corpus_repair_signals(null)
)
select clock_timestamp() as at,
  current_setting('cron.timezone', true) as cron_timezone,
  (select jsonb_agg(jsonb_build_object('id',jobid,'name',jobname,'role',username,'active',active,
    'schedule',schedule,'digest',md5(command)) order by jobid) from cron.job) as all_jobs,
  (select count(*) from pg_trigger where not tgisinternal and tgenabled='O'
    and tgname like 'corpus_repair_%') as active_capture_triggers,
  (select jsonb_build_object('enabled',enabled,'paused',paused,'max_text_reviews',max_text_reviews,
    'ingestions_paused',ingestions_paused) from public.review_corpus_policy where id) as policy,
  (select jsonb_build_object('establishments',count(*),'with_reviews',count(*) filter(where coalesce(r.n,0)>0),
    'total',coalesce(sum(r.n),0),'max_per_establishment',coalesce(max(r.n),0),
    'over_150',count(*) filter(where r.n>150),
    'state_mismatch',count(*) filter(where coalesce(r.n,0) is distinct from s.retained_count))
    from public.establishments e left join review_counts r on r.establishment_id=e.id
    left join public.review_corpus_states s on s.establishment_id=e.id) as reviews,
  (select jsonb_build_object('pending',count(*),'due',count(*) filter(where due_at<=now()),
    'oldest_due',min(due_at),'retries',count(*) filter(where last_error_sqlstate is not null),
    'latest_error',max(last_error_sqlstate)) from private.review_corpus_repair_queue) as queue,
  (select jsonb_build_object('detected',count(*),'missing_queue',count(*) filter(where not exists (
    select 1 from private.review_corpus_repair_queue q where q.establishment_id=a.establishment_id))) from anomalies a) as repair_signals,
  (select count(*) from public.report_corpus_scopes sc left join public.review_corpus_states s using(establishment_id)
    where sc.fingerprint is distinct from s.fingerprint and not sc.stale) as scope_fingerprint_mismatch,
  (select jsonb_build_object('events',count(*),'purged',coalesce(sum(purged_count),0),
    'over_150_after_retention',count(*) filter(where after_count>150))
    from public.review_retention_events,boundary where created_at>=since) as retention_events,
  (select coalesce(jsonb_object_agg(reason,n),'{}'::jsonb) from (
    select reason,count(*) n from private.retired_report_scopes,boundary where retired_at>=since group by reason
  ) retired) as sources_retired,
  (select jsonb_agg(to_jsonb(s) order by runid) from status_window s,boundary
    where start_time>=since and (jobid in (37,53,56) or status='failed')) as cron_recent,
  (select count(*) from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid()
    and state='active' and wait_event_type='Lock') as lock_waiters,
  (select stats_reset from extensions.pg_stat_statements_info) as stats_reset;
commit;
