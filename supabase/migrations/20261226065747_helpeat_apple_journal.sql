begin;

-- Keep the historical Google predicate for features outside the journal.
create function public.helpeat_journal_user()
returns uuid language sql stable security invoker set search_path = ''
as $$
  select case when jwt->>'is_anonymous' = 'true' then null
    when public.helpeat_google_user() is not null then auth.uid()
    when jwt->'app_metadata'->>'provider' = 'apple'
      and coalesce(jwt->'app_metadata'->'providers','["apple"]'::jsonb) = '["apple"]'::jsonb
      and jwt->'amr' @> '[{"method":"oauth"}]'::jsonb
    then auth.uid() end
  from (select auth.jwt() as jwt) s;
$$;
revoke all on function public.helpeat_journal_user() from public, anon, authenticated, service_role;
grant execute on function public.helpeat_journal_user() to authenticated;

do $$
declare
  relation text;
  routine regprocedure;
  definition text;
begin
  foreach relation in array array['helpeat_profiles', 'helpeat_notification_settings', 'helpeat_meals', 'helpeat_meal_items'] loop
    execute format('alter policy helpeat_owner on public.%I
      using (user_id = (select public.helpeat_journal_user()))
      with check (user_id = (select public.helpeat_journal_user()))', relation);
  end loop;

  -- Preserve the deployed versions, signatures, ACLs and ownership filters.
  -- Fail the transaction if any expected guard has changed.
  foreach routine in array array[
    'public.helpeat_save_preferences(text,text,time,time,time)'::regprocedure,
    'public.helpeat_habits()'::regprocedure,
    'public.helpeat_save_meal(date,text,text,text[])'::regprocedure,
    'private.helpeat_save_recommended_meal(date,text,text,text[],jsonb)'::regprocedure,
    'private.helpeat_journal_entries(date,date)'::regprocedure
  ] loop
    definition := pg_get_functiondef(routine);
    if strpos(definition, 'public.helpeat_google_user()') = 0 then
      raise exception 'Unexpected journal definition for %', routine;
    end if;
    execute replace(definition, 'public.helpeat_google_user()', 'public.helpeat_journal_user()');
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
