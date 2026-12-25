-- Action distincte à exécuter après application du correctif, recette et validation.
begin;
set local lock_timeout='500ms';
set local statement_timeout='5s';

do $start$
declare
  started timestamptz;
  watcher bigint;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('home.review_corpus_daily_pilot',0)) then
    raise exception 'Une activation est déjà en cours';
  end if;
  select j.jobid into watcher
  from cron.job j join private.review_corpus_daily_pilot p on p.watchdog_id=j.jobid
  where p.id and p.stopped_at is not null
    and j.jobname='home-reviews-corpus-daily-pilot-watch-v1' and j.username=current_user
    and not j.active and j.schedule='5-59/6 * * * *'
    and j.command='select private.watch_review_corpus_daily_pilot()';

  if current_setting('cron.timezone',true) is distinct from 'GMT'
     or not exists (
       select 1 from cron.job where jobid=37 and active and username=current_user
         and jobname='home-reviews-recent-text-retention-v1' and schedule='3-59/6 * * * *'
         and command='call private.maintain_review_corpora_short_transactions()'
     ) or 3 <> (
       select count(*) from cron.job j join (values
         (53,'2-59/6 * * * *','e3996aa2a60869fe298679b430f86e37'),
         (56,'4-59/6 * * * *','1a7e2c5a7e373ebeb202a49080814f0d'),
         (59,'* 17-22 * * *','ebcb8058d74883d4dc98687f67cb3273')
       ) v(jobid,schedule,digest) using(jobid,schedule)
       where j.active and md5(j.command)=v.digest
     ) then
    raise exception 'Les horaires ou commandes Cron diffèrent de la référence';
  end if;
  if (select count(*) from pg_trigger where not tgisinternal and tgenabled='O' and tgname like 'corpus_repair_%')<>17
     or md5(pg_get_functiondef('private.maintain_review_corpora_short_transactions()'::regprocedure))<>'1e79498fb3db64bdff5607a7070ea5c1'
     or strpos(pg_get_functiondef('private.tick_review_corpus_repairs()'::regprocedure),'private.log_corpus_repair_attempt(')=0
     or not exists (
       select 1 from public.review_corpus_policy
       where id and enabled and not paused and not ingestions_paused and max_text_reviews=150
     ) or exists (select 1 from public.review_corpus_states where retained_count>150)
     or exists (select 1 from private.review_corpus_repair_queue)
     or exists (select 1 from private.review_corpus_daily_pilot where stopped_at is null)
     or exists (select 1 from cron.job where jobname='home-reviews-corpus-daily-pilot-watch-v1'
       and jobid is distinct from watcher) then
    raise exception 'Le corpus, la file ou le superviseur ne sont pas prêts';
  end if;

  started := clock_timestamp();
  if watcher is null then
    watcher := cron.schedule('home-reviews-corpus-daily-pilot-watch-v1','5-59/6 * * * *',
      'select private.watch_review_corpus_daily_pilot()');
    if watcher is null then raise exception 'Impossible de programmer le retour automatique'; end if;
  else
    perform cron.alter_job(watcher, active => true);
  end if;
  insert into private.review_corpus_daily_pilot(id,started_at,expires_at,watchdog_id)
  values(true,started,started+interval '48 hours',watcher)
  on conflict(id) do update set started_at=excluded.started_at,expires_at=excluded.expires_at,
    watchdog_id=excluded.watchdog_id,stopped_at=null,stop_reason=null;
  perform cron.alter_job(37,schedule => '20 20 * * *');
end;
$start$;

select started_at,expires_at,watchdog_id from private.review_corpus_daily_pilot where id;
commit;
