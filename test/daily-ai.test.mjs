import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { compactProviderRequest, resolveCompactRecommendations } from '../supabase/functions/helpeat-daily/compact-request.mjs'
import { createHandler } from '../supabase/functions/helpeat-daily/index.mjs'
import { dailyCacheKey } from '../supabase/functions/helpeat-daily/preparation.mjs'
import { checkedRecommendations, prepareRecommendationContext, prompt, providerRequest, recommendationContext, usageMetrics } from '../supabase/functions/helpeat-daily/recommendation.mjs'
import { createRealApi } from '../public/supabase.mjs'
import { dailyRecommendationVersion, homeCatalog } from '../public/catalog.mjs'
import { dishFamilies } from '../public/dish-families.mjs'
import { mealServiceTime, restaurantHoursAt } from '../public/time.mjs'

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'aaaaaaaa-0000-4000-8000-000000000002'
const date = '2026-11-27'
const now = () => new Date(date + 'T04:00:00Z')
const target = { date, meal: 'lunch' }
const names = ['Phở bò', 'Bún bò', 'Cơm tấm', 'Bánh căn', 'Gỏi cuốn', 'Cháo gà']
const row = (meal_date, meal_slot, dishes, status = 'confirmed') => ({
  meal_date, meal_slot, status, helpeat_meal_items: dishes.map((name, position) => ({ name, position })),
})
const profiles = [
  [],
  [row('2026-11-25', 'lunch', ['Phở bò']), row('2026-11-26', 'breakfast', ['Phở bò'])],
  [row('2026-11-24', 'dinner', ['Cơm tấm']), row('2026-11-26', 'lunch', ['Cơm gà'])],
  [row('2026-11-26', 'lunch', ['Gỏi cuốn']), row('2026-11-26', 'dinner', ['Bánh căn']), row(date, 'breakfast', ['Bún bò'])],
  [row('2026-11-25', 'lunch', ['Phở bò']), row('2026-11-26', 'lunch', ['Phở bò']), row(date, 'breakfast', ['Phở bò'])],
  [row(date, 'breakfast', ['Cháo gà', 'Gỏi cuốn'])],
  [row('2026-11-23', 'breakfast', ['Cháo gà']), row(date, 'lunch', ['Cơm tấm'], 'planned')],
]
const catalog = (count = names.length) => ({ source: 'HOME Reviews', version: 1, restaurants: [
  { id: 'street', name: 'Quán thử', zone: 'Khánh Hòa', venueType: 'street_food',
    dishes: Array.from({ length: count }, (_, i) => ({ id: 'dish' + i, name: names[i] ?? 'Món ' + i, enabled: true })) },
  { id: 'family', name: 'Nhà hàng thử', zone: 'Khánh Hòa', venueType: 'family_dining',
    dishes: [{ id: 'not-eligible', name: 'Khác', enabled: true }] },
] })
const habits = { dishes: [], families: [], byMeal: { breakfast: [], lunch: [], dinner: [] }, recent: [] }

test('profiles A–G retain confirmed meals, dates and portions of the catalogue beyond the classic shortlist', () => {
  for (const [i, meals] of profiles.entries()) {
    const context = recommendationContext({ catalog: catalog(27), habits, meals, today: date, target, zone: 'Khanh Hoa',
      locale: i % 2 ? 'fr' : 'vi' })
    assert.equal(context.candidates.length, 27)
    assert.equal(context.confirmed_meals.length, meals.filter(meal => meal.status === 'confirmed').length)
    assert.equal(context.language, i % 2 ? 'français' : 'tiếng Việt')
    const pho = context.candidates.find(dish => dish.name === 'Phở bò')
    assert.equal(pho.journal_exact_match?.count ?? 0, i === 1 ? 2 : i === 4 ? 3 : 0)
    assert.ok(context.candidates.every(dish => dish.dish_id !== 'not-eligible'))
    if (i === 5) assert.deepEqual(context.confirmed_meals[0].dishes, ['Cháo gà', 'Gỏi cuốn'])
    if (i === 6) assert.deepEqual(context.confirmed_meals.map(meal => meal.date), ['2026-11-23'])
  }
})

test('compact requests keep same-name addresses separate and retain dish-specific prices and known history', () => {
  const source = catalog(2)
  const [venue] = source.restaurants
  const firstVenueId = 'bbbbbbbb-0000-4000-8000-000000000001'
  const secondVenueId = 'bbbbbbbb-0000-4000-8000-000000000002'
  const phoId = 'cccccccc-0000-4000-8000-000000000001'
  const bunId = 'cccccccc-0000-4000-8000-000000000002'
  venue.id = firstVenueId
  const days = [{ day: 0, status: 'closed', intervals: [] }]
  venue.hours = days
  venue.homeScore = 0
  venue.homeScoreMax = 6
  const [pho, bun] = venue.dishes
  pho.id = phoId
  bun.id = bunId
  pho.priceVnd = 25_000
  pho.maxPriceVnd = 40_000
  bun.priceVnd = 55_000
  source.restaurants.push({ ...venue, id: secondVenueId, homeScore: 98, homeScoreMax: 100,
    dishes: [{ ...pho, priceVnd: 90_000, maxPriceVnd: 120_000 }] })
  const recent = [{ date, meal: 'breakfast', dishes: ['Phở bò'] }]
  const options = { catalog: source, habits: { ...habits, recent }, meals: [row(date, 'breakfast', ['Phở bò'])],
    target, today: date, zone: 'Khánh Hòa', locale: 'fr' }
  const { context, restaurantIdsByDish } = prepareRecommendationContext(options)
  const settings = { model: 'gpt-5.5', effort: 'high' }
  const compact = compactProviderRequest(context, restaurantIdsByDish, settings)
  const input = JSON.parse(compact.body.input)
  assert.equal(compact.body.instructions, prompt)
  assert.equal(compact.body.model, settings.model)
  assert.deepEqual(compact.body.reasoning, { effort: 'high' })
  assert.deepEqual(input.confirmed_meals, recent)
  assert.deepEqual(input.habits, { recent_confirmed_meals_prefix_count: 1 })
  assert.equal(input.requested_count, 2)
  assert.equal(Object.keys(input.restaurants).length, 2)
  assert.deepEqual(input.candidates.map(dish => dish.dish_id), ['d1', 'd2'])
  assert.deepEqual(input.candidates[0].journal_exact_match, { count: 1, last_date: date, last_meal: 'breakfast' })
  assert.ok(!('journal_exact_match' in input.candidates[1]))

  const [selectedPriceRange] = input.candidates[0].restaurants
  const [bunLink] = input.candidates[1].restaurants
  assert.equal(input.candidates[0].restaurants.length, 1)
  assert.equal(bunLink.price_vnd, 55_000)
  assert.notEqual(selectedPriceRange.restaurant_id, bunLink.restaurant_id)
  assert.deepEqual([selectedPriceRange.price_vnd, selectedPriceRange.max_price_vnd], [90_000, 120_000])
  assert.equal(input.restaurants[bunLink.restaurant_id].name, input.restaurants[selectedPriceRange.restaurant_id].name)
  assert.doesNotMatch(compact.body.input, /weekly_hours/)
  assert.equal(input.restaurants[bunLink.restaurant_id].home_reviews_score.value, 0)
  assert.equal(input.candidates[0].restaurants[0].price_vnd, context.candidates[0].restaurants[0].price_vnd)
  assert.ok(!('price_vnd' in input.restaurants[bunLink.restaurant_id]))
  for (const id of [firstVenueId, secondVenueId, phoId, bunId]) assert.ok(!compact.body.input.includes(id))

  const picks = [{ dish_id: 'd1', reason: 'Premier choix.' }, { dish_id: 'd2', reason: 'Deuxième choix.' }]
  assert.deepEqual(resolveCompactRecommendations({ recommendations: picks }, compact, context.candidates),
    [{ ...picks[0], dish_id: phoId }, { ...picks[1], dish_id: bunId }])
  assert.equal(resolveCompactRecommendations({ recommendations: [picks[0], picks[0]] }, compact, context.candidates), null)
  assert.equal(resolveCompactRecommendations({ recommendations: [picks[0], { ...picks[1], dish_id: 'd999' }] },
    compact, context.candidates), null)

  const alternate = [{ date, meal: 'lunch', dishes: ['Bún bò'] }]
  const nonPrefix = compactProviderRequest({ ...context, habits: { ...habits, recent: alternate } }, restaurantIdsByDish, settings)
  assert.deepEqual(JSON.parse(nonPrefix.body.input).habits, { recent: alternate })
})

function harness(initialFormat = 'compact_v1') {
  let menus = catalog(13)
  let meals = profiles[1]
  let format = initialFormat
  let model = 'gpt-5.5'
  let effort = 'high'
  let disabled = false
  let verifiedGoogle = true
  let fail = false
  let busy = false
  let duplicateAnswer = false
  let familyState = { generation: 0, excludedFamilies: [] }
  let clock = now
  const calls = []
  const scopes = new Map()
  const runs = new Map()
  const claims = new Set()
  const finishes = []
  const reservations = []
  const network = async (url, options) => {
    const path = new URL(url).pathname
    const body = options.body ? JSON.parse(options.body) : null
    const id = options.headers.Authorization === 'Bearer accountA' ? A : B
    if (path === '/auth/v1/user') {
      if (!['Bearer accountA', 'Bearer accountB'].includes(options.headers.Authorization)) return Response.json({}, { status: 401 })
      return Response.json({ id, app_metadata: { provider: 'google' } })
    }
    if (path.endsWith('/helpeat_google_user')) return Response.json(verifiedGoogle ? id : null)
    if (path.endsWith('/helpeat_daily_ai_config')) return Response.json(disabled ? null : { model, effort })
    if (path.endsWith('/helpeat_daily_refresh_state')) {
      assert.equal(body.p_summary, true)
      return Response.json(familyState)
    }
    if (path.endsWith('/helpeat_daily_refresh_claim')) {
      assert.equal(options.headers.Authorization, 'Bearer service-test')
      const claim = [body.p_user, body.p_date, body.p_slot, body.p_generation].join(':')
      if (claims.has(claim)) return Response.json(false)
      claims.add(claim)
      return Response.json(true)
    }
    if (path.endsWith('/helpeat_catalog_state')) return new Response(null, { status: 404 })
    if (path.endsWith('/helpeat_catalog')) return Response.json(menus)
    if (path.endsWith('/helpeat_habits')) return Response.json(habits)
    if (path.endsWith('/helpeat_notification_settings')) {
      assert.equal(new URL(url).searchParams.get('user_id'), 'eq.' + id)
      return Response.json([{ dinner: '10:45:00' }])
    }
    if (path.endsWith('/helpeat_meals')) {
      const values = new URL(url).searchParams
      assert.equal(values.get('user_id'), 'eq.' + id)
      assert.equal(values.get('status'), 'eq.confirmed')
      return Response.json(id === A ? meals : [row(date, 'breakfast', ['Repas de B'])])
    }
    if (path.endsWith('/helpeat_daily_ai_read')) {
      const current = scopes.get(body.p_user + body.p_hash)?.at(-1)
      const previous = scopes.get(body.p_user + body.p_alternative)?.at(-1)
      return Response.json(current ?? (previous ? { ...previous, alternative: true } : { state: 'missing' }))
    }
    if (path.endsWith('/helpeat_daily_ai_reserve_for_format')) {
      reservations.push(body)
      const scope = body.p_user + body.p_hash
      const previous = scopes.get(scope) ?? []
      const last = previous.at(-1)
      if (last && (last.state !== 'success' || last.id !== body.p_refresh)) return Response.json(last)
      if (busy) return Response.json({ state: 'busy' })
      const excluded = previous.flatMap(entry => entry.result.map(item => item.dish_id))
      if (excluded.length >= body.p_candidates) return Response.json({ state: 'exhausted' })
      const run = { id: crypto.randomUUID(), state: 'pending' }
      runs.set(run.id, run)
      scopes.set(scope, [...previous, run])
      return Response.json({ ...run, state: 'reserved', excluded, format_version: format })
    }
    if (path.endsWith('/helpeat_daily_ai_finish')) {
      finishes.push(body)
      Object.assign(runs.get(body.p_run), { state: body.p_result ? 'success' : 'failed', result: body.p_result })
      return Response.json(true)
    }
    if (path === '/v1/responses') {
      calls.push(body)
      await new Promise(resolve => setTimeout(resolve, 10))
      if (fail) return Response.json({}, { status: 503 })
      const input = JSON.parse(body.input)
      const recommendations = input.candidates.slice(-input.requested_count).map(item => ({
        dish_id: item.dish_id, reason: 'Une idée disponible pour ce repas.',
      }))
      if (duplicateAnswer && recommendations.length > 1) recommendations[1] = recommendations[0]
      return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify({ recommendations }) }] }],
        usage: { input_tokens: 1600, output_tokens: 1000, output_tokens_details: { reasoning_tokens: 850 } } })
    }
    throw Error(path)
  }
  const handler = createHandler(name => ({
    SUPABASE_URL: 'https://supabase.example', SUPABASE_ANON_KEY: 'anon-test', SUPABASE_SERVICE_ROLE_KEY: 'service-test',
    OPENAI_API_KEY: 'mock-test-only',
  })[name], network, () => clock(), () => new Promise(resolve => setTimeout(resolve, 15)))
  const call = (overrides = {}, account = 'accountA') => handler(new Request('https://edge.example', {
    method: 'POST', headers: { authorization: 'Bearer ' + account },
    body: JSON.stringify({ ...target, zone: 'Khánh Hòa', locale: 'fr',
      recommendationVersion: dailyRecommendationVersion, ...overrides }),
  })).then(response => response.json())
  return { call, calls, finishes, scopes, reservations, menu: value => { menus = value }, history: value => { meals = value },
    format: value => { format = value }, model: value => { model = value },
    effort: value => { effort = value }, familyState: value => { familyState = value },
    disabled: () => { disabled = true }, rejectGoogle: () => { verifiedGoogle = false }, fail: () => { fail = true },
    busy: () => { busy = true }, duplicateAnswer: () => { duplicateAnswer = true },
    clock: value => { clock = () => new Date(value) } }
}

function familyMenu() {
  const source = catalog(1)
  const [venue] = source.restaurants
  venue.dishes = [
    ['bun-cha', 'Bún chả'], ['bun-cha-commercial', 'Bún chả Hai Thơm'],
    ['mi-quang-seafood', 'Mì Quảng hải sản'], ['bun-bo', 'Bún bò'], ['bun-ca', 'Bún cá'],
    ['com-tam', 'Cơm tấm'], ['sauce', 'Nước mắm'], ['dessert', 'Chè đậu đen'],
  ].map(([id, name]) => ({ id, name, enabled: true }))
  venue.nameSpecialty = { id: 'unverified', name: 'Hủ tiếu', source: 'restaurant_name' }
  return source
}

test('the family round sends only active distinct eligible families before Terra and never calls twice for the round', async () => {
  const h = harness()
  const source = familyMenu()
  const identities = dishFamilies(homeCatalog(source))
  h.menu(source)
  h.history([row(date, 'breakfast', ['Mì Quảng ếch']), row(date, 'lunch', ['Bún bò'], 'planned')])
  h.model('gpt-6.1-terra')
  h.effort('low')
  h.familyState({ generation: 1, excludedFamilies: [identities.keyFor('bun-cha', 'Bún chả')] })

  const firstRound = { familySelection: { generation: 1 } }
  const [first, otherDevice] = await Promise.all([h.call(firstRound), h.call({ ...firstRound, locale: 'vi' })])
  assert.equal(first.state, 'ai')
  if (otherDevice.state !== 'pending') assert.deepEqual(otherDevice.recommendations, first.recommendations)
  assert.equal(h.calls.length, 1)
  assert.equal(h.calls[0].model, 'gpt-6.1-terra')
  assert.equal(h.calls[0].reasoning.effort, 'low')
  const sent = JSON.parse(h.calls[0].input)
  assert.deepEqual(sent.candidates.map(candidate => candidate.name).sort(), ['Bún bò', 'Bún cá', 'Cơm tấm'])
  assert.equal(first.metrics.candidateCount, 3)
  assert.equal(first.metrics.providerCalls + otherDevice.metrics.providerCalls, 1)
  assert.equal(h.reservations[0].p_refresh, null)
  assert.deepEqual((await h.call(firstRound)).recommendations, first.recommendations)
  assert.equal(h.calls.length, 1)

  h.familyState({ generation: 2, excludedFamilies: [] })
  h.fail()
  const failed = await h.call({ familySelection: { generation: 2 } })
  assert.equal(failed.state, 'fallback')
  assert.equal(failed.metrics.providerCalls, 1)
  h.clock(date + 'T04:07:00Z')
  const numberReserved = h.reservations.length
  const failedRetry = await h.call({ familySelection: { generation: 2 } })
  assert.equal(failedRetry.metrics.providerCalls, 0)
  assert.equal(h.reservations.length, numberReserved)

  h.familyState({ generation: 3, excludedFamilies: source.restaurants[0].dishes.map(dish => identities.keyFor(dish.id, dish.name)) })
  const exhausted = await h.call({ familySelection: { generation: 3 } })
  assert.equal(exhausted.state, 'exhausted')
  assert.equal(exhausted.metrics.candidateCount, 0)
  assert.equal(h.calls.length, 2)
  const stale = await h.call(firstRound)
  assert.equal(stale.state, 'fallback')
  assert.equal(stale.metrics.providerCalls, 0)

  h.familyState({ generation: 4, excludedFamilies: [] })
  h.busy()
  const unrelatedRunInProgress = await h.call({ familySelection: { generation: 4 } })
  assert.equal(unrelatedRunInProgress.state, 'fallback')
  assert.equal(unrelatedRunInProgress.metrics.providerCalls, 0)
  assert.equal(h.calls.length, 2)
})

test('a revised initial round can reuse a legacy cache and a duplicate provider response has no correction call', async () => {
  const h = harness()
  h.menu(familyMenu())
  const first = await h.call()
  assert.equal(first.state, 'ai')
  const reused = await h.call({ familySelection: { generation: 0 } })
  assert.equal(reused.state, 'ai')
  assert.equal(reused.id, first.id)
  assert.equal(reused.metrics.providerCalls, 0)
  assert.equal(h.calls.length, 1)

  h.familyState({ generation: 1, excludedFamilies: [] })
  h.duplicateAnswer()
  const duplicate = await h.call({ familySelection: { generation: 1 } })
  assert.equal(duplicate.state, 'fallback')
  assert.equal(duplicate.metrics.providerCalls, 1)
  assert.equal(h.calls.length, 2)
  assert.equal(h.finishes.at(-1).p_result, null)
})

test('switching models keeps the GPT-5.5 cache key and only sends new requests to the chosen model', async () => {
  const h = harness()
  const baseline = await h.call()
  assert.equal(h.calls[0].model, 'gpt-5.5')
  h.model('gpt-6.1-terra')
  assert.deepEqual(await h.call(), baseline)
  assert.equal(h.calls.length, 1)

  const refreshed = await h.call({ refreshFrom: baseline.id })
  assert.equal(refreshed.state, 'ai')
  assert.equal(h.calls[1].model, 'gpt-6.1-terra')
  assert.deepEqual(h.calls[1].reasoning, { effort: 'high' })
  assert.equal(h.calls[1].instructions, prompt)
  assert.ok(refreshed.recommendations.every(dish => !baseline.recommendations.some(old => old.dish_id === dish.dish_id)))
  assert.equal(h.finishes[1].p_usage.estimatedUsd, 0.0066)

  h.model('gpt-6-luna')
  assert.deepEqual(await h.call(), refreshed)
  assert.equal(h.calls.length, 2)
  const inVietnamese = await h.call({ locale: 'vi' })
  assert.equal(h.calls[2].model, 'gpt-6-luna')
  assert.equal(h.finishes[2].p_usage.estimatedUsd, 0.00066)

  h.model('gpt-5.5')
  assert.deepEqual(await h.call({ locale: 'vi' }), inVietnamese)
  assert.equal(h.calls.length, 3)
})

test('a personalized notification opens its meal, reuses AI cache and falls back for old or unrelated links', async () => {
  const h = harness()
  assert.equal((await h.call({ meal: 'dinner' })).state, 'fallback')
  assert.equal((await h.call({ date: '2026-11-26', meal: 'dinner', notification: true })).state, 'fallback')
  assert.equal((await h.call({ meal: 'breakfast', notification: true })).state, 'fallback')
  assert.equal(h.calls.length, 0)
  const dinner = await h.call({ meal: 'dinner', notification: true })
  assert.equal(dinner.state, 'ai')
  assert.equal(h.calls[0].instructions, prompt)
  assert.deepEqual(await h.call({ meal: 'dinner', notification: true }), dinner)
  assert.equal(h.calls.length, 1)
})

test('standard Terra and Luna pricing counts cache reads and writes once and includes reasoning in output', () => {
  const response = { usage: { input_tokens: 10000, output_tokens: 1000,
    input_tokens_details: { cached_tokens: 2000, cache_write_tokens: 4000,
      cache_write_tokens_details: { ttl_30m_tokens: 3000, ttl_12h_tokens: 1000 } },
    output_tokens_details: { reasoning_tokens: 800 },
  } }
  assert.deepEqual(usageMetrics(response, 'gpt-6.1-terra'), {
    input: 10000, cached: 2000, output: 1000, reasoning: 800, estimatedUsd: 0.01535, actualUsd: null,
  })
  assert.equal(usageMetrics(response, 'gpt-6-luna').estimatedUsd, 0.001545)
  assert.equal(usageMetrics({ usage: { input_tokens: 272001, output_tokens: 1000,
    input_tokens_details: { cached_tokens: 1000 } } }, 'gpt-6.1-terra').estimatedUsd, 0.549602)
  assert.equal(usageMetrics({ status: 'failed' }, 'gpt-6.1-terra').estimatedUsd, null)
})

test('switching formats reuses existing results and can return to the original payload', async () => {
  const h = harness('legacy')
  const initial = await h.call()
  const settings = { model: 'gpt-5.5', effort: 'high' }
  const original = recommendationContext({ catalog: catalog(13), habits, meals: profiles[1], target, today: date,
    zone: 'Khánh Hòa', locale: 'fr' })
  assert.deepEqual(h.calls[0], providerRequest(original, settings))

  h.format('compact_v1')
  assert.deepEqual(await h.call(), initial)
  assert.equal(h.calls.length, 1)
  const refreshed = await h.call({ refreshFrom: initial.id })
  assert.equal(refreshed.state, 'ai')
  assert.equal(h.calls.length, 2)
  assert.deepEqual(JSON.parse(h.calls[1].input).candidates.map(dish => dish.dish_id), ['d1', 'd2', 'd3'])
  assert.ok(refreshed.recommendations.every(dish => !initial.recommendations.some(item => item.dish_id === dish.dish_id)))

  h.format('legacy')
  assert.deepEqual(await h.call(), refreshed)
  assert.equal(h.calls.length, 2)
  await h.call({ locale: 'vi' })
  assert.equal(h.calls.length, 3)
  assert.deepEqual(JSON.parse(h.calls[2].input).candidates, original.candidates)
})

test('the old three-dish cache remains separate from the ten-dish request', async () => {
  const h = harness()
  const originalPrompt = prompt.replace('jusqu’à 10, avec des identifiants distincts de la liste fournie. Classe-les par pertinence et varie les propositions lorsque c’est pertinent.', 'jusqu’à trois, avec des identifiants distincts de la liste fournie.')
  const settings = { model: 'gpt-5.5', effort: 'high' }
  const context = recommendationContext({ catalog: catalog(13), habits, meals: profiles[1], target, today: date,
    zone: 'Khánh Hòa', locale: 'fr' })
  const legacy = A + createHash('sha256').update(JSON.stringify({ prompt: originalPrompt, settings, context })).digest('hex')
  h.scopes.set(legacy, [{ id: A, state: 'success', result: context.candidates.slice(0, 3)
    .map(({ dish_id }) => ({ dish_id, reason: 'Ancienne recommandation.' })) }])
  const first = await h.call()
  assert.equal(first.recommendations.length, 10)
  assert.deepEqual(await h.call(), first)
  assert.equal(h.calls.length, 1)
  assert.equal(h.scopes.get(legacy)[0].result.length, 3)
})

test('requests exactly the eligible dish count up to ten and never includes over 120 candidates', async () => {
  const h = harness()
  assert.deepEqual(await h.call({}, 'bad-token'), { error: 'unauthorized' })
  const otherProvider = harness()
  otherProvider.rejectGoogle()
  assert.deepEqual(await otherProvider.call(), { error: 'unauthorized' })
  assert.equal(otherProvider.calls.length, 0)
  assert.equal((await h.call({ recommendationVersion: undefined })).state, 'fallback')
  assert.equal((await h.call({ zone: 'Hà Nội' })).state, 'exhausted')
  assert.equal(h.calls.length, 0)
  for (const count of [1, 2, 3, 9, 10, 27, 120, 130]) {
    h.menu(catalog(count))
    const response = await h.call()
    const expected = Math.min(count, 10)
    const request = h.calls.at(-1)
    const input = JSON.parse(request.input)
    assert.equal(response.recommendations.length, expected)
    assert.equal(input.requested_count, expected)
    assert.equal(input.candidates.length, Math.min(count, 120))
    const items = request.text.format.schema.properties.recommendations
    assert.equal(items.minItems, expected)
    assert.equal(items.maxItems, expected)
    assert.ok(response.recommendations.every(dish => /^dish\d+$/.test(dish.dish_id)))
  }
  h.disabled()
  assert.equal((await h.call()).state, 'fallback')
  assert.equal(h.calls.length, 8)
})

test('profile H refreshes, concurrent opens, reopen, actual history edits and account isolation', async () => {
  const h = harness()
  const responses = await Promise.all([h.call(), h.call()])
  const first = responses.find(r => r.state === 'ai')
  assert.ok(first)
  assert.deepEqual(responses, [first, first])
  assert.equal(first.recommendations.length, 10)
  assert.equal(h.calls.length, 1)
  assert.deepEqual(await h.call(), first)
  const next = await h.call({ refreshFrom: first.id })
  assert.equal(next.recommendations.length, 3)
  assert.ok(h.finishes.every(call => call.p_result.every(pick => /^dish\d+$/.test(pick.dish_id))))
  assert.ok(next.recommendations.every(rec => !first.recommendations.some(item => item.dish_id === rec.dish_id)))
  assert.equal((await h.call({ refreshFrom: next.id })).state, 'exhausted')
  assert.deepEqual(await h.call(), next)
  assert.equal(h.calls.length, 2)
  h.history([row(date, 'breakfast', ['Cơm tấm', 'Cơm gà'])])
  await h.call({ user_id: B, candidates: [{ dish_id: 'invented' }], history: [] })
  assert.deepEqual(JSON.parse(h.calls.at(-1).input).confirmed_meals[0].dishes, ['Cơm tấm', 'Cơm gà'])
  h.history([])
  await h.call()
  assert.deepEqual(JSON.parse(h.calls.at(-1).input).confirmed_meals, [])
  await h.call({}, 'accountB')
  const input = JSON.parse(h.calls.at(-1).input)
  assert.deepEqual(input.confirmed_meals[0].dishes, ['Repas de B'])
  assert.doesNotMatch(JSON.stringify(input), new RegExp(A + '|' + B + '|invented'))
  assert.equal(h.finishes.at(-1).p_usage.reasoning, 850)
  assert.ok(h.finishes.at(-1).p_usage.estimatedUsd > 0)
  assert.equal(h.finishes.at(-1).p_usage.actualUsd, null)
})

test('an unavailable provider degrades safely and invalid model identifiers or duplicates are rejected', async () => {
  const h = harness()
  h.fail()
  assert.equal((await h.call()).state, 'fallback')
  assert.equal((await h.call()).state, 'fallback')
  assert.equal(h.calls.length, 1)
  assert.equal(h.finishes[0].p_error, 'provider_http_503')
  const picks = [{ dish_id: 'a', reason: 'Une idée.' }, { dish_id: 'b', reason: 'Une autre idée.' }]
  assert.deepEqual(checkedRecommendations({ recommendations: picks }, picks), picks)
  assert.equal(checkedRecommendations({ recommendations: [picks[0], picks[0]] }, picks), null)
  assert.equal(checkedRecommendations({ recommendations: picks }, [{ dish_id: 'z' }, picks[1]]), null)
  assert.equal(usageMetrics({ usage: { input_tokens: 1000, output_tokens: 1000,
    input_tokens_details: { cached_tokens: 500 }, output_tokens_details: { reasoning_tokens: 800 } } }, 'gpt-5.5').estimatedUsd, 0.03275)
})

test('browser selection preserves the order of ten results and rejects an explanation tied to a different address', async () => {
  const recommendations = Array.from({ length: 10 }, (_, i) => ({
    dish_id: 'dish' + (12 - i), restaurant_id: 'street', reason: 'Une idée.',
  }))
  const baseRevision = '43:58dc7767f53b30e1b2d175b1681bced5'
  const visualRevision = baseRevision + ':images:2efaac352f446342f9211a0c5d3f1804'
  let catalogueReads = 0
  let response = { state: 'ai', id: A, recommendations, catalogueRevision: baseRevision }
  const builder = { select: () => builder, eq: () => builder, maybeSingle: async () => ({ data: null }) }
  const menu = catalog(13)
  menu.restaurants.push({ ...menu.restaurants[0], id: 'another', name: 'Autre adresse', homeScore: 3,
    dishes: [{ ...menu.restaurants[0].dishes[11], priceVnd: 55000 }] })
  menu.restaurants[0].homeScore = 5
  const client = { from: () => builder, rpc: async (name, params) => {
    if (name !== 'helpeat_catalog_state') return { data: habits }
    catalogueReads++
    return { data: { revision: visualRevision, catalog: params.p_revision === visualRevision ? null : menu } }
  },
    functions: { invoke: async () => ({ data: response }) } }
  const { api } = createRealApi({}, 'https://example.test', client)
  const body = { ...target, zone: 'Khánh Hòa' }
  assert.deepEqual((await api('today', 'POST', body)).suggestions
    .map(dish => ({ dish_id: dish.id, restaurant_id: dish.restaurants[0].id, reason: dish.reason })), recommendations)
  assert.equal(catalogueReads, 1)
  response = { state: 'ai', id: A, catalogueRevision: '44:58dc7767f53b30e1b2d175b1681bced5',
    recommendations: [{ ...recommendations[0], restaurant_id: 'closed' },
    { ...recommendations[1], restaurant_id: 'another' }, ...recommendations.slice(2)] }
  const partial = await api('today', 'POST', body)
  assert.equal(catalogueReads, 3)
  assert.equal(partial.source, 'ai')
  assert.deepEqual(partial.suggestions.map(dish => dish.id), recommendations.slice(1).map(pick => pick.dish_id))
  assert.equal(partial.suggestions[0].restaurants[0].id, 'another')
  assert.equal(partial.suggestions[0].restaurants[0].price, 55000)
  const detail = await api('today', 'POST', { ...body, detailId: recommendations[1].dish_id, restaurantId: 'another' })
  assert.equal(detail.suggestions[0].restaurants[0].id, 'another')
  response = { state: 'pending' }
  const waiting = await api('today', 'POST', body)
  assert.equal(waiting.source, 'pending')
  assert.deepEqual(waiting.suggestions, [])
  response = { state: 'ai', id: A, recommendations: [{ ...recommendations[0], restaurant_id: 'closed' }] }
  const fallback = await api('today', 'POST', body)
  assert.equal(fallback.source, 'fallback')
  assert.equal(fallback.suggestions.length, 10)
  assert.ok(fallback.suggestions.every(dish => !dish.reason))
})

test('daily recommendations reuse the archived cache and exclude non-meal dishes from new inputs and fallback', async () => {
  const h = harness()
  const menu = catalog(13)
  const offers = [['gel','Thạch dừa'],['yogurt','Yaourt hạt đặc'],['drink','Nước mía'],
    ['sauce','Nước mắm'],['side','Cơm trắng'],['side-category','Spécial maison','Accompagnements'],
    ['main','Hamburger chay'],['rolls','Gỏi cuốn'],['rice','Cơm Gà Sốt Bơ Tỏi']]
  menu.restaurants[0].dishes.push(...offers.map(([id,name,category])=>({id,name,category,enabled:true})))
  h.menu(menu)
  const old = prepareRecommendationContext({catalog:menu,habits,meals:profiles[1],target,today:date,zone:'Khánh Hòa',
    coordinates:null,locale:'fr',serviceTime:mealServiceTime(target,now()),includeNonMain:true})
  const hash = await dailyCacheKey(old.context,old.restaurantIdsByDish,'high')
  const recommendation = id=>({dish_id:id,restaurant_id:'street',reason:'Une idée pour ce repas.'})
  h.scopes.set(A+hash,[{state:'success',id:A,result:['gel','main','rice','side','rolls'].map(recommendation)}])
  const reused = await h.call()
  assert.equal(reused.state,'ai')
  assert.deepEqual(reused.recommendations,['main','rice','rolls'].map(recommendation))
  assert.equal(h.calls.length,0)

  const newRun = await h.call({},'accountB')
  assert.equal(newRun.state,'ai')
  const offered = JSON.parse(h.calls[0].input).candidates.map(dish=>dish.name)
  for (const [,name] of offers.slice(0,6)) assert.ok(!offered.includes(name),name)
  const builder = {select:()=>builder,eq:()=>builder,maybeSingle:async()=>({data:null})}
  const client = {from:()=>builder,rpc:async op=>({data:op==='helpeat_catalog'?menu:habits}),
    functions:{invoke:async()=>({data:{state:'fallback'}})}}
  const {api} = createRealApi({},'https://example.test',client)
  const fallback = await api('today','POST',{...target,zone:'Khánh Hòa'})
  assert.equal(fallback.source,'fallback')
  assert.ok(fallback.suggestions.every(dish=>!offers.slice(0,6).some(([id])=>dish.id===id)))
})

test('opening boundaries, overnight hours and unknown schedules use the meal date in Vietnam', () => {
  const date = '2026-12-01'
  const at = time => ({ date, time })
  const hours = [{ day: 1, status: 'parsed', intervals: [{ start: 1320, end: 1560 }] },
    { day: 2, status: 'parsed', intervals: [{ start: 930, end: 1230 }] }]
  assert.equal(restaurantHoursAt(hours, at('01:59')), 'open')
  assert.equal(restaurantHoursAt(hours, at('02:00')), 'closed')
  assert.equal(restaurantHoursAt(hours, at('07:30')), 'closed')
  assert.equal(restaurantHoursAt(hours, at('15:30')), 'open')
  assert.equal(restaurantHoursAt(hours, at('20:30')), 'closed')
  assert.equal(restaurantHoursAt([{ day: 2, status: 'closed' }], at('07:30')), 'closed')
  assert.equal(restaurantHoursAt([], at('07:30')), 'unknown')
  assert.deepEqual(mealServiceTime({ date, meal: 'lunch' }, new Date(date + 'T02:45:00Z')), at('10:00'))
  assert.deepEqual(mealServiceTime({ date, meal: 'breakfast' }, new Date(date + 'T00:30:00Z')), at('07:30'))
})

test('Bánh căn needs an eligible address before it can reach Terra', () => {
  const date = '2026-12-01'
  const source = catalog(1)
  const place = source.restaurants[0]
  place.dishes[0].name = 'Bánh căn'
  const hours = start => [{ day: 2, status: 'parsed', intervals: [{ start, end: 1260 }] }]
  place.hours = hours(930)
  source.restaurants.push({ ...place, id: 'opens-at-eight', hours: hours(480), homeScore: 3 })
  const options = { catalog: source, meals: [], today: date, target: { date, meal: 'breakfast' },
    zone: place.zone, locale: 'vi' }
  assert.equal(prepareRecommendationContext({ ...options, serviceTime: { date, time: '07:30' } }).context.candidates.length, 0)
  const opened = prepareRecommendationContext({ ...options, serviceTime: { date, time: '08:00' } })
  assert.deepEqual(opened.restaurantIdsByDish.get('dish0'), ['opens-at-eight'])
  source.restaurants.push({ ...place, id: 'unknown-schedule', hours: [], homeScore: null })
  const unknown = prepareRecommendationContext({ ...options, serviceTime: { date, time: '07:30' } })
  assert.deepEqual(unknown.restaurantIdsByDish.get('dish0'), ['unknown-schedule'])
})

test('changing the eligible address invalidates cached explanations even when names and scores match', async () => {
  const h = harness()
  const source = catalog(13)
  const primary = source.restaurants[0]
  primary.hours = [{ day: 5, status: 'parsed', intervals: [{ start: 600, end: 690 }] }]
  source.restaurants.push({ ...primary, id: 'street-alternate', hours: [] })
  h.menu(source)
  const first = await h.call()
  assert.equal(first.recommendations.length, 10)
  assert.ok(first.recommendations.every(pick => pick.restaurant_id === 'street'))
  h.clock(date + 'T04:10:00Z')
  assert.deepEqual(await h.call(), first)
  h.clock(date + 'T04:31:00Z')
  const second = await h.call()
  assert.notEqual(second.id, first.id)
  assert.ok(second.recommendations.every(pick => pick.restaurant_id === 'street-alternate'))
  assert.ok(JSON.parse(h.calls[1].input).candidates.every(dish => dish.restaurants.length === 1))
  assert.equal(h.calls.length, 2)
})

test('Postgres reserves once and keeps the cache and metrics inaccessible to readers', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create schema private; create schema auth; create role anon; create role authenticated; create role service_role;
      create table auth.users(id uuid primary key);`)
    await db.exec(await readFile(new URL('../supabase/migrations/20261127020246_helpeat_daily_ai.sql', import.meta.url), 'utf8'))
    await db.query('insert into auth.users values ($1),($2)', [A, B])
    const reserve = async (user, refresh = null, count = 3) => (await db.query(
      "select public.helpeat_daily_ai_reserve($1,'context',$2,'lunch','gpt-5.5','high',$3) result",
      [user, refresh, count])).rows[0].result
    assert.equal((await reserve(A)).state, 'disabled')
    await db.query("update private.helpeat_daily_ai_config set enabled=true,pilot_hashes=array[encode(sha256(convert_to($1,'UTF8')),'hex')]", [A])
    assert.equal((await reserve(B)).state, 'disabled')
    const first = await reserve(A)
    assert.equal(first.state, 'reserved')
    assert.equal((await reserve(A)).state, 'pending')
    const picks = ['a', 'b', 'c'].map(dish_id => ({ dish_id, reason: 'Exemple' }))
    assert.equal((await db.query("select public.helpeat_daily_ai_finish($1,$2,'{\"estimatedUsd\":0.15}',100,null) saved",
      [first.id, JSON.stringify(picks)])).rows[0].saved, true)
    assert.equal((await reserve(A)).id, first.id)
    assert.equal((await reserve(A, first.id)).state, 'exhausted')
    await db.exec(await readFile(new URL('../supabase/migrations/20261127071259_helpeat_daily_ai_format.sql', import.meta.url), 'utf8'))
    const reserveForFormat = async (user, refresh = null) => (await db.query(
      "select public.helpeat_daily_ai_reserve_for_format($1,'context',$2,'lunch','gpt-5.5','high',6) result",
      [user, refresh])).rows[0].result
    assert.equal((await reserveForFormat(B)).state, 'disabled')
    await db.exec("update private.helpeat_daily_ai_config set format_version='compact_v1'")
    assert.deepEqual(await reserveForFormat(A), { id: first.id, state: 'success', result: picks })
    const compact = await reserveForFormat(A, first.id)
    assert.equal(compact.state, 'reserved')
    assert.equal(compact.format_version, 'compact_v1')
    assert.deepEqual([...compact.excluded].sort(), ['a', 'b', 'c'])
    assert.equal((await reserveForFormat(A, first.id)).state, 'pending')
    const recorded = (await db.query(`select format_version, attempts, successes, pending, estimated_total_usd
      from private.helpeat_daily_ai_metrics_by_format order by format_version`)).rows
    assert.deepEqual(recorded.map(r => [r.format_version, Number(r.attempts), Number(r.successes), Number(r.pending), r.estimated_total_usd]),
      [['compact_v1', 1, 0, 1, null], ['legacy', 1, 1, 0, '0.15']])
    await db.exec("update private.helpeat_daily_ai_config set format_version='legacy'")
    assert.equal((await db.query('select format_version from private.helpeat_daily_ai_runs where id=$1', [compact.id])).rows[0].format_version,
      'compact_v1')
    const refreshedPicks = ['d', 'e', 'f'].map(dish_id => ({ dish_id, reason: 'Exemple après renouvellement' }))
    assert.equal((await db.query(`select public.helpeat_daily_ai_finish($1,$2,
      '{"input":1600,"output":700,"reasoning":500,"estimatedUsd":0.029}',110,null) saved`,
      [compact.id, JSON.stringify(refreshedPicks)])).rows[0].saved, true)
    assert.deepEqual(await reserveForFormat(A), { id: compact.id, state: 'success', result: refreshedPicks })
    const compactMetrics = (await db.query(`select total_input_tokens, total_output_tokens,
      total_reasoning_tokens, estimated_total_usd, mean_duration_ms
      from private.helpeat_daily_ai_metrics_by_format where format_version='compact_v1'`)).rows[0]
    assert.deepEqual(Object.values(compactMetrics).map(Number), [1600, 700, 500, 0.029, 110])
    await db.query("update private.helpeat_daily_ai_config set pilot_hashes=pilot_hashes || encode(sha256(convert_to($1,'UTF8')),'hex')", [B])
    const other = await reserve(B)
    assert.equal(other.state, 'reserved')
    assert.notEqual(other.id, first.id)
    const metrics = (await db.query('select * from private.helpeat_daily_ai_metrics')).rows[0]
    assert.deepEqual([Number(metrics.successes), Number(metrics.estimated_usd_per_recommendation)], [2, 0.179 / 6])
    await db.exec('set role authenticated')
    await assert.rejects(db.query("select public.helpeat_daily_ai_config($1)", [A]), { code: '42501' })
    await assert.rejects(reserveForFormat(A), { code: '42501' })
    await assert.rejects(db.query('select * from private.helpeat_daily_ai_runs'), { code: '42501' })
    await assert.rejects(db.query('select * from private.helpeat_daily_ai_metrics_by_format'), { code: '42501' })
  } finally {
    await db.close()
  }
})
