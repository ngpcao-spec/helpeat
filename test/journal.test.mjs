import assert from 'node:assert/strict'
import { test } from 'node:test'
import { journalCatalogue } from '../public/journal.mjs'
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
