-- Installe uniquement le superviseur. L'activation nécessite un second SQL.
begin;
set local lock_timeout = '500ms';
set local statement_timeout = '5s';

create table private.review_corpus_daily_pilot (
  id boolean primary key default true check (id),
  started_at timestamptz not null,
  expires_at timestamptz not null,
  watchdog_id bigint not null,
  stopped_at timestamptz,
  stop_reason text
);
alter table private.review_corpus_daily_pilot enable row level security;
revoke all on private.review_corpus_daily_pilot from public, anon, authenticated, service_role;

create function private.finish_review_corpus_daily_pilot(p_reason text, p_at timestamptz)
returns text language plpgsql set search_path = '' as $stop$
declare
  p private.review_corpus_daily_pilot;
  sweep cron.job;
  outcome text := p_reason;
begin
  select * into p from private.review_corpus_daily_pilot where id and stopped_at is null for update;
  if not found then return 'inactive'; end if;

  select * into sweep from cron.job where jobid=37 for update;
  if sweep.jobname is distinct from 'home-reviews-recent-text-retention-v1'
     or sweep.username is distinct from current_user
     or sweep.command is distinct from 'call private.maintain_review_corpora_short_transactions()'
     or sweep.active is distinct from true
     or sweep.schedule not in ('20 20 * * *','3-59/6 * * * *') then
    outcome := 'job37_manually_changed';
  elsif sweep.schedule='20 20 * * *' then
    perform cron.alter_job(37,schedule => '3-59/6 * * * *');
  end if;

  update private.review_corpus_daily_pilot
  set stopped_at=p_at,stop_reason=outcome where id;
  if exists (
    select 1 from cron.job where jobid=p.watchdog_id and username=current_user
      and jobname='home-reviews-corpus-daily-pilot-watch-v1'
      and command='select private.watch_review_corpus_daily_pilot()'
  ) then
    perform cron.unschedule(p.watchdog_id);
  end if;
  raise log 'CORPUS_DAILY_PILOT_END reason=%',outcome;
  return outcome;
end;
$stop$;

create function private.watch_review_corpus_daily_pilot(p_at timestamptz default statement_timestamp())
returns text language plpgsql set search_path = '' as $watch$
declare
  p private.review_corpus_daily_pilot;
  since_run bigint;
  success56 timestamptz;
  failures56 integer;
begin
  perform pg_catalog.set_config('lock_timeout','350ms',true);
  select * into p from private.review_corpus_daily_pilot where id and stopped_at is null;
  if not found then return 'inactive'; end if;
  if p_at < p.started_at then return 'pending'; end if;
  if p_at >= p.expires_at then
    return private.finish_review_corpus_daily_pilot('elapsed_48h',p_at);
  end if;
  if not exists (
    select 1 from cron.job where jobid=37 and active and schedule='20 20 * * *'
      and username=current_user and command='call private.maintain_review_corpora_short_transactions()'
  ) then
    return private.finish_review_corpus_daily_pilot('job37_changed',p_at);
  end if;
  if not exists (
    select 1 from cron.job where jobid=56 and active and schedule='4-59/6 * * * *'
      and md5(command)='1a7e2c5a7e373ebeb202a49080814f0d'
  ) then
    return private.finish_review_corpus_daily_pilot('job56_changed',p_at);
  end if;
  if not exists (
    select 1 from public.review_corpus_policy
    where id and enabled and not paused and not ingestions_paused and max_text_reviews=150
  ) or exists (
    select 1 from public.review_corpus_states where retained_count>150
  ) then
    return private.finish_review_corpus_daily_pilot('retention_policy_or_limit',p_at);
  end if;
  if exists (
    select 1 from private.review_corpus_repair_queue
    where enqueued_at<p_at-interval '24 minutes' and due_at<p_at-interval '12 minutes'
  ) then
    return private.finish_review_corpus_daily_pilot('overdue_repair',p_at);
  end if;

  -- Recent Cron receipts only. No scan of the reviews or source documents.
  select runid-1200 into since_run from cron.job_run_details order by runid desc limit 1;
  if exists (
    select 1 from cron.job_run_details
    where runid>=since_run and jobid=37 and start_time>=p.started_at
      and start_time>p_at-interval '24 minutes' and start_time<=p_at and status='failed'
  ) then
    return private.finish_review_corpus_daily_pilot('daily_sweep_failed',p_at);
  end if;
  select max(start_time) into success56 from cron.job_run_details
  where runid>=since_run and jobid=56 and status='succeeded'
    and start_time>=p.started_at and start_time>p_at-interval '24 minutes' and start_time<=p_at;
  select count(*) into failures56 from cron.job_run_details
  where runid>=since_run and jobid=56 and status='failed'
    and start_time>coalesce(success56,p.started_at) and start_time>p_at-interval '24 minutes' and start_time<=p_at;
  if failures56>=2 or coalesce(success56,p.started_at)<p_at-interval '18 minutes' then
    return private.finish_review_corpus_daily_pilot('job56_unavailable',p_at);
  end if;
  return 'healthy';
end;
$watch$;

revoke all on function private.finish_review_corpus_daily_pilot(text,timestamptz),
  private.watch_review_corpus_daily_pilot(timestamptz) from public, anon, authenticated, service_role;
commit;
