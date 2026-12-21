import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dailyMapPlaces, outingMapPlaces, withDailyMapPositions } from '../public/daily-map-positions.mjs'
import { createRealApi } from '../public/supabase.mjs'

const venue = 'future-venue'
const address = 'Same address in the test catalogue'
const recognized = { lat: 12.24, lng: 109.18 }
const meal = (id, primary, alternate) => ({ id, restaurants: [{ id: primary, mapPosition: primary === venue ? recognized : null },
  ...(alternate ? [{ id: alternate, mapPosition: recognized }] : [])] })

test('only finite in-range catalogue coordinates for the selected establishment can be plotted', () => {
  const suggestions = ['bad-latitude', 'bad-longitude', 'missing', 'different-establishment', venue].map(id => ({
    id, restaurants: [{ id, address }],
  }))
  const result = withDailyMapPositions(suggestions, [
    { id: 'bad-latitude', lat: 91, lng: 80 },
    { id: 'bad-longitude', lat: 0, lng: '12' },
    { id: 'missing', lat: null, lng: 2 },
    { id: venue, ...recognized },
  ])
  assert.deepEqual(result.slice(0, 4), suggestions.slice(0, 4))
  assert.deepEqual(result[4].restaurants[0].mapPosition, recognized)
  assert.equal(suggestions[4].restaurants[0].mapPosition, undefined)
  assert.deepEqual(withDailyMapPositions(suggestions, [{ id: venue, lat: 0, lng: 0 }])[4]
    .restaurants[0].mapPosition, { lat: 0, lng: 0 })
})

test('only primary addresses from the current recommendations get markers', () => {
  const first = meal('second-dish', venue)
  const second = meal('first-dish', venue)
  const withoutPosition = meal('third-dish', 'unverified', 'not-the-recommended-restaurant')
  const results = dailyMapPlaces([first, withoutPosition, second])
  assert.equal(results.missing, 1)
  assert.deepEqual(results.places.map(group => group.dishes), [[first, second]])
  assert.deepEqual(dailyMapPlaces([withoutPosition]), { places: [], missing: 1 })
})

test('ten distinct future restaurants get a marker without consulting a fixed list or including other venues', () => {
  const restaurants = Array.from({ length: 11 }, (_, index) => ({ id: 'catalogue-' + index,
    lat: 12.24 + index / 1000, lng: 109.18 }))
  const recommendations = restaurants.slice(0, 10).reverse().map(({ id }) => ({
    id: 'dish-' + id, restaurants: [{ id, address }],
  }))
  const results = dailyMapPlaces(withDailyMapPositions(recommendations, restaurants))
  assert.equal(results.places.length, 10)
  assert.deepEqual(results.places.map(place => place.restaurant.id), recommendations.map(dish => dish.restaurants[0].id))
  assert.equal(results.missing, 0)
})

test('outing markers follow the ranked results across pages and keep missing coordinates off the map', () => {
  const coordinates = { latitude: recognized.lat, longitude: recognized.lng }
  const first = { id: 'first', coordinates, photo: 'https://example.test/restaurant.webp' }
  const missing = { id: 'missing' }
  const alternative = { id: 'alternative', coordinates, suggestedDishes: ['A documented dish'] }
  const invalid = { id: 'invalid', coordinates: { latitude: 91, longitude: 109 } }
  const appended = { id: 'appended', coordinates }
  const pages = [{ main: [first, missing], alternatives: [alternative] },
    { main: [invalid, appended], alternatives: [] }]
  const result = outingMapPlaces(pages)
  assert.deepEqual(result.places.map(group => [group.restaurant.id, group.number]),
    [['first', 1], ['alternative', 3], ['appended', 5]])
  assert.deepEqual(result.places[0], { restaurant: { ...first, mapPosition: recognized }, dishes: [], number: 1 })
  assert.equal(result.missing, 2)
  assert.equal(first.mapPosition, undefined)
  assert.deepEqual(outingMapPlaces([{ main: [alternative], alternatives: [] }]).places.map(group => group.restaurant.id),
    ['alternative'])
})

test('normal Daily hydration preserves AI picks, score, price and distance while passing catalogue positions', async () => {
  const dishes = [{ id: 'quang', name: 'Mì Quảng', enabled: true }, { id: 'rice', name: 'Cơm gà', enabled: true }]
  const source = {
    source: 'HOME Reviews', version: 1, restaurants: [
      { id: venue, name: 'Cảm Động', venueType: 'street_food', zone: 'Nha Trang',
        address, latitude: 12.24, longitude: 109.18, homeScore: 4.5, homeScoreMax: 5, homeReviewCount: 12,
        budgetPerPersonVnd: 50000,
        dishes: dishes.map(dish => ({ ...dish, priceVnd: 45000 })) },
      { id: 'unverified', name: 'Autre adresse', venueType: 'street_food', zone: 'Nha Trang',
        address, latitude: 12.24, longitude: null, dishes, mapPosition: recognized },
    ],
  }
  const recommendations = [
    { dish_id: 'rice', restaurant_id: 'unverified', reason: 'Gợi ý cho bữa tối.' },
    { dish_id: 'quang', restaurant_id: venue, reason: 'Một món mì.' },
  ]
  const builder = { select: () => builder, eq: () => builder, maybeSingle: async () => ({ data: null }) }
  const calls = []
  const catalogReads = []
  const client = {
    from: () => builder,
    rpc: async (name, params) => {
      if (name !== 'helpeat_catalog_state') return { data: [] }
      catalogReads.push(params)
      return { data: { revision: 'test', catalog: params.p_revision === 'test' ? null : source } }
    },
    functions: { invoke: async name => {
      calls.push(name)
      return { data: { state: 'ai', recommendations, catalogueRevision: 'test' } }
    } },
  }
  const { api, catalogueBudget } = createRealApi({}, 'https://example.test', client)
  assert.equal(catalogueBudget(venue), undefined)
  const body = { date: '2026-12-19', meal: 'dinner', zone: 'Nha Trang', coordinates: { lat: 12.24, lng: 109.18 } }
  const result = await api('today', 'POST', body)
  const primary = result.suggestions.map(dish => dish.restaurants[0])
  assert.deepEqual(result.suggestions.map(dish => [dish.id, dish.reason]), recommendations.map(pick => [pick.dish_id, pick.reason]))
  assert.deepEqual(primary.map(place => place.id), ['unverified', venue])
  assert.equal(primary[0].mapPosition, undefined)
  assert.deepEqual(primary[1].mapPosition, recognized)
  assert.equal(primary[1].distanceKm, 0)
  assert.equal(primary[1].score, 4.5)
  assert.equal(primary[1].reviewCount, 12)
  assert.equal(primary[1].price, 45000)
  assert.equal(catalogueBudget(venue), 50000)
  assert.equal(catalogueBudget('unknown'), undefined)
  assert.equal(primary[1].lat, undefined)
  assert.deepEqual(catalogReads, [{ p_revision: null }])
  const detail = await api('today', 'POST', { ...body, detailId: 'quang', restaurantId: venue })
  assert.deepEqual(detail.suggestions[0].restaurants[0].mapPosition, recognized)
  assert.deepEqual(catalogReads, [{ p_revision: null }, { p_revision: 'test' }])
  assert.deepEqual(calls, ['helpeat-daily'])
})

test('discovery reads are independent of Daily and reuse stored choices after a competing write', async () => {
  const date = '2026-12-21'
  const dishes = [
    { id: 'pho', name: 'Phở bò' }, { id: 'tai', name: 'Phở tái', variantOf: 'Phở bò' },
    { id: 'rice', name: 'Cơm gà' }, { id: 'sandwich', name: 'Bánh mì' }, { id: 'roll', name: 'Gỏi cuốn' },
  ].map(dish => ({ ...dish, enabled: true, priceVnd: 35000 }))
  const catalog = { source: 'HOME Reviews', version: 1, restaurants: [{ id: venue, name: 'Cảm Động',
    venueType: 'street_food', latitude: recognized.lat, longitude: recognized.lng, dishes }] }
  const builder = { select: () => builder, eq: () => builder, maybeSingle: async () => ({ data: null }) }
  const calls = []
  const competing = { mainDish: 'banh mi', dishId: 'sandwich', meal: 'lunch', position: 1 }
  let placements = []
  let writes = 0
  const client = {
    from: () => builder,
    rpc: async (name, params) => {
      calls.push(name)
      if (name === 'helpeat_catalog_state') return { data: { catalog, revision: 'test' } }
      if (name === 'helpeat_habits') return { data: {} }
      if (name === 'helpeat_discovery_state') return { data: { today: date, cooldownDays: 7, placements,
        history: [], blockers: [], consumed: [{ name: 'Cơm gà', dishId: 'rice', count: 2, recentCount: 2 }] } }
      if (name === 'helpeat_save_discovery_selection') {
        assert.equal(params.p_expected, placements.length)
        if (++writes === 1) {
          placements = [competing]
          return { data: { accepted: false, placements, blockers: [] } }
        }
        assert.deepEqual(params.p_picks, [{ mainDish: 'goi cuon', dishId: 'roll' }])
        placements = [...placements, ...params.p_picks.map(pick => ({ ...pick, meal: params.p_slot, position: 2 }))]
        return { data: { accepted: true, placements, blockers: [] } }
      }
      assert.equal(name, 'helpeat_record_discovery_views')
      assert.deepEqual(params, { p_date: date, p_slot: 'dinner', p_keys: ['goi cuon'] })
      return { data: true }
    },
    functions: { invoke: async name => {
      calls.push(name)
      return { data: { state: 'ai', catalogueRevision: 'test', recommendations: [
        { dish_id: 'pho', restaurant_id: venue, reason: 'Bữa tối' },
      ] } }
    } },
  }
  const body = { date, meal: 'dinner', coordinates: recognized }
  const { api } = createRealApi({}, 'https://example.test', client)
  const today = await api('today', 'POST', body)
  assert.deepEqual(today.suggestions.map(dish => [dish.id, dish.reason]), [['pho', 'Bữa tối']])
  assert.deepEqual(calls, ['helpeat_catalog_state', 'helpeat_habits', 'helpeat-daily'])
  const discoveries = await today.loadDiscoveries(today.suggestions)
  assert.deepEqual(discoveries.map(dish => [dish.id, dish.discovery]), [['roll', 'goi cuon']])
  assert.deepEqual(discoveries[0].restaurants[0].mapPosition, recognized)
  assert.equal(discoveries[0].restaurants[0].price, 35000)
  assert.deepEqual(await today.loadDiscoveries(today.suggestions), discoveries)
  assert.equal(writes, 2)
  await api('discovery-views', 'POST', { date, meal: 'dinner', keys: ['goi cuon'] })
  const detail = await api('today', 'POST', { ...body, detailId: 'roll', discovery: true })
  assert.deepEqual(detail.suggestions, discoveries)
  assert.equal(calls.filter(call => call === 'helpeat-daily').length, 1)
})
