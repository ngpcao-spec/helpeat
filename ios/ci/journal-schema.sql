-- Applied by psql only to the CLI's disposable Postgres container.
-- The Auth schema, roles and JWT helpers are provided by Supabase itself.
create schema if not exists private;
grant usage on schema private to authenticated;
\i home-tables.sql
\i test/fixtures/catalog-sources.sql
\i supabase/migrations/20261124082946_helpeat_journal_and_habits.sql
\i supabase/migrations/20261125014237_helpeat_home_catalog.sql
\i supabase/migrations/20261125051559_helpeat_street_food_catalog.sql
\i supabase/migrations/20261127005140_helpeat_live_home_catalog.sql
create table private.dish_images (
  dish_id uuid primary key, image_url text, image_source text, image_storage_path text
);
alter table private.dish_images enable row level security;
\i supabase/migrations/20261127132027_helpeat_main_dish_images.sql
\i supabase/migrations/20261128080836_helpeat_resolve_zone_from_saved_address.sql
\i supabase/migrations/20261128082830_helpeat_name_specialty_candidates.sql
\i supabase/migrations/20261127020246_helpeat_daily_ai.sql
\i supabase/migrations/20261129005603_helpeat_public_release.sql
\i supabase/migrations/20261130004606_helpeat_recommendation_statistics.sql
\i supabase/migrations/20261203100923_helpeat_visual_journal.sql
\i supabase/migrations/20261226065747_helpeat_apple_journal.sql
notify pgrst, 'reload schema';
