-- Replace the timestamp with the verified pilot start or the preceding 24-hour boundary.
begin read only;
set local lock_timeout = '350ms';
set local statement_timeout = '5s';

with boundary as (select timestamptz '__PILOT_START_UTC__' as since),
business as (
  select 'initial_import' as process, j.status::text as status, j.error_code,
    j.created_at, j.started_at, j.finished_at as ended_at
  from public.initial_import_jobs j,boundary where greatest(j.updated_at,j.finished_at)>since
  union all
  select 'review_sync',j.status::text,j.error_code,j.created_at,j.started_at,j.finished_at
  from public.review_sync_jobs j,boundary where greatest(j.updated_at,j.finished_at)>since
  union all
  select 'jev',j.status::text,j.error_code,j.created_at,j.created_at,j.completed_at
  from public.analysis_jev_batch_runs j,boundary where greatest(j.created_at,j.completed_at)>since
), activity as (
  select process,status,error_code,count(*) as records,
    count(*) filter(where created_at>=since) as started_in_window,
    round((percentile_cont(.5) within group(order by extract(epoch from ended_at-started_at)))::numeric,3) as median_s
  from business,boundary group by process,status,error_code
)
select clock_timestamp() as at,
  (select coalesce(jsonb_agg(to_jsonb(a) order by process,status,error_code),'[]'::jsonb) from activity a) as business,
  (select jsonb_build_object('initial_imports', (select count(*) from public.initial_import_jobs where lease_until>now()),
    'synchronisations',(select count(*) from public.review_sync_jobs where lease_until>now()),
    'jev_tasks',(select count(*) from public.analysis_jev_batch_tasks where lease_until>now()))) as active_leases,
  (select jsonb_build_object('recorded',count(*),'attempts',coalesce(sum(attempts),0),
    'requests',count(distinct request_sha256),'receipts',count(distinct receipt_sha256))
    from private.provider_attempt_ledger,boundary where source_relation='public.analysis_jev_batch_tasks'
    and greatest(started_at,completed_at,recorded_at)>=since) as jev_ordinary_attempts,
  (select jsonb_build_object('status',status,'stage',stage,'code',error_code,
    'tasks',(select count(*) from public.analysis_jev_batch_tasks t where t.run_id=b.id))
    from public.analysis_jev_batch_runs b where created_at=timestamptz '2026-12-21 03:27:04.751131+00') as previous_incident;
commit;
