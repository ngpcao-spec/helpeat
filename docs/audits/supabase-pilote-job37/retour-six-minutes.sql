begin;
set local lock_timeout = '1s';
set local statement_timeout = '5s';

do $rollback$
declare
  current_job cron.job%rowtype;
begin
  select * into strict current_job from cron.job where jobid=37;
  if current_job.jobname <> 'home-reviews-recent-text-retention-v1'
     or not current_job.active
     or current_job.username <> 'postgres'
     or current_job.command <> 'call private.maintain_review_corpora_short_transactions()'
     or current_job.schedule not in ('20 20 * * *', '3-59/6 * * * *') then
    raise exception 'Job 37 configuration has changed since this pilot';
  end if;
  if current_job.schedule = '20 20 * * *' then
    perform cron.alter_job(37, schedule => '3-59/6 * * * *');
  end if;
end;
$rollback$;

select clock_timestamp() as verified_at, jobid, schedule, active, md5(command) as command_digest
from cron.job where jobid in (37,53,56) order by jobid;
commit;
