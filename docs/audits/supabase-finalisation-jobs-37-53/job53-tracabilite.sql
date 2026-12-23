-- Observabilité seulement. Aucune modification des règles ou du job 53.
begin;
set local lock_timeout='500ms';
set local statement_timeout='5s';

create function private.log_jev_allocation(p_consumer uuid,p_venue uuid,p_path text,p_rows jsonb)
returns jsonb language plpgsql set search_path='' as $trace$
declare
  ready_reuse integer;
  waiting integer;
  owned_pending integer;
  blocked integer;
begin
  select count(*) filter(where x->>'state'='ready' and x->>'owned'='false'),
    count(*) filter(where x->>'state'='pending' and x->>'owned'='false'),
    count(*) filter(where x->>'state'='pending' and x->>'owned'='true'),
    count(*) filter(where x->>'state' in ('unknown','failed','expired'))
  into ready_reuse,waiting,owned_pending,blocked
  from jsonb_array_elements(p_rows) x;
  raise log 'JEV_ALLOCATION_TRACE_V1 %',jsonb_build_object(
    'consumer',p_consumer,'establishment',p_venue,'path',p_path,
    'references',jsonb_array_length(p_rows),'reused_ready',ready_reuse,'waiting',waiting,
    'owned_pending',owned_pending,'blocked',blocked);
  return p_rows;
exception when others then
  raise log 'JEV_ALLOCATION_TRACE_V1 unavailable sqlstate=%',sqlstate;
  return p_rows;
end;
$trace$;
revoke all on function private.log_jev_allocation(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function private.log_jev_allocation(uuid,uuid,text,jsonb) to service_role;

do $install$
declare
  definition text := pg_get_functiondef('public.jev_shared_allocate(uuid,jsonb)'::regprocedure);
  direct_path text := 'return public.jev_shared_allocate_before_restaurants(p_consumer,p_refs);';
  alias_read text := 'return public.jev_shared_read(p_consumer);';
begin
  if md5(definition)<>'5c31ab50d273801d69750ae5dfca41de'
     or md5(pg_get_functiondef('private.cleanup_shared_jev()'::regprocedure))<>'f45d71e770ffc7dc4333193aa5c03d50' then
    raise exception 'Les fonctions JEV diffèrent de la version qualifiée';
  end if;
  definition := replace(definition,direct_path,
    'return private.log_jev_allocation(p_consumer,(src->>''establishment_id'')::uuid,''native'',public.jev_shared_allocate_before_restaurants(p_consumer,p_refs));');
  definition := replace(definition,chr(10)||'  '||alias_read,
    chr(10)||'  return private.log_jev_allocation(p_consumer,(src->>''establishment_id'')::uuid,''existing_alias'',public.jev_shared_read(p_consumer));');
  definition := replace(definition,chr(10)||' '||alias_read,
    chr(10)||' return private.log_jev_allocation(p_consumer,(src->>''establishment_id'')::uuid,''canonical'',public.jev_shared_read(p_consumer));');
  if regexp_count(definition,'private[.]log_jev_allocation[(]')<>3 then
    raise exception 'Les trois points de décision JEV ne sont pas identifiés';
  end if;
  execute definition;
end;
$install$;

create function private.log_jev_task_transition()
returns trigger language plpgsql set search_path='' as $trace$
declare
  run_context record;
begin
  select r.purpose,r.current_source_run_id,r.sync_job_id,r.shared_jev_version is not null as shared,
    r.policy_epoch,r.source_manifest_sha256,a.restart_of
  into run_context
  from public.analysis_jev_batch_runs r
  left join private.manual_report_attempts a on a.source_run_id=r.current_source_run_id
  where r.id=new.run_id;
  raise log 'JEV_TASK_TRACE_V1 %',jsonb_build_object(
    'stage',case when new.receipt_sha256 is distinct from old.receipt_sha256 then 'receipt' else 'reservation' end,
    'task',new.id,'run',new.run_id,'consumer',coalesce(run_context.current_source_run_id,new.run_id),
    'sync',run_context.sync_job_id,'shared',run_context.shared,'restart_of',run_context.restart_of,
    'policy_epoch',run_context.policy_epoch,
    'purpose',case when run_context.purpose in ('new_reviews','report','manual') then run_context.purpose end,
    'source_manifest',case when run_context.source_manifest_sha256 ~ '^[a-f0-9]{64}$' then run_context.source_manifest_sha256 end,
    'request_sha256',case when new.request_sha256 ~ '^[a-f0-9]{64}$' then new.request_sha256 end,
    'receipt_sha256',case when new.receipt_sha256 ~ '^[a-f0-9]{64}$' then new.receipt_sha256 end,
    'provider_request',case when new.provider_request_id ~ '^[A-Za-z0-9:_-]{1,96}$' then new.provider_request_id end,
    'at',clock_timestamp());
  return new;
exception when others then
  raise log 'JEV_TASK_TRACE_V1 unavailable sqlstate=%',sqlstate;
  return new;
end;
$trace$;

revoke all on function private.log_jev_task_transition() from public, anon, authenticated, service_role;
create trigger jev_task_trace_v1 after update of request_count,receipt_sha256 on public.analysis_jev_batch_tasks
  for each row when ((new.request_count=1 and old.request_count is distinct from new.request_count)
    or (new.receipt_sha256 is not null and old.receipt_sha256 is distinct from new.receipt_sha256))
  execute function private.log_jev_task_transition();

commit;
