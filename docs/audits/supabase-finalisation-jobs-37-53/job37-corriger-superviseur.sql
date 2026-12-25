-- Mise à jour du superviseur installé par job37-pilote-48h.sql.
begin;
set local lock_timeout = '500ms';
set local statement_timeout = '5s';

create or replace function private.finish_review_corpus_daily_pilot(p_reason text, p_at timestamptz)
returns text language plpgsql set search_path = '' as $stop$
declare
  p private.review_corpus_daily_pilot;
  sweep cron.job;
  outcome text := p_reason;
begin
  select * into p from private.review_corpus_daily_pilot where id and stopped_at is null for update;
  if not found then return 'inactive'; end if;

  -- L’état du pilote sérialise sa clôture. Les changements Cron passent par son API.
  select * into sweep from cron.job where jobid=37;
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

commit;
