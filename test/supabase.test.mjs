import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createRealApi, googleClaims, journalClaims, googleOptions, googleReturn } from '../public/supabase.mjs'

const sql = path => readFile(new URL('../supabase/' + path, import.meta.url), 'utf8')
const userA = 'aaaaaaaa-0000-4000-8000-000000000001'
const userB = 'bbbbbbbb-0000-4000-8000-000000000002'
const claims = (sub, provider = 'google', method = 'oauth') => ({
  sub, app_metadata: { provider, providers: [provider] }, amr: [{ method }],
})
let db
let day
let yesterday
const query = (statement, params) => db.query(statement, params)
const rows = async (statement, params) => (await query(statement, params)).rows
const save = (date, slot, status, dishes) => query('select public.helpeat_save_meal($1, $2, $3, $4) as id', [date, slot, status, dishes])
const getHabits = async () => (await rows('select public.helpeat_habits() as habits'))[0].habits
const resetRole = () => db.exec('reset role')

async function session(token, role = 'authenticated') {
  await db.exec('set role ' + role)
  await query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(token)])
}

before(async () => {
  db = new PGlite()
  await db.exec(String.raw`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin;
    create schema auth;
    create schema private;
    grant usage on schema auth to authenticated, anon;
    create table auth.users (id uuid primary key);
    create table auth.identities (user_id uuid references auth.users(id), provider text);
    create function auth.jwt() returns jsonb language sql stable
      as $$ select current_setting('request.jwt.claims', true)::jsonb $$;
    create function auth.uid() returns uuid language sql stable
      as $$ select (auth.jwt()->>'sub')::uuid $$;
  `)
  await query('insert into auth.users values ($1), ($2)', [userA, userB])
  await db.exec(await sql('migrations/20261124082946_helpeat_journal_and_habits.sql'))
  await db.exec(await sql('migrations/20261127020246_helpeat_daily_ai.sql'))
  await db.exec(await sql('migrations/20261127071259_helpeat_daily_ai_format.sql'))
  await db.exec(await sql('migrations/20261129005603_helpeat_public_release.sql'))
  const [dates] = await rows(`
    select today::text as today, (today - 1)::text as yesterday
    from (select (now() at time zone 'Asia/Ho_Chi_Minh')::date as today) as clock
  `)
  day = dates.today
  yesterday = dates.yesterday
})

after(async () => db?.close())

test('Supabase OAuth uses the Pages callback and accepts OAuth claims bound to Google', () => {
  assert.deepEqual(googleOptions('https://ngpcao-spec.github.io/helpeat/'), {
    redirectTo: 'https://ngpcao-spec.github.io/helpeat/?mode=real', queryParams: { prompt: 'select_account' },
  })
  assert.ok(googleClaims(claims(userA)))
  assert.equal(googleClaims(claims(userA, 'google', 'password')), false)
  assert.equal(googleClaims(claims(userA, 'github')), false)
})

test('OAuth return cleanup preserves the real mode and removes aborted PKCE or provider parameters', () => {
  const root = 'https://ngpcao-spec.github.io/helpeat/?mode=real'
  assert.deepEqual(googleReturn(root + '&code=example&sb_flow_id=fixture#today'), { href: root + '#today', hasCode: true })
  assert.deepEqual(googleReturn(root + '#error=access_denied&error_description=fixture'), { href: root, hasCode: false })
  assert.deepEqual(googleReturn(root + '#sb=&access_token=fixture&refresh_token=fixture'), { href: root, hasCode: false })
  assert.equal(googleReturn(root + '#journal'), null)
})

test('opening AI admits Google identities and erasing Helpeat keeps shared accounts and other journals', async () => {
  const config = async id => (await rows('select public.helpeat_daily_ai_config($1) as settings', [id]))[0].settings
  await resetRole()
  try {
    await query("insert into auth.identities values ($1,'google'),($2,'github')", [userA, userB])
    await db.exec("create table public.home_organization_fixture(owner_id uuid references auth.users(id))")
    await query('insert into public.home_organization_fixture values ($1)', [userA])
    await db.exec("update private.helpeat_daily_ai_config set enabled=true,model='gpt-6.1-terra',format_version='compact_v1'")
    assert.equal(await config(userA), null)
    await db.exec('update private.helpeat_daily_ai_config set public_access=true')
    assert.deepEqual(await config(userA), { model: 'gpt-6.1-terra', effort: 'high' })
    assert.equal(await config(userB), null)
    await query("insert into auth.identities values ($1,'google')", [userB])
    assert.ok(await config(userB))

    await session(claims(userB))
    await save(day, 'dinner', 'confirmed', ['B test effacement'])
    await session(claims(userA))
    await save(day, 'dinner', 'confirmed', ['A test effacement'])
    await assert.rejects(config(userB), { code: '42501' })
    await session(claims(userA, 'github'))
    await assert.rejects(query('select public.helpeat_erase_data()'), { code: '42501' })
    await resetRole()
    await query(`insert into private.helpeat_daily_ai_runs (user_id,context_hash,meal,model,effort,candidate_count,state,result)
      values ($1,'one','dinner','gpt-6.1-terra','high',1,'success','[]'),($2,'two','dinner','gpt-6.1-terra','high',1,'success','[]')`,
    [userA, userB])
    await session(claims(userA))
    await query('select public.helpeat_erase_data()')
    await resetRole()
    assert.deepEqual(await rows('select user_id from public.helpeat_meals where meal_date=$1 and meal_slot=$2', [day, 'dinner']),
      [{ user_id: userB }])
    assert.deepEqual(await rows('select user_id from private.helpeat_daily_ai_runs'), [{ user_id: userB }])
    assert.deepEqual(await rows('select owner_id from public.home_organization_fixture'), [{ owner_id: userA }])
    assert.deepEqual(await rows('select id from auth.users order by id'), [{ id: userA }, { id: userB }])
    assert.equal(await config(userA), null)
    assert.ok(await config(userB))
    await db.exec('update private.helpeat_daily_ai_config set public_access=false')
    assert.equal(await config(userB), null)
  } finally {
    await resetRole()
    await db.exec('delete from public.helpeat_meals; delete from private.helpeat_daily_ai_runs; delete from private.helpeat_erasure_guard')
  }
})

test('public sign-in accepts new and existing Google accounts and signs out only Helpeat locally', async () => {
  const base = 'https://ngpcao-spec.github.io/helpeat/'
  let verified = claims(userA)
  let activeSession = null
  const builder = { select: () => builder, eq: () => builder, maybeSingle: async () => ({ data: null }) }
  const client = {
    from: () => builder,
    rpc: async () => ({ data: { source: 'HOME Reviews', version: 1, restaurants: [] } }),
    auth: {
      getSession: async () => ({ data: { session: activeSession } }),
      getClaims: async () => ({ data: { claims: verified } }),
      signOut: async options => {
        assert.deepEqual(options, { scope: 'local' })
        activeSession = null
        return { data: null }
      },
      signInWithOAuth: async options => {
        assert.deepEqual(options, { provider: 'google', options: {
          redirectTo: base + '?mode=real', queryParams: { prompt: 'select_account' },
        } })
        return { data: null }
      },
    },
  }
  const real = createRealApi({}, base, client)
  assert.equal((await real.api('session')).google, true)
  await real.signIn()
  for (const id of [userB, userA]) {
    verified = claims(id)
    activeSession = { user: { id } }
    assert.equal((await real.api('session')).account.id, id)
    assert.equal((await real.api('session')).account.id, id)
    await real.api('logout', 'POST')
    assert.equal((await real.api('session')).account, null)
  }
  verified = claims(userB, 'github')
  activeSession = { user: { id: userB } }
  assert.equal((await real.api('session')).authenticationError, 'signInRequired')
})

test('a slow startup can still restore a verified Google session after eight seconds', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  const profileRequested = Promise.withResolvers()
  const profile = Promise.withResolvers()
  const client = {
    from: table => ({
      select() { return this },
      eq() { return this },
      async maybeSingle() {
        if (table !== 'helpeat_profiles') return { data: null }
        profileRequested.resolve()
        return profile.promise
      },
    }),
    auth: {
      getSession: async () => ({ data: { session: { user: { id: userA } } } }),
      getClaims: async () => ({ data: { claims: claims(userA) } }),
    },
  }
  const real = createRealApi({}, 'https://ngpcao-spec.github.io/helpeat/', client)
  const opening = real.api('session')
  await profileRequested.promise
  context.mock.timers.tick(15_000)
  profile.resolve({ data: { locale: 'fr', zone: 'Nha Trang' } })
  const { account } = await opening
  assert.equal(account.id, userA)
  assert.equal(account.preferences.zone, 'Nha Trang')
})

test('startup stops waiting when Supabase has not answered after thirty seconds', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  const client = { auth: { getSession: () => new Promise(() => {}) } }
  const real = createRealApi({}, 'https://ngpcao-spec.github.io/helpeat/', client)
  const failure = assert.rejects(real.api('session'), { message: 'serverUnavailable' })
  context.mock.timers.tick(30_000)
  await failure
})

test('startup opens for a verified account before preferences, which can recover after a timeout', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  const pending = Promise.withResolvers()
  const reads = []
  let profile = pending.promise
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: userA } } } }),
      getClaims: async () => ({ data: { claims: claims(userA) } }),
    },
    from: table => ({
      select() { return this },
      eq(key, id) { reads.push([table, key, id]); return this },
      maybeSingle: () => table === 'helpeat_profiles' ? profile : Promise.resolve({
        data: { breakfast: '06:30:00', lunch: '11:15:00', dinner: '17:00:00' },
      }),
    }),
  }
  const real = createRealApi({}, 'https://example.test', client)
  const opening = await real.api('startup-session')
  assert.equal(opening.account.id, userA)
  assert.equal(opening.preferencesDeferred, true)
  assert.deepEqual(reads, [])
  const failed = assert.rejects(real.preferences(userA), { message: 'serverUnavailable' })
  context.mock.timers.tick(8000)
  await failed
  pending.resolve({ data: { locale: 'vi', zone: '' } })
  profile = Promise.resolve({ data: { locale: 'fr', zone: 'Nha Trang' } })
  assert.deepEqual(await real.preferences(userA), {
    locale: 'fr', zone: 'Nha Trang', times: { breakfast: '06:30', lunch: '11:15', dinner: '17:00' }, notify: false,
  })
  assert.equal(reads.length, 4)
  assert(reads.every(([, key, id]) => key === 'user_id' && id === userA))
})

test('the restaurant pilot checks server access and uses its own OAuth callback', async () => {
  const base = 'https://ngpcao-spec.github.io/helpeat/pilot-v12/'
  let id = userB
  const requests = []
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id } } } }),
      getClaims: async () => ({ data: { claims: claims(id) } }),
      signInWithOAuth: async options => {
        assert.equal(options.options.redirectTo, base + '?mode=real')
        return { data: null }
      },
    },
    functions: {
      invoke: async (name, request) => {
        assert.equal(request.timeout, 115000)
        requests.push([name, request.body])
        return id === userA ? { data: { version: 'recommendation-ai-light-v12' } }
          : { error: { context: Response.json({ error: 'forbidden' }, { status: 403 }) } }
      },
    },
  }
  const pilot = createRealApi({ outingPilot: true }, base, client)
  await pilot.signIn()
  const blocked = await pilot.api('session')
  assert.equal(blocked.account, null)
  assert.equal(blocked.authenticationError, 'forbidden')
  id = userA
  assert.equal((await pilot.api('session')).account.id, userA)
  assert.deepEqual(requests, Array.from({ length: 2 }, () =>
    ['restaurant-light-v12', { action: 'access', client: 'helpeat' }]))
})

test('the public search and publication-pinned continuation use the same public endpoint', async () => {
  const requests = []
  const client = {
    functions: { invoke: async (name, { body, timeout }) => {
      requests.push({ name, body, timeout })
      return { data: { version: 'recommendation-ai-light-v12', main: [{ suggestedDishes: ['Bún bò'] }] } }
    } },
  }
  const api = createRealApi({ outingCatalogueC: true }, 'https://example.test', client).api
  const data = await api('outing-v12', 'POST', { action: 'search', wish: 'Bún bò' })
  assert.deepEqual(data.main[0].suggestedDishes, ['Bún bò'])
  const publication = 'aaaaaaaa-0000-4000-8000-000000000003'
  await api('outing-v12', 'POST', { action: 'search', wish: 'Bún bò', cataloguePublication: publication })
  assert.deepEqual(requests, [
    { name: 'restaurant-light-v12-test/public', body: { action: 'search', wish: 'Bún bò', client: 'helpeat' }, timeout: 115000 },
    { name: 'restaurant-light-v12-test/public', body: { action: 'search', wish: 'Bún bò', cataloguePublication: publication,
      client: 'helpeat' }, timeout: 115000 },
  ])
})

test('a validated session opens while the optional catalogue is pending and a failed catalogue can be retried', async () => {
  let completeCatalogue
  let catalogueReads = 0
  const pending = new Promise(resolve => { completeCatalogue = resolve })
  const builder = { select: () => builder, eq: () => builder, maybeSingle: async () => ({ data: null }) }
  const client = {
    from: () => builder,
    auth: {
      getSession: async () => ({ data: { session: { user: { id: userA } } } }),
      getClaims: async () => ({ data: { claims: claims(userA) } }),
    },
    rpc: () => {
      catalogueReads++
      return catalogueReads === 1 ? pending : Promise.resolve({
        data: { source: 'HOME Reviews', version: 1, restaurants: [] },
      })
    },
  }
  const { api } = createRealApi({}, 'https://example.test', client)
  const catalogue = api('catalog-status')
  assert.equal((await api('session')).account.id, userA)
  assert.equal(catalogueReads, 1)
  completeCatalogue({ error: { code: '57014' } })
  assert.deepEqual(await catalogue, { catalog: 'unavailable', zones: [] })
  assert.deepEqual(await api('catalog-status'), { catalog: 'ready', zones: [] })
})

test('Postgres denies anonymous and cross-account access to meals, items and preferences', async () => {
  try {
    await session(claims(userA))
    const mealA = (await save(day, 'lunch', 'confirmed', ['Phở bò', 'Canh rau'])).rows[0].id
    await query("select public.helpeat_save_preferences('fr', 'Đà Nẵng', '06:00', '10:15', '16:30')")
    const own = await rows('select name from public.helpeat_meal_items where meal_id = $1 order by position', [mealA])
    assert.deepEqual(own.map(item => item.name), ['Phở bò', 'Canh rau'])
    await session(claims(userB))
    const mealB = (await save(day, 'lunch', 'confirmed', ['Bún của B'])).rows[0].id
    await query("select public.helpeat_save_preferences('vi', 'Hà Nội', '06:00', '10:00', '16:30')")
    assert.deepEqual(await rows('select user_id from public.helpeat_meals'), [{ user_id: userB }])
    assert.deepEqual(await rows('select user_id from public.helpeat_profiles where user_id = $1', [userA]), [])
    assert.deepEqual(await rows('select user_id from public.helpeat_notification_settings where user_id = $1', [userA]), [])
    assert.deepEqual(await rows('select name from public.helpeat_meal_items where meal_id = $1', [mealA]), [])
    assert.equal((await query("update public.helpeat_meals set status = 'planned' where id = $1", [mealA])).affectedRows, 0)
    assert.equal((await query('delete from public.helpeat_meal_items where meal_id = $1', [mealA])).affectedRows, 0)
    assert.equal((await query('delete from public.helpeat_meals where id = $1', [mealA])).affectedRows, 0)
    await assert.rejects(query('update public.helpeat_meals set user_id = $1 where id = $2', [userA, mealB]), { code: '42501' })
    await assert.rejects(query("insert into public.helpeat_meals (user_id,meal_date,meal_slot,status) values ($1,$2,'dinner','confirmed')", [userA, day]), { code: '42501' })
    await assert.rejects(query("insert into public.helpeat_meal_items (meal_id,position,name) values ($1,3,'Foreign item')", [mealA]), { code: '23503' })
    await assert.rejects(query("update public.helpeat_profiles set user_id = $1 where user_id = $2", [userA, userB]), { code: '42501' })
    await session({ ...claims(userA, 'email', 'password'), user_metadata: { provider: 'google' } })
    assert.deepEqual(await rows('select id from public.helpeat_meals'), [])
    await assert.rejects(save(day, 'dinner', 'confirmed', ['Wrong login']), { code: '42501' })
    await session({}, 'anon')
    await assert.rejects(query('select * from public.helpeat_meals'), { code: '42501' })
    await assert.rejects(query('select public.helpeat_habits()'), { code: '42501' })
  } finally {
    await resetRole()
  }
})

test('confirmed meals update habits atomically while plans, invalid edits and deletions do not distort them', async () => {
  try {
    await session(claims(userA))
    const oldMeal = (await save(yesterday, 'breakfast', 'planned', ['Cơm chưa ăn'])).rows[0].id
    let habits = await getHabits()
    assert.equal(habits.dishes.some(dish => dish.name === 'Cơm chưa ăn'), false)
    assert.equal(habits.byMeal.breakfast.length, 0)
    await save(yesterday, 'breakfast', 'confirmed', ['Pho bo', '  Cơm tấm  '])
    habits = await getHabits()
    assert.equal(habits.dishes[0].count, 2)
    assert.equal(habits.families.find(family => family.family === 'noodles').count, 2)
    assert.equal(habits.byMeal.breakfast.length, 2)
    assert.deepEqual(habits.recent[0].dishes, ['Phở bò', 'Canh rau'])
    await assert.rejects(save(yesterday, 'breakfast', 'planned', ['Do not replace']), { message: 'alreadyConfirmed' })
    await assert.rejects(save(yesterday, 'breakfast', 'confirmed', ['']), { code: '22023' })
    assert.equal((await getHabits()).byMeal.breakfast.length, 2)
    await save(yesterday, 'breakfast', 'confirmed', ['Bánh mì'])
    assert.deepEqual((await getHabits()).byMeal.breakfast, [{ name: 'Bánh mì', count: 1 }])
    await query('delete from public.helpeat_meals where id = $1', [oldMeal])
    assert.equal((await getHabits()).byMeal.breakfast.length, 0)
    assert.deepEqual(await rows('select name from public.helpeat_meal_items where meal_id = $1', [oldMeal]), [])
  } finally {
    await resetRole()
  }
})

test('Apple journal sessions require verified OAuth claims and ignore contact information', () => {
  const apple = { sub: userA, app_metadata: { provider: 'apple', providers: ['apple'] }, amr: [{ method: 'oauth' }] }
  assert.ok(journalClaims(apple))
  assert.ok(journalClaims({ ...apple, email: 'hidden@privaterelay.appleid.com' }))
  assert.ok(journalClaims(claims(userB)))
  for (const rejected of [
    { ...apple, is_anonymous: true }, { ...apple, sub: '' }, { ...apple, amr: [{ method: 'password' }] },
    { ...apple, app_metadata: { provider: 'email' }, user_metadata: apple.app_metadata },
    { ...apple, app_metadata: { provider: 'apple', providers: ['apple', 'github'] } },
  ]) assert.equal(journalClaims(rejected), false)
})

test('Apple cancellation skips the exchange and native credentials use the original nonce', async () => {
  const exchanges = []
  const auth = { async signInWithIdToken(params) {
    exchanges.push(params)
    return params.token === 'fixture-token' ? { data: { session: {} } } : { error: { message: 'invalid' } }
  } }
  const api = createRealApi({ appleDevelopment: true }, 'capacitor://localhost', { auth })
  await api.signInApple(async () => ({ cancelled: true }))
  await assert.rejects(api.signInApple(async () => ({ token: 'fixture-token' })), /authFailed/)
  assert.equal(exchanges.length, 0)
  await api.signInApple(async () => ({ token: 'fixture-token', nonce: 'raw-test-nonce' }))
  assert.deepEqual(exchanges[0], { provider: 'apple', token: 'fixture-token', nonce: 'raw-test-nonce' })
  await assert.rejects(api.signInApple(async () => ({ token: 'invalid', nonce: 'raw-test-nonce' })), /authFailed/)
})
