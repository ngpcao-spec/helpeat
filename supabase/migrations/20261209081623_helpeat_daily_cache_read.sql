begin;

-- Observe a generation without reserving another provider call.
create function public.helpeat_daily_ai_read(p_user uuid, p_hash text, p_alternative text default null)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object('state', r.state, 'id', r.id, 'alternative', r.context_hash <> p_hash,
      'result', case when r.state = 'success' then r.result end)
    from private.helpeat_daily_ai_runs r
    where r.user_id = p_user and r.context_hash in (p_hash, p_alternative)
    order by (r.context_hash = p_hash) desc, r.created_at desc, r.id desc
    limit 1
  ), '{"state":"missing"}'::jsonb);
$$;
revoke all on function public.helpeat_daily_ai_read(uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.helpeat_daily_ai_read(uuid,text,text) to service_role;

commit;
