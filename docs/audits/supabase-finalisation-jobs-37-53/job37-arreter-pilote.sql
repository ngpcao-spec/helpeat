-- Retour manuel. Le même chemin est utilisé par le Cron de surveillance.
begin;
set local lock_timeout='500ms';
set local statement_timeout='5s';
select private.finish_review_corpus_daily_pilot('operator',clock_timestamp()) as result;
select jobid,schedule,active,md5(command) as command_digest
from cron.job where jobid in (37,53,56,59) order by jobid;
commit;
