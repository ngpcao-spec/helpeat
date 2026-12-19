import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dailyMapPlaces, verifiedDailyMapPosition } from '../public/daily-map-positions.mjs'
import { createRealApi } from '../public/supabase.mjs'

const venue = '79141498-9ff5-4d2f-af60-c66446566346'
const address = 'Chung cư 09, Nguyễn Thiện Thuật, Nha Trang, Khánh Hòa 650000, Việt Nam'
const recognized = verifiedDailyMapPosition(venue, address)
const meal = (id, primary, alternate) => ({ id, restaurants: [{ id: primary, mapPosition: primary === venue ? recognized : null },
  ...(alternate ? [{ id: alternate, mapPosition: recognized }] : [])] })

test('a verified map position requires the establishment ID and the same published address', () => {
  assert.equal(recognized.precision, 'address')
  assert.equal(recognized.sourceId, 'd7a8c92f-fb34-438f-8c69-8ce098b2ebab')
  assert.deepEqual(verifiedDailyMapPosition(venue, ' ' + address.normalize('NFD') + ' '), recognized)
  assert.equal(verifiedDailyMapPosition(venue, address.replace('09', '19')), null)
  assert.equal(verifiedDailyMapPosition('different-establishment', address), null)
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

test('normal Daily hydration preserves AI picks and the existing distance while passing independent positions', async () => {
  const dishes = [{ id: 'quang', name: 'Mì Quảng', enabled: true }, { id: 'rice', name: 'Cơm gà', enabled: true }]
  const source = {
    source: 'HOME Reviews', version: 1, restaurants: [
      { id: venue, name: 'Cảm Động', venueType: 'street_food', zone: 'Nha Trang',
        address, latitude: 12.24, longitude: 109.18, dishes },
      { id: 'unverified', name: 'Autre adresse', venueType: 'street_food', zone: 'Nha Trang',
        address, latitude: 12.24, longitude: 109.19, dishes, mapPosition: recognized },
    ],
  }
  const recommendations = [
    { dish_id: 'rice', restaurant_id: 'unverified', reason: 'Gợi ý cho bữa tối.' },
    { dish_id: 'quang', restaurant_id: venue, reason: 'Một món mì.' },
  ]
  const builder = { select: () => builder, eq: () => builder, maybeSingle: async () => ({ data: null }) }
  const calls = []
  const client = {
    from: () => builder,
    rpc: async name => ({ data: name === 'helpeat_catalog_state' ? { revision: 'test', catalog: source } : [] }),
    functions: { invoke: async name => {
      calls.push(name)
      return { data: { state: 'ai', recommendations, catalogueRevision: 'test' } }
    } },
  }
  const { api } = createRealApi({}, 'https://example.test', client)
  const body = { date: '2026-12-19', meal: 'dinner', zone: 'Nha Trang', coordinates: { lat: 12.24, lng: 109.18 } }
  const result = await api('today', 'POST', body)
  const primary = result.suggestions.map(dish => dish.restaurants[0])
  assert.deepEqual(result.suggestions.map(dish => [dish.id, dish.reason]), recommendations.map(pick => [pick.dish_id, pick.reason]))
  assert.deepEqual(primary.map(place => place.id), ['unverified', venue])
  assert.equal(primary[0].mapPosition, undefined)
  assert.deepEqual(primary[1].mapPosition, recognized)
  assert.equal(primary[1].distanceKm, 0)
  assert.equal(primary[1].lat, undefined)
  const detail = await api('today', 'POST', { ...body, detailId: 'quang', restaurantId: venue })
  assert.deepEqual(detail.suggestions[0].restaurants[0].mapPosition, recognized)
  assert.deepEqual(calls, ['helpeat-daily'])
})
