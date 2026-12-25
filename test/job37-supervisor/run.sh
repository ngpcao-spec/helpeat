#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
lab=test/job37-supervisor
sql=docs/audits/supabase-finalisation-jobs-37-53
container="job37-pg-$RANDOM"
image='supabase/postgres:17.12.0.013@sha256:3771a6424beda96d6fd60e4648d4c8839da3d1363927803d5f82244560efb3bd'

docker run --detach --name "$container" --network none \
  -e POSTGRES_USER=supabase_admin -e POSTGRES_PASSWORD=job37-local-fixture \
  -e POSTGRES_INITDB_ARGS=--auth-local=trust "$image" \
  postgres -c config_file=/etc/postgresql/postgresql.conf -c cron.database_name=postgres \
  -c cron.timezone=GMT -c cron.use_background_workers=off -c cron.host=/var/run/postgresql
trap 'docker rm --force "$container" >/dev/null' EXIT

for attempt in {1..90}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U supabase_admin -d postgres >/dev/null; then
    break
  fi
  if (( attempt == 90 )); then
    docker logs --tail 70 "$container"
    exit 1
  fi
  sleep 1
done

as_admin() {
  docker exec -i "$container" psql -XqAt -v ON_ERROR_STOP=1 -U supabase_admin -d postgres
}

as_cron() {
  { echo 'set session authorization postgres;'; cat; } | as_admin
}

as_admin < "$lab/fixture.sql"
as_cron < "$sql/job37-pilote-48h.sql"
as_cron < "$lab/baseline.sql"
as_cron < "$sql/job37-corriger-superviseur.sql"

# Adapter uniquement les empreintes des deux fonctions métier remplacées par des doublures.
IFS='|' read -r maintainer_digest expiry_digest < <(as_cron <<'SQL'
select md5(pg_get_functiondef('private.maintain_review_corpora_short_transactions()'::regprocedure)),
       md5(command) from cron.job where jobid=53;
SQL
)

activate_fixture() {
  sed -e "s/1e79498fb3db64bdff5607a7070ea5c1/$maintainer_digest/" \
      -e "s/e3996aa2a60869fe298679b430f86e37/$expiry_digest/" \
      "$sql/job37-activer-pilote.sql" | as_cron
}

await_rollback() {
  local watcher=$1 expected_reason=$2 expected_pending=$3
  local result
  for attempt in {1..35}; do
    result=$(as_cron <<SQL
select coalesce(p.stop_reason,''),
  (select schedule from cron.job where jobid=37),
  (select count(*) from cron.job where jobid=$watcher),
  exists (select 1 from cron.job_run_details where jobid=$watcher and username='postgres'
    and status='succeeded' and end_time>=p.stopped_at),
  (select count(*) from private.review_corpus_repair_queue)
from private.review_corpus_daily_pilot p where id;
SQL
)
    if [[ "$result" == "$expected_reason|3-59/6 * * * *|0|t|$expected_pending" ]]; then
      echo "OK $expected_reason via pg_cron, schedule restored, watchdog retired"
      return
    fi
    sleep 1
  done
  echo "Expected $expected_reason, got $result" >&2
  as_cron <<< "select username,status,return_message from cron.job_run_details where jobid=$watcher order by runid desc limit 4;"
  docker logs --tail 50 "$container"
  return 1
}

activate_fixture
watcher=$(as_cron <<< 'select watchdog_id from private.review_corpus_daily_pilot where id;')
[[ "$watcher" == 61 ]]
echo 'OK activation reuses the previously deactivated watchdog'
as_cron <<'SQL'
begin;
update private.review_corpus_daily_pilot
set started_at=statement_timestamp()-interval '48 hours 2 seconds',
    expires_at=statement_timestamp()-interval '2 seconds' where id;
select cron.alter_job(watchdog_id, schedule=>'1 second') from private.review_corpus_daily_pilot where id;
commit;
SQL
await_rollback "$watcher" elapsed_48h 0

activate_fixture
watcher=$(as_cron <<< 'select watchdog_id from private.review_corpus_daily_pilot where id;')
[[ "$watcher" =~ ^[0-9]+$ && "$watcher" != 61 ]]
as_cron <<'SQL'
begin;
insert into private.review_corpus_repair_queue values
  (statement_timestamp()-interval '25 minutes',statement_timestamp()-interval '13 minutes');
select cron.alter_job(watchdog_id, schedule=>'1 second') from private.review_corpus_daily_pilot where id;
commit;
SQL
await_rollback "$watcher" overdue_repair 1

as_cron <<'SQL'
do $verified$
begin
  if private.watch_review_corpus_daily_pilot() <> 'inactive'
    or (select jobs from private.fixture_protected_jobs)
       is distinct from (select jsonb_agg(to_jsonb(j) order by jobid) from cron.job j where jobid in (53,56,59))
    or has_function_privilege('authenticated','private.finish_review_corpus_daily_pilot(text,timestamptz)','EXECUTE')
    or has_table_privilege('cron.job','UPDATE,DELETE') then
    raise exception 'Repeated shutdown, unrelated Cron jobs or permissions changed';
  end if;
end;
$verified$;
SQL
echo 'OK repeated shutdown, protected job definitions and Cron permissions'
