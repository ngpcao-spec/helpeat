import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { PGlite } from '@electric-sql/pglite'
import { notificationMeal } from '../public/time.mjs'
import { createHandler, validatedSubscription } from '../supabase/functions/helpeat-meal-notifications/notifications.mjs'

const a = 'aaaaaaaa-0000-4000-8000-000000000001'
const b = 'bbbbbbbb-0000-4000-8000-000000000002'
const phone = 'aaaaaaaa-0000-4000-8000-000000000011'
const tablet = 'bbbbbbbb-0000-4000-8000-000000000012'
const keys = { p256dh: 'B' + 'a'.repeat(86), auth: 'a'.repeat(22) }
const push = device => ({ endpoint: 'https://web.push.apple.com/helpeat-test-' + device, ...keys })
const open = data => validatedSubscription({ endpoint: data.endpoint, keys: data })
const migrations = [
  '20261124082946_helpeat_journal_and_habits',
  '20261127020246_helpeat_daily_ai',
  '20261127071259_helpeat_daily_ai_format',
  '20261129005603_helpeat_public_release',
  '20261130003312_helpeat_meal_notifications',
  '20261130005259_helpeat_sign_notification_cron',
]
let db
const rows = async (sql, args) => (await db.query(sql, args)).rows
const device = async (user, installation, action, subscription = null, endpoint = subscription?.endpoint ?? null) =>
  (await rows('select public.helpeat_push_device($1,$2,$3,$4,$5) as result',
    [user, installation, action, subscription, endpoint]))[0].result
const testCase = clock => new Date('2026-11-30T' + clock + ':00+07:00')

before(async () => {
  db = new PGlite()
  await db.exec(`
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
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
  `)
  await db.query('insert into auth.users values ($1),($2)', [a, b])
  for (const migration of migrations) {
    await db.exec(await readFile(new URL('../supabase/migrations/' + migration + '.sql', import.meta.url), 'utf8'))
  }
  await db.query("insert into private.helpeat_push_test_accounts select encode(sha256(convert_to($1,'UTF8')),'hex')", [a])
})
after(async () => db?.close())

test('recognizes current slots and custom reminder times, and rejects stale notifications', () => {
  const target = { date: '2026-11-30', meal: 'lunch' }
  assert.deepEqual(notificationMeal(target, {}, testCase('10:05')), target)
  assert.deepEqual(notificationMeal(target, { lunch: '09:00:00' }, testCase('09:10')), target)
  assert.deepEqual(notificationMeal(target, { lunch: '14:30:00' }, testCase('15:30')), target)
  assert.equal(notificationMeal(target, {}, testCase('09:59')), null)
  assert.equal(notificationMeal(target, {}, testCase('14:00')), null)
  assert.equal(notificationMeal(target, { lunch: '14:30' }, testCase('16:00')), null)
  assert.equal(notificationMeal({ ...target, date: '2026-11-29' }, {}, testCase('10:05')), null)
})

test('only accepts Web Push endpoints and subscription keys', () => {
  assert.deepEqual(open(push('iphone')), push('iphone'))
  for (const endpoint of [
    'https://web.push.apple.com.evil.example/push', 'https://127.0.0.1/push', 'https://169.254.169.254/push',
    'https://web.push.apple.com@evil.example/push', 'http://web.push.apple.com/push',
    'https://web.push.apple.com:444/push', 'https://web.push.apple.com/push#not-an-endpoint',
  ]) assert.equal(validatedSubscription({ endpoint, keys }), null)
  assert.equal(validatedSubscription({ endpoint: push('iphone').endpoint, keys: { ...keys, auth: {} } }), null)
})

test('initializes only Helpeat users, remembers dismissal, and isolates notification settings and credentials', async () => {
  assert.deepEqual(await rows('select user_id from public.helpeat_notification_settings'), [])
  assert.deepEqual(await device(a, phone, 'status'), {
    associated: false, enabled: false, expired: false, onboarding: 'pending', registered: false, sending: false, testAllowed: true,
  })
  assert.deepEqual(await rows('select breakfast,lunch,dinner,timezone from public.helpeat_notification_settings'), [
    { breakfast: '06:00:00', lunch: '10:00:00', dinner: '16:30:00', timezone: 'Asia/Ho_Chi_Minh' },
  ])
  assert.equal((await device(a, phone, 'denied')).onboarding, 'denied')
  assert.equal((await device(a, phone, 'status')).onboarding, 'denied')
  assert.equal((await device(b, tablet, 'later')).onboarding, 'later')
  await db.exec('set role authenticated')
  try {
    await rows("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({
      sub: a, app_metadata: { provider: 'google' }, amr: [{ method: 'oauth' }],
    })])
    assert.deepEqual(await rows('select user_id from public.helpeat_notification_settings'), [{ user_id: a }])
    await assert.rejects(rows('update public.helpeat_notification_settings set enabled=true'), { code: '42501' })
    await assert.rejects(rows('select * from private.helpeat_push_subscriptions'), { code: '42501' })
    await assert.rejects(rows("select public.helpeat_push_device($1,$2,'status')", [b, phone]), { code: '42501' })
    await assert.rejects(rows('select * from public.helpeat_push_claim()'), { code: '42501' })
    await assert.rejects(rows('select * from public.helpeat_push_claim_tick(0)'), { code: '42501' })
    await rows("select public.helpeat_save_preferences('fr','Nha Trang','06:15','11:00','17:00')")
  } finally {
    await db.exec('reset role')
  }
})

test('supports two devices, global disable and restore, an allowlisted real-test reservation, expiry and account change', async () => {
  assert.equal((await device(a, phone, 'enable', push('iphone'))).registered, true)
  assert.equal((await device(a, tablet, 'enable', push('ipad'))).registered, true)
  assert.equal((await device(b, phone, 'status', null, push('iphone').endpoint)).associated, false)
  await device(a, tablet, 'disable')
  assert.equal((await device(a, phone, 'status', null, push('iphone').endpoint)).enabled, false)
  assert.equal((await device(a, phone, 'status', null, push('iphone').endpoint)).registered, true)
  await device(a, phone, 'enable', push('iphone'))
  assert.equal((await device(a, tablet, 'status', null, push('ipad').endpoint)).enabled, true)
  assert.equal((await rows('select breakfast from public.helpeat_notification_settings where user_id=$1', [a]))[0].breakfast, '06:15:00')
  assert.equal((await device(b, phone, 'test')).error, 'forbidden')
  const testDelivery = await device(a, phone, 'test', null, push('iphone').endpoint)
  assert.equal(testDelivery.locale, 'fr')
  assert.equal((await device(a, phone, 'test', null, push('iphone').endpoint)).error, 'rateLimit')
  await rows("select public.helpeat_push_finish(null,$1,$2,'expired',410)", [testDelivery.subscriptionId, testDelivery.revision])
  assert.equal((await device(a, phone, 'status', null, push('iphone').endpoint)).expired, true)
  await device(a, phone, 'renew', push('replaced'))
  await rows("select public.helpeat_push_finish(null,$1,$2,'expired',410)", [testDelivery.subscriptionId, testDelivery.revision])
  assert.equal((await device(a, phone, 'status', null, push('replaced').endpoint)).registered, true)
  await device(b, phone, 'enable', push('replaced'))
  assert.equal((await device(a, phone, 'status', null, push('replaced').endpoint)).associated, false)
  await device(a, phone, 'detach')
  assert.equal((await device(b, phone, 'status', null, push('replaced').endpoint)).registered, true)
  await device(b, phone, 'detach')
  assert.equal((await device(b, phone, 'status', null, push('replaced').endpoint)).registered, false)
})

test('reserves due pushes once per device, checks confirmed meals again before sending and pauses safely', async () => {
  await device(a, phone, 'enable', push('iphone'))
  await device(a, tablet, 'enable', push('ipad'))
  const [clock] = await rows(`select now() as now,
    (now() at time zone 'Asia/Ho_Chi_Minh')::date::text as date,
    date_trunc('minute', (now() at time zone 'Asia/Ho_Chi_Minh') - interval '1 minute')::time::text as due`)
  await rows('update public.helpeat_notification_settings set breakfast=$2,lunch=$2,dinner=$2 where user_id=$1', [a, clock.due])
  const [day] = await rows(`select ((now() - interval '1 minute') at time zone 'Asia/Ho_Chi_Minh')::date::text as date`)
  await rows("insert into public.helpeat_meals(user_id,meal_date,meal_slot,status) values ($1,$2,'breakfast','confirmed'),($1,$2,'lunch','planned')", [a, day.date])
  assert.equal((await rows('select * from public.helpeat_push_claim()')).length, 0)
  assert.equal((await rows("select * from private.helpeat_push_due($1::timestamptz + interval '11 minutes')", [clock.now])).length, 0)
  await db.exec('update private.helpeat_push_runtime set enabled=true')
  const [{ tick }] = await rows('select floor(extract(epoch from now()))::bigint as tick')
  const claim = time => rows('select * from public.helpeat_push_claim_tick($1)', [time])
  assert.deepEqual(await claim(Number(tick) - 100), [])
  const claimed = (await Promise.all([claim(tick), claim(tick)])).flat()
  assert.equal(claimed.length, 4)
  assert.deepEqual(await rows('select meal_slot, count(*)::int as count from private.helpeat_notification_deliveries group by meal_slot order by meal_slot'), [
    { meal_slot: 'dinner', count: 2 }, { meal_slot: 'lunch', count: 2 },
  ])
  await rows("update public.helpeat_meals set status='confirmed' where user_id=$1 and meal_date=$2 and meal_slot='lunch'", [a, day.date])
  const pending = await Promise.all(claimed.map(({ id }) => rows('select public.helpeat_push_pending($1) as result', [id])))
  assert.deepEqual(pending.flat().map(item => item.result).filter(Boolean).map(data => data.meal), ['dinner', 'dinner'])
  await device(a, tablet, 'disable')
  assert.equal((await rows('select public.helpeat_push_pending($1) as result', [claimed[0].id]))[0].result, null)
  await device(a, phone, 'enable', push('iphone'))
  await device(a, 'aaaaaaaa-0000-4000-8000-000000000013', 'enable', push('desktop'))
  assert.deepEqual(await claim(tick), [])
  assert.equal((await claim(Number(tick) + 1)).length, 1)
})

test('worker refuses unauthorized ticks, emits predefined messages and treats uncertain sends as final', async () => {
  const calls = []
  const sent = []
  const env = key => ({
    SUPABASE_URL: 'https://db.example.test', SUPABASE_ANON_KEY: 'test-anon', SUPABASE_SERVICE_ROLE_KEY: 'test-service',
    HELPEAT_PUSH_VAPID_SUBJECT: 'https://example.test', HELPEAT_PUSH_VAPID_PUBLIC_KEY: 'test-public',
    HELPEAT_PUSH_VAPID_PRIVATE_KEY: 'test-private', HELPEAT_PUSH_CRON_TOKEN: 'test-cron',
  })[key]
  const mocked = async (href, req) => {
    const fn = new URL(href).pathname.split('/').at(-1)
    const data = req.body && JSON.parse(req.body)
    calls.push({ fn, data })
    if (fn === 'user') return Response.json({ id: a })
    if (fn === 'helpeat_google_user') return Response.json(a)
    if (fn === 'helpeat_push_claim_tick') return Response.json([{ id: 'one' }, { id: 'two' }, { id: 'three' }, { id: 'skip' }])
    if (fn === 'helpeat_push_pending') return Response.json(data.p_delivery !== 'skip' ? {
      ...push(data.p_delivery), subscriptionId: phone, revision: tablet, locale: 'vi', date: '2026-11-30', meal: 'dinner',
    } : null)
    if (fn === 'helpeat_push_device') return Response.json({ ...push('test'), subscriptionId: tablet, revision: phone, locale: 'fr' })
    if (fn === 'helpeat_push_finish') return new Response(null, { status: 204 })
    throw new Error('unexpected network')
  }
  const handler = createHandler(env, async (subscription, payload) => {
    sent.push(JSON.parse(payload))
    if (subscription.endpoint.endsWith('-two')) throw { statusCode: 410 }
    if (subscription.endpoint.endsWith('-three')) throw new Error('timeout')
  }, mocked, () => testCase('10:30'))
  const request = (body, headers) => new Request('https://worker.example.test', {
    method: 'POST', body: JSON.stringify(body), headers,
  })
  const time = Math.floor(+testCase('10:30') / 1000)
  const signed = (tick, key = 'test-cron') => ({
    'x-helpeat-push-time': tick,
    'x-helpeat-push-signature': createHmac('sha256', key).update('helpeat-meal-notifications:' + tick).digest('hex'),
  })
  assert.equal((await handler(request({ action: 'tick' }, { authorization: 'Bearer test-cron' }))).status, 403)
  assert.equal((await handler(request({ action: 'tick' }, signed(time, 'attacker')))).status, 403)
  assert.equal((await handler(request({ action: 'tick' }, signed(time - 91)))).status, 403)
  assert.deepEqual(calls, [])
  assert.deepEqual(await (await handler(request({ action: 'tick' }, signed(time)))).json(), { claimed: 4, accepted: 1, failures: 2 })
  assert.equal(calls[0].data.p_tick, time)
  assert.equal(sent.length, 3)
  assert.equal(sent[0].body, 'Tối nay ăn gì? Helpeat có vài gợi ý cho bạn.')
  assert.deepEqual(calls.filter(call => call.fn === 'helpeat_push_finish').map(call => call.data.p_status).sort(),
    ['accepted', 'expired', 'skipped', 'uncertain'])
  assert.equal(calls.some(call => /openai|daily/.test(call.fn)), false)
  const result = await handler(request({ action: 'test', installation: tablet, endpoint: push('test').endpoint, user: b },
    { authorization: 'Bearer fixture-jwt' }))
  assert.deepEqual(await result.json(), { ok: true })
  assert.equal(sent.at(-1).body, 'La notification de test Helpeat est arrivée.')
  assert.equal(calls.find(call => call.fn === 'helpeat_push_device').data.p_user, a)
})

test('service worker displays the current brand and opens or reuses the production PWA', async () => {
  const scope = 'https://ngpcao-spec.github.io/helpeat/'
  const listeners = new Map()
  const calls = []
  let windows = []
  const self = {
    location: new URL(scope), registration: {
      scope, showNotification: async (title, options) => calls.push({ title, options }),
    },
    addEventListener: (name, listener) => listeners.set(name, listener),
    clients: { matchAll: async () => windows, openWindow: async url => calls.push({ opened: url }) },
  }
  runInNewContext(await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL })
  const emit = async (name, event) => {
    let pending
    listeners.get(name)({ ...event, waitUntil: promise => { pending = promise } })
    await pending
  }
  await emit('push', { data: { json: () => ({ meal: 'lunch', date: '2026-11-30',
    body: 'Une idée pour ton déjeuner ? Découvre les suggestions Helpeat.' }) } })
  const [{ title, options }] = calls
  assert.equal(title, 'Ăn Gì Now')
  assert.equal(options.body, 'Une idée pour ton déjeuner ? Découvre les suggestions Ăn Gì Now.')
  assert.equal(options.icon, scope + 'icon-192.png')
  assert.equal(options.tag, '2026-11-30-lunch')
  const notification = { data: options.data, close: () => calls.push('closed') }
  await emit('notificationclick', { notification })
  const expected = scope + '?date=2026-11-30&meal=lunch#today'
  assert.deepEqual(calls.slice(1), ['closed', { opened: expected }])
  windows = [
    { url: scope + '?mode=demo', navigate: () => { throw new Error('Public demo must stay isolated') } },
    { url: scope + '#journal', navigate: async url => {
      calls.push({ navigated: url })
      return { focus: async () => calls.push('focused') }
    } },
  ]
  await emit('notificationclick', { notification })
  assert.deepEqual(calls.slice(3), ['closed', { navigated: expected }, 'focused'])
})
