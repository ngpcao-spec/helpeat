create extension if not exists pg_cron version '1.6.4';

alter role postgres nosuperuser inherit bypassrls;
revoke insert, update, delete on cron.job from public, postgres;
grant usage on schema cron to postgres;
grant select on cron.job, cron.job_run_details to postgres;
grant execute on function cron.alter_job(bigint,text,text,text,text,boolean),
  cron.unschedule(bigint), cron.schedule(text,text,text) to postgres;
grant create, usage on schema public to postgres;
create schema private authorization postgres;

do $setup$
begin
  if exists (select 1 from cron.job) then
    raise exception 'Expected a disposable database without scheduled jobs';
  end if;
end;
$setup$;

set session authorization postgres;

do $permissions$
begin
  if current_user <> 'postgres' or session_user <> 'postgres'
    or current_setting('server_version_num') <> '170012'
    or (select extversion from pg_extension where extname='pg_cron') <> '1.6.4'
    or current_setting('cron.timezone') <> 'GMT'
    or current_setting('cron.use_background_workers') <> 'off'
    or not exists (select 1 from pg_roles where rolname=current_user and not rolsuper and rolbypassrls)
    or not exists (select 1 from pg_class where oid='cron.job'::regclass
      and relrowsecurity and relowner='supabase_admin'::regrole)
    or not has_table_privilege('cron.job','SELECT')
    or has_table_privilege('cron.job','UPDATE,DELETE')
    or not has_table_privilege('cron.job_run_details','SELECT')
    or not has_function_privilege('cron.alter_job(bigint,text,text,text,text,boolean)','EXECUTE')
    or not has_function_privilege('cron.unschedule(bigint)','EXECUTE') then
    raise exception 'The database or effective Cron privileges differ from production';
  end if;
end;
$permissions$;

create table public.review_corpus_policy
  (id boolean, enabled boolean, paused boolean, ingestions_paused boolean, max_text_reviews integer);
insert into public.review_corpus_policy values (true,true,false,false,150);
create table public.review_corpus_states (retained_count integer);
create table private.review_corpus_repair_queue (enqueued_at timestamptz, due_at timestamptz);

create procedure private.maintain_review_corpora_short_transactions()
language plpgsql as $$begin null; end;$$;
create function private.log_corpus_repair_attempt() returns void language plpgsql as $$begin return; end;$$;
create procedure private.tick_review_corpus_repairs()
language plpgsql as $$begin perform private.log_corpus_repair_attempt(); end;$$;
create schema helpeat_nightly;
create function helpeat_nightly.production_tick() returns integer language sql as $$select 0$$;

create table private.fixture_trigger_source (id integer);
create function private.fixture_trigger() returns trigger language plpgsql as $$begin return new; end;$$;
do $triggers$
begin
  for i in 1..17 loop
    execute format('create trigger %I before insert on private.fixture_trigger_source
      for each row execute function private.fixture_trigger()', 'corpus_repair_fixture_'||i);
  end loop;
end;
$triggers$;

reset session authorization;
select setval('cron.jobid_seq',36);
set session authorization postgres;
select cron.schedule('home-reviews-recent-text-retention-v1','3-59/6 * * * *',
  'call private.maintain_review_corpora_short_transactions()');
reset session authorization;
select setval('cron.jobid_seq',52);
set session authorization postgres;
select cron.schedule('home-reviews-shared-review-jev-expiry-v1','2-59/6 * * * *','select 53');
reset session authorization;
select setval('cron.jobid_seq',55);
set session authorization postgres;
select cron.schedule('home-reviews-targeted-corpus-repair-v1','4-59/6 * * * *',
  'call private.tick_review_corpus_repairs()');
reset session authorization;
select setval('cron.jobid_seq',58);
set session authorization postgres;
select cron.schedule('helpeat-outing-night-storage-v1','* 17-22 * * *',
  'select helpeat_nightly.production_tick();');
reset session authorization;
select setval('cron.jobid_seq',60);
set session authorization postgres;
begin;
select cron.schedule('home-reviews-corpus-daily-pilot-watch-v1','5-59/6 * * * *',
  'select private.watch_review_corpus_daily_pilot()');
select cron.alter_job(61, active=>false);
commit;

create table private.fixture_protected_jobs as
  select jsonb_agg(to_jsonb(j) order by jobid) as jobs from cron.job j where jobid in (53,56,59);
