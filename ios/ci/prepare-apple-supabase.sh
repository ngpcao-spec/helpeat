#!/bin/bash
set -euo pipefail
umask 077
stack=${1:?Pass a new directory for the local test stack}
profile=${2:-interactive}
case "$profile" in interactive|ci) ;; *) exit 2 ;; esac
root=$(git rev-parse --show-toplevel)
cd "$root"
mkdir -p "$stack"
stack=$(cd "$stack" && pwd)
db=supabase_db_helpeat-apple-development
if [[ -e "$stack/supabase/config.toml" ]] || docker inspect "$db" >/dev/null 2>&1; then
  echo "The local Apple development stack already exists. Reuse it or choose a clean Docker environment." >&2
  exit 1
fi
mkdir "$stack/supabase"
config="$stack/supabase/config.toml"
sed -e 's/helpeat-auth-validation/helpeat-apple-development/' \
  -e '/^\[auth.hook.custom_access_token\]/,$d' test/fixtures/isolated-supabase.toml > "$config"
cat >> "$config" <<'TOML'
[auth.external.apple]
enabled = true
client_id = "com.ngpcao.helpeat"
skip_nonce_check = false
TOML
if [[ "$profile" == ci ]]; then
  sed -n '/^\[auth.hook.custom_access_token\]/,$p' test/fixtures/isolated-supabase.toml >> "$config"
  cp test/fixtures/isolated-auth-claims.sql "$stack/supabase/seed.sql"
else
  echo 'select 1;' > "$stack/supabase/seed.sql"
fi
(
  cd "$stack"
  if ! npx --yes supabase@2.118.0 start -x realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor > start.log 2>&1; then
    grep -Ei 'error|failed|unhealthy|timeout|denied|no space' start.log | tail -20 || true
    exit 1
  fi
  npx --yes supabase@2.118.0 status -o json > status.json
  jq -e '.API_URL == "http://127.0.0.1:54321"' status.json >/dev/null
  curl -fsS -H "apikey: $(jq -er .PUBLISHABLE_KEY status.json)" http://127.0.0.1:54321/auth/v1/settings |
    jq -e '.external.apple == true' >/dev/null
)
docker exec "$db" mkdir -p /tmp/journal/test /tmp/journal/supabase
docker cp test/fixtures "$db:/tmp/journal/test/fixtures"
docker cp supabase/migrations "$db:/tmp/journal/supabase/migrations"
sed -n '/^create table public.profiles (/,$p' test/fixtures/home-reviews-provisioning.sql |
  docker exec -i "$db" sh -c 'cat > /tmp/journal/home-tables.sql'
docker exec -iw /tmp/journal "$db" psql -X -U postgres -v ON_ERROR_STOP=1 < ios/ci/journal-schema.sql
echo "Local journal ready for $profile at http://127.0.0.1:54321"
