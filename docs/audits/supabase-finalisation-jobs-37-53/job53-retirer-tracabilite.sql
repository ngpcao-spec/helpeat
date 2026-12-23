-- Retire uniquement le diagnostic, sans relancer ou purger de données JEV.
begin;
set local lock_timeout='500ms';
set local statement_timeout='5s';
do $restore$
declare
  definition text := pg_get_functiondef('public.jev_shared_allocate(uuid,jsonb)'::regprocedure);
begin
  if md5(definition)<>'6238968c87084075f39d3c920fa96db5' then
    raise exception 'Le code de traçabilité JEV diffère de la révision qualifiée';
  end if;
  definition := replace(definition,
    'return private.log_jev_allocation(p_consumer,(src->>''establishment_id'')::uuid,''native'',public.jev_shared_allocate_before_restaurants(p_consumer,p_refs));',
    'return public.jev_shared_allocate_before_restaurants(p_consumer,p_refs);');
  definition := replace(definition,
    'return private.log_jev_allocation(p_consumer,(src->>''establishment_id'')::uuid,''existing_alias'',public.jev_shared_read(p_consumer));',
    'return public.jev_shared_read(p_consumer);');
  definition := replace(definition,
    'return private.log_jev_allocation(p_consumer,(src->>''establishment_id'')::uuid,''canonical'',public.jev_shared_read(p_consumer));',
    'return public.jev_shared_read(p_consumer);');
  if md5(definition)<>'5c31ab50d273801d69750ae5dfca41de' then
    raise exception 'La définition historique ne correspond pas au retour attendu';
  end if;
  execute definition;
end;
$restore$;
drop trigger jev_task_trace_v1 on public.analysis_jev_batch_tasks;
drop function private.log_jev_task_transition();
drop function private.log_jev_allocation(uuid,uuid,text,jsonb);
commit;
