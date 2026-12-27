import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRealApi } from '../public/supabase.mjs'
import { dishFamilies } from '../public/dish-families.mjs'
import { homeCatalog } from '../public/catalog.mjs'

const date = '2026-12-21'
const coordinates = { lat: 12.24, lng: 109.18 }
const body = { date, meal: 'dinner', locale: 'vi', coordinates, familyRefresh: true }
const place = 'local-restaurant'
const documented = [
  { id: 'cha', name: 'Bún chả' }, { id: 'cha-hai', name: 'Bún chả Hai Thơm' },
  { id: 'quang', name: 'Mì Quảng hải sản' }, { id: 'drink', name: 'Cà phê' },
]
const fixtureDishes = [...documented, ...Array.from({ length: 62 }, (_, index) => ({
  id: 'dish-' + String(index).padStart(2, '0'), name: 'Món thử ' + String(index).padStart(2, '0'),
}))].map(dish => ({ ...dish, enabled: true, priceVnd: 30000 }))

function replay({ dishes = fixtureDishes, pause, pendingResult } = {}) {
  const catalogue = { source: 'HOME Reviews', version: 1, restaurants: [{ id: place, name: 'Test Nha Trang',
    venueType: 'street_food', latitude: coordinates.lat, longitude: coordinates.lng, dishes }] }
  const identities = dishFamilies(homeCatalog(catalogue))
  const rounds = new Map()
  const placements = []
  const edge = []
  const rpc = []
  const empty = { status: 'new', generation: 0, primary: [], discoveries: [], excludedFamilies: [] }
  if (pendingResult) rounds.set(date + ':dinner', { ...empty, status: 'pending', recoverable: true })
  const getState = key => rounds.get(key) ?? empty
  const stateFor = (key, full = true) => ({ ...getState(key), ...(full ? {
    today: date, cooldownDays: 7, history: [{ mainDish: 'mon thu 61', date: '2026-12-14', meal: 'lunch' }], placements,
    consumed: [{ name: 'Món thử 60', count: 2, recentCount: 2 }],
    previousMeal: { status: 'confirmed', date, meal: 'lunch', dishes: [{ name: 'Mì Quảng ếch' }] },
  } : {}) })
  const builder = { select: () => builder, eq: () => builder, maybeSingle: async () => ({ data: null }) }
  function api() {
    const client = {
      from: () => builder,
      rpc: async (name, params) => {
        rpc.push(name)
        if (name === 'helpeat_catalog_state') return { data: { revision: 'current', catalog: catalogue } }
        if (name === 'helpeat_habits') return { data: [] }
        const key = [params.p_date, params.p_slot].join(':')
        const round = getState(key)
        if (name === 'helpeat_daily_refresh_state') return { data: stateFor(key, !params.p_summary) }
        if (name === 'helpeat_daily_refresh_begin') {
          const { p_expected: expected, p_manual: manual } = params
          const pending = round.status === 'pending'
          if (expected !== round.generation || pending && (manual || !round.recoverable) || round.status === 'ready' && !manual) {
            return { data: { ...stateFor(key, false), started: false } }
          }
          rounds.set(key, { ...round, generation: manual ? expected + 1 : expected, status: 'pending',
            recoverable: false,
            excludedFamilies: [...round.excludedFamilies, ...[...round.primary, ...round.discoveries].map(pick => pick.family)] })
          return { data: { ...stateFor(key), started: true, writerToken: 'writer-' + getState(key).generation } }
        }
        assert.equal(name, 'helpeat_daily_refresh_finish')
        assert.equal(params.p_writer_token, 'writer-' + round.generation)
        const { p_primary: primary, p_discoveries: discoveries, p_scope: scope, p_source: source } = params
        const savedFamilies = [...primary, ...discoveries].map(pick => pick.family)
        assert.equal(savedFamilies.length, new Set(savedFamilies).size)
        assert.ok(!savedFamilies.some(family => round.excludedFamilies.includes(family)))
        for (const pick of discoveries) {
          placements.push({ mainDish: pick.family, dishId: pick.dishId, meal: params.p_slot, position: placements.length })
        }
        rounds.set(key, { ...round, primary, discoveries, source, scope, status: 'ready' })
        return { data: { ...stateFor(key, false), accepted: true } }
      },
      functions: { invoke: async (_name, { body: request }) => {
        edge.push(request.familySelection.generation)
        await pause?.(request.familySelection.generation)
        if (pendingResult === 'pending') return { data: { state: 'pending' } }
        return { data: { state: 'ai', catalogueRevision: 'current', recommendations: documented.map(({ id }) => ({
          dish_id: id, restaurant_id: place, reason: 'Gợi ý trong kiểm thử.',
        })) } }
      } },
    }
    return createRealApi({}, 'https://example.test', client).api
  }
  const families = data => [...data.suggestions, ...data.discoveries].map(dish => identities.keyFor(dish.id, dish.name))
  return { api, families, edge, rpc }
}

test('an explicit refresh replaces both lists, persists cumulative families and stops on exhaustion', async () => {
  const model = replay()
  const seen = new Set()
  let data = await model.api()('today', 'POST', body)
  for (let click = 0; click < 4; click++) {
    assert.equal(data.suggestions.length, 10)
    assert.equal(data.discoveries.length, 5)
    const families = model.families(data)
    assert.equal(new Set(families).size, 15)
    assert.ok(!families.some(family => seen.has(family) || family === 'mi quang'))
    assert.ok(data.discoveries.every(dish => !['dish-60', 'dish-61'].includes(dish.id)))
    for (const family of families) seen.add(family)
    if (click < 3) data = await model.api()('today', 'POST', { ...body, refresh: true, generation: data.generation })
  }
  const reload = await model.api()('today', 'POST', body)
  assert.deepEqual(model.families(reload), model.families(data))
  assert.deepEqual(model.edge, [0, 1, 2, 3])
  const short = await model.api()('today', 'POST', { ...body, refresh: true, generation: data.generation })
  assert.ok(short.suggestions.length < 10)
  assert.ok(!model.families(short).some(family => seen.has(family)))
  const empty = await model.api()('today', 'POST', { ...body, refresh: true, generation: short.generation })
  assert.equal(empty.exhausted, true)
  assert.deepEqual(model.families(empty), [])
  assert.deepEqual(model.edge, [0, 1, 2, 3, 4])
})

test('two independently connected devices converge on one refresh', async () => {
  let release, entered
  const gate = new Promise(resolve => { release = resolve })
  const started = new Promise(resolve => { entered = resolve })
  const model = replay({ pause: generation => generation === 1 ? (entered(), gate) : undefined })
  const first = await model.api()('today', 'POST', body)
  const refresh = { ...body, refresh: true, generation: first.generation }
  const owner = model.api()('today', 'POST', refresh)
  await started
  try {
    const second = await model.api()('today', 'POST', refresh)
    assert.equal(second.roundPending, true)
    assert.deepEqual(model.families(second), model.families(first))
    assert.deepEqual(model.edge, [0, 1])
  } finally {
    release()
  }
  const updated = await owner
  const onOtherDevice = await model.api()('today', 'POST', body)
  assert.equal(onOtherDevice.roundPending, false)
  assert.deepEqual(model.families(onOtherDevice), model.families(updated))
  const staleClick = await model.api()('today', 'POST', refresh)
  assert.deepEqual(model.families(staleClick), model.families(updated))
  assert.deepEqual(model.edge, [0, 1])
})

test('an interrupted round publishes its previously saved recommendations in the same generation', async () => {
  const model = replay({ pendingResult: 'ai' })
  const data = await model.api()('today', 'POST', body)
  assert.equal(data.generation, 0)
  assert.equal(data.roundPending, false)
  assert.equal(data.source, 'ai')
  assert.equal(data.suggestions[0].id, 'cha')
  assert.equal(data.suggestions[0].reason, 'Gợi ý trong kiểm thử.')
  const reload = await model.api()('today', 'POST', body)
  assert.deepEqual(reload.suggestions, data.suggestions)
  assert.deepEqual(model.edge, [0])
})

test('recovery publishes eligible fallback dishes when no provider answer is available', async () => {
  const model = replay({ pendingResult: 'pending' })
  const data = await model.api()('today', 'POST', body)
  assert.equal(data.generation, 0)
  assert.equal(data.roundPending, false)
  assert.equal(data.source, 'fallback')
  assert.equal(data.suggestions.length, 10)
  assert.ok(data.suggestions.every(dish => !dish.reason))
  assert.deepEqual(model.edge, [0])
})
