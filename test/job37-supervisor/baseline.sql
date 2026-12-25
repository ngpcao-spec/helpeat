begin;
select cron.alter_job(37,schedule=>'20 20 * * *');
insert into private.review_corpus_daily_pilot(id, started_at, expires_at, watchdog_id)
values (true,now()-interval '48 hours 2 seconds',now()-interval '2 seconds',61);

do $baseline$
declare
  detail text;
begin
  begin
    perform private.watch_review_corpus_daily_pilot();
    raise exception 'The original supervisor should hit SQLSTATE 42501';
  exception when insufficient_privilege then
    get stacked diagnostics detail = message_text;
    if detail not like '%permission denied for table job%' then raise; end if;
  end;
  if (select stopped_at from private.review_corpus_daily_pilot where id) is not null
    or (select schedule from cron.job where jobid=37) <> '20 20 * * *' then
    raise exception 'The failing rollback should leave the pilot open';
  end if;
  raise notice 'OK original watchdog reproduces SQLSTATE 42501 with the Cron role';
end;
$baseline$;
rollback;

-- État laissé par l’arrêt manuel effectué après l’échéance du pilote.
insert into private.review_corpus_daily_pilot(id, started_at, expires_at, watchdog_id, stopped_at, stop_reason)
values (true,now()-interval '49 hours',now()-interval '1 hour',61,now(),'operator');
