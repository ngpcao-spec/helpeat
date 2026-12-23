import assert from 'node:assert/strict'
import { test } from 'node:test'
import { journalCatalogue, journalDishPhotos, recentConfirmedDishes } from '../public/journal.mjs'
import { journalPhotoHandler } from '../supabase/functions/helpeat-ai/journal-photo.mjs'

const image = name => 'https://images.example/' + name + '.webp'
const dish = (id, name, photo, source = 'menu') => ({
  id, name: { vi: name }, image: photo, source, meals: [], price: null,
})
const venue = (id, zone, mainDishImage, dishes) => ({
  id, name: { vi: id }, zone, mainDishImage, photo: image('facade'), dishes, scoreMax: 6,
})

test('journal preserves the image for a known venue and only lists documented dish offers in the selected area', () => {
  const bun = dish('bun', 'Bún bò', image('bun'))
  const pho = dish('pho', 'Phở bò', image('pho'))
  const lookup = journalCatalogue([
    venue('old-venue', 'Đà Nẵng', image('main'), [bun, pho]),
    venue('nearby', 'Nha Trang', '', [bun, pho]),
    venue('unverified', 'Nha Trang', '', [dish('pho', 'Phở bò', '', 'restaurant_name')]),
    venue('not-local', 'Hà Nội', '', [pho]),
  ], 'Nha Trang')
  assert.deepEqual(lookup({ name: 'Bún bò', id: 'bun', restaurantId: 'old-venue' }).images, [image('main'), image('bun')])
  assert.equal(lookup({ name: 'Bún bò', restaurantId: 'old-venue' }).restaurant.id, 'old-venue')
  assert.deepEqual(lookup({ name: 'Phở bò' }).images, [image('pho')])
  assert.deepEqual(lookup({ name: 'Phở bò' }).restaurants.map(place => place.id), ['nearby'])
  assert.deepEqual(lookup({ name: 'Món tự ghi' }), { images: [], restaurants: [] })
  assert.deepEqual(lookup({ name: 'Món tự ghi', restaurantId: 'gone' }), { images: [], restaurant: null })
  assert.deepEqual(lookup({ name: 'Món tự ghi', restaurantId: 'old-venue' }).images, [])
})

test('journal uses published preparation images for recorded offers and older name-only entries', () => {
  const beef = { ...dish('beef-banh-mi', 'Bánh mì bò Mỹ - USDA', ''),
    imageReference: { id: 'charcoal-beef', imageUrl: image('charcoal-beef') } }
  const egg = { ...dish('egg-banh-mi', 'Banh mi pate & fried egg', ''),
    imageReference: { id: 'egg-and-pate', imageUrl: image('egg-and-pate') } }
  const withOwnImage = { ...beef, image: image('own-beef') }
  const lookup = journalCatalogue([
    venue('my-banh-mi', 'Nha Trang', '', [beef]),
    venue('hoi-an-1996', 'Nha Trang', '', [egg]),
    venue('other', 'Nha Trang', '', [withOwnImage]),
  ], 'Nha Trang')

  assert.deepEqual(lookup({ id: beef.id, name: beef.name.vi, restaurantId: 'my-banh-mi' }).images, [image('charcoal-beef')])
  assert.deepEqual(lookup({ name: egg.name.vi, restaurantId: 'hoi-an-1996' }).images, [image('egg-and-pate')])
  assert.deepEqual(lookup({ name: egg.name.vi }).images, [image('egg-and-pate')])
  assert.deepEqual(lookup({ id: beef.id, name: beef.name.vi, restaurantId: 'other' }).images, [image('own-beef'), image('charcoal-beef')])
})

test('journal recovers a former specialty illustration by the saved dish identity', () => {
  const entry = { id: 'old-noodle-dish', name: 'Hủ Tiếu', restaurantId: 'old-venue' }
  const restaurant = {
    ...venue(entry.restaurantId, 'Nha Trang', '', [dish('current-noodles', 'Hủ tiếu bò viên', image('current'))]),
    specialty: { vi: 'HỦ TIẾU' }, specialtySource: 'menu',
  }
  const broth = {
    ...dish('broth-variant', 'Hủ tiếu nước', ''),
    imageReference: { id: 'broth-preparation', imageDishId: entry.id, imageUrl: image('old-noodles') },
  }
  const source = venue('other-venue', 'Nha Trang', '', [broth])
  const lookup = journalCatalogue([restaurant, source], 'Nha Trang')
  assert.deepEqual(lookup(entry).images, [image('old-noodles')])
  assert.equal(lookup(entry).restaurant.id, entry.restaurantId)
  assert.deepEqual(lookup({ ...entry, id: 'unknown-dish' }).images, [])
  assert.deepEqual(lookup({ ...entry, restaurantId: 'unpublished-venue' }).images, [])
  assert.deepEqual(lookup({ name: 'Cơm vit' }).images, [])
  assert.deepEqual(lookup({ ...entry, name: 'Another specialty' }).images, [])

  const sameImage = venue('another-venue', 'Nha Trang', '', [dish(entry.id, 'Hủ Tiếu', image('old-noodles'))])
  assert.deepEqual(journalCatalogue([restaurant, source, sameImage], 'Nha Trang')(entry).images, [image('old-noodles')])
  const conflict = venue('conflict', 'Nha Trang', '', [dish(entry.id, 'Hủ Tiếu', image('different-noodles'))])
  assert.deepEqual(journalCatalogue([restaurant, source, conflict], 'Nha Trang')(entry).images, [])
})

test('recent dishes follow meal chronology, exclude plans and stop at the ten latest consumed dishes', () => {
  const meal = (date, slot, names, status = 'confirmed') => ({
    date, meal: slot, status, dishes: names.map(name => ({ name })),
  })
  const entries = [
    meal('2026-12-14', 'dinner', ['Planned'], 'planned'),
    meal('2026-12-14', 'breakfast', ['Breakfast']),
    meal('2026-11-01', 'dinner', ['Last eligible', 'Beyond limit']),
    meal('2026-12-14', 'lunch', ['Lunch 1', 'Lunch 2']),
    meal('2026-12-15', 'dinner', ['Dinner 1', 'Dinner 2', 'Dinner 3', 'Dinner 4', 'Dinner 5', 'Dinner 6']),
    meal('2026-12-16', 'lunch', ['Future']),
  ]
  const recent = recentConfirmedDishes(entries, '2026-12-15')
  assert.deepEqual(recent.map(({ dish }) => dish.name), [
    'Dinner 1', 'Dinner 2', 'Dinner 3', 'Dinner 4', 'Dinner 5', 'Dinner 6',
    'Lunch 1', 'Lunch 2', 'Breakfast', 'Last eligible',
  ])
  assert.equal(recent[0].meal, entries[4])
})

test('recent meals prefer personal photos, preserve provenance and never use a picture of the restaurant', () => {
  const bun = { ...dish('bun', 'Bún bò', image('bun')), imageSource: 'ai_generated',
    imageReference: { id: 'bun-ref', imageUrl: image('shared') } }
  const lookup = journalDishPhotos([venue('venue', 'Nha Trang', image('unrelated-specialty'), [bun])])
  assert.deepEqual(lookup({ meal: { photoUrl: image('meal') }, dish: {
    name: 'Bún bò', id: 'bun', restaurantId: 'venue', photoUrl: image('personal'),
  } }), [
    { url: image('personal'), caption: 'recentMealPersonalPhoto' },
    { url: image('meal'), caption: 'recentMealPersonalPhoto' },
    { url: image('bun'), caption: 'dishIllustration' },
    { url: image('shared'), caption: 'preparationIllustration' },
  ])
  assert.deepEqual(lookup({ meal: {}, dish: { name: 'Autre plat', restaurantId: 'venue' } }), [])
  assert.deepEqual(lookup({ meal: {}, dish: { name: 'Autre plat', photoUrl: 'javascript:alert(1)' } }), [])
})

test('the photo route authenticates Google, enforces quotas and keeps images out of quota requests', async () => {
  const actor = 'aaaaaaaa-0000-4000-8000-000000000001'
  const expected = { action: 'photo', language: 'vi', images: ['valid jpeg'] }
  const env = {
    SUPABASE_URL: 'https://database.example', SUPABASE_ANON_KEY: 'test-anon',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service', OPENAI_API_KEY: 'test-openai', HELPEAT_JOURNAL_PHOTO_ENABLED: 'true',
  }
  const records = []
  let analyzeCalls = 0
  let quota = true
  let identity = actor
  const route = journalPhotoHandler(key => env[key], request => request.json(),
    images => JSON.stringify(images) === JSON.stringify(expected.images),
    async body => {
      assert.deepEqual(body, expected)
      analyzeCalls++
      return Response.json({ dishes: ['Bún bò', 'Phở bò'] })
    }, async (url, options) => {
      records.push([new URL(url).pathname.split('/').at(-1), options.headers.Authorization, JSON.parse(options.body)])
      return Response.json(url.endsWith('helpeat_google_user') ? identity : quota)
    })
  const request = (body = expected, headers = { Authorization: 'Bearer test-session' }) =>
    new Request('https://functions.example/helpeat-ai/photo', { method: 'POST', headers, body: JSON.stringify(body) })
  assert.equal((await route(request(expected, {}))).status, 401)
  assert.equal((await route(request(expected, { Origin: 'https://other.example' }))).status, 403)
  identity = null
  assert.equal((await route(request())).status, 401)
  identity = actor
  assert.equal((await route(request({ images: [] }))).status, 400)
  quota = false
  assert.equal((await route(request())).status, 429)
  assert.equal(analyzeCalls, 0)
  quota = true
  const accepted = await route(request({ ...expected, userId: 'untrusted' }))
  assert.equal(accepted.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(await accepted.json(), { dishes: ['Bún bò', 'Phở bò'] })
  assert.equal(analyzeCalls, 1)
  assert.deepEqual(records.slice(-2), [
    ['helpeat_google_user', 'Bearer test-session', {}],
    ['helpeat_reserve_journal_photo', 'Bearer test-service', { p_actor: actor }],
  ])
})
