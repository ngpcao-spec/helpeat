begin;
set local lock_timeout = '2s';

do $schedule$
declare
  worker_name constant text := 'home-reviews-targeted-corpus-repair-v1';
  worker_schedule constant text := '4-59/6 * * * *';
  worker_command constant text := 'set statement_timeout = ''20s''; select private.run_review_corpus_repairs(20);';
  existing cron.job%rowtype;
begin
  if to_regprocedure('private.enqueue_detected_review_corpus_repairs(uuid)') is null then
    raise exception 'Install the autonomous corpus repair SQL first';
  end if;
  select * into existing from cron.job where jobname = worker_name and username = current_user;
  if found then
    if (existing.schedule, existing.command, existing.active)
      is distinct from (worker_schedule, worker_command, true) then
      raise exception 'The targeted repair job already exists with different settings';
    end if;
    return;
  end if;

  perform cron.schedule(worker_name, worker_schedule, worker_command);
end;
$schedule$;

commit;
