import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createRealApi } from '../public/supabase.mjs'

const venue = n => 'aaaaaaaa-0000-4000-8000-00000000000' + n
const org = venue(8)
const otherOrg = venue(9)
const google = { sub: venue(7), app_metadata: { provider: 'google' }, amr: [{ method: 'oauth' }] }
const publication = {
  controls: { technical_checks_passed: true },
  current_source_run_id: 'frozen-source',
  reference_generation_id: 'source-generation',
  source_report: { ai_status: 'source_frozen', generation_id: 'source-generation',
    stored_reviews_count: 30, food_average: 4.551724137931035, food_review_count: 29 },
  statistics: { scope: { source_reviews: 30, analysed_text_reviews: 25 }, counts: { categories: {
    quality: { positive_reviews: 20, positive_including_mixed: 21, negative_reviews: 0,
      negative_including_mixed: 1, distinct_mentioned_reviews: 21 },
  } } },
  derived_report: { report: {
    categories: [{ category: 'price', text: 'NEVER-EXPORT' }, { category: 'quality', text: 'Khách khen nước dùng.' }],
    recommendations: ['NEVER-EXPORT'],
  } },
  source_reviews: ['NEVER-EXPORT'],
}
let db

async function asRole(role, claims, operation) {
  await db.exec('set role ' + role)
  try {
    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)])
    return await operation()
  } finally {
    await db.exec('reset role')
  }
}

async function quality(id, language) {
  const { rows } = await db.query('select public.helpeat_street_food_quality($1, $2) as report', [id, language])
  return rows[0].report
}

before(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema private;
    create schema auth;
    grant usage on schema private, auth to authenticated;
    create function auth.jwt() returns jsonb language sql stable as $$
      select current_setting('request.jwt.claims', true)::jsonb
    $$;
    create function auth.uid() returns uuid language sql stable as $$
      select (auth.jwt()->>'sub')::uuid
    $$;
    create function public.helpeat_google_user() returns uuid language sql stable as $$
      select auth.uid() from (select auth.jwt() as token) jwt
      where token->'amr' @> '[{"method":"oauth"}]'::jsonb
        and (token->'app_metadata'->>'provider' = 'google'
          or token->'app_metadata'->'providers' @> '["google"]'::jsonb)
    $$;
    create table public.establishments (id uuid primary key, organization_id uuid, active boolean, place_id text);
    create table private.helpeat_common_catalog (establishment_id uuid primary key, place_id text, daily jsonb);
    create table public.current_report_publications (
      establishment_id uuid, organization_id uuid, language text, generated_at timestamptz, document jsonb,
      primary key (establishment_id, language)
    );
    alter table public.current_report_publications enable row level security;
    grant select on public.current_report_publications to authenticated;
  `)
  for (let i = 1; i <= 6; i++) {
    await db.query('insert into public.establishments values ($1, $2, $3, $4)', [venue(i), org, i !== 3, 'place-' + i])
    await db.query('insert into private.helpeat_common_catalog values ($1, $2, $3)',
      [venue(i), i === 4 ? 'former-place' : 'place-' + i, { venueType: i === 2 ? 'restaurant' : 'street_food' }])
    if (i !== 6) await db.query('insert into public.current_report_publications values ($1, $2, $3, $4, $5)',
      [venue(i), i === 5 ? otherOrg : org, 'vi', '2026-07-22T13:22:06Z', publication])
  }
  const migration = new URL('../supabase/migrations/20261223034545_helpeat_street_food_quality.sql', import.meta.url)
  await db.exec(await readFile(migration, 'utf8'))
})

after(async () => db?.close())

test('projects only the dated quality section and frozen Google and JEV counts', async () => {
  await asRole('authenticated', google, async () => {
    assert.deepEqual(await quality(venue(1), 'fr'), {
      language: 'vi', generatedAt: '2026-07-22T13:22:06+00:00', summary: 'Khách khen nước dùng.',
      googleAverage: 4.551724137931035, googleCount: 29, positive: 21, negative: 1, mentioned: 21, analysed: 25,
    })
    assert.deepEqual((await db.query('select document from public.current_report_publications')).rows, [])
  })
})

test('prefers the requested language and keeps scores from a different corpus out', async () => {
  const french = structuredClone(publication)
  french.derived_report.report.categories[1].text = 'Les clients apprécient le bouillon.'
  french.source_report.generation_id = 'different-generation'
  french.statistics.counts.categories.quality.negative_including_mixed = 0
  await db.query('insert into public.current_report_publications values ($1, $2, $3, $4, $5)',
    [venue(1), org, 'fr', '2026-06-22T13:22:06Z', french])
  await asRole('authenticated', google, async () => {
    const report = await quality(venue(1), 'fr')
    assert.equal(report.language, 'fr')
    assert.equal(report.summary, 'Les clients apprécient le bouillon.')
    assert.equal(report.negative, 0)
    assert.equal(report.googleAverage, undefined)
    assert.equal(report.googleCount, undefined)
    assert.equal((await quality(venue(1), 'vi')).language, 'vi')
  })
})

test('requires a visible street-food address with the same place and report organisation', async () => {
  await asRole('authenticated', google, async () => {
    for (const n of [2, 3, 4, 5, 6]) assert.equal(await quality(venue(n), 'vi'), null)
    assert.equal(await quality(venue(1), 'en'), null)
  })
})

test('withholds unpublished quality analysis and restricts the read to Google sign-ins', async () => {
  const draft = structuredClone(publication)
  draft.controls.technical_checks_passed = false
  await db.query('insert into public.current_report_publications values ($1, $2, $3, $4, $5)',
    [venue(6), org, 'vi', '2026-12-22T13:22:06Z', draft])
  await asRole('authenticated', google, async () => assert.equal(await quality(venue(6), 'vi'), null))
  await asRole('anon', {}, async () => assert.rejects(quality(venue(1), 'vi'), /permission denied/i))
  await asRole('authenticated', { ...google, amr: [{ method: 'password' }] },
    async () => assert.rejects(quality(venue(1), 'vi'), /HELPEAT_CATALOG_AUTH_REQUIRED/))
})

test('client reads the detail RPC with just the restaurant and display language', async () => {
  const calls = []
  const client = { rpc: (name, params) => {
    calls.push([name, params])
    return Promise.resolve({ data: { language: 'vi', summary: 'Khách khen nước dùng.' } })
  } }
  const { api } = createRealApi({}, 'http://localhost/', client)
  assert.deepEqual(calls, [])
  assert.equal((await api('street-food-quality', 'GET', { id: venue(1), locale: 'fr' })).language, 'vi')
  assert.deepEqual(calls, [['helpeat_street_food_quality', { p_establishment: venue(1), p_language: 'fr' }]])
})
