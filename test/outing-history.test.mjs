import assert from 'node:assert/strict'
import test from 'node:test'
import { addOutingPage, findOutingRestaurant, lastOutingPage, moreOutingRequest, readOutingHistory, readSavedOutingHistory, saveOutingHistory } from '../public/outing-history.mjs'

const restaurant = (id, placeId = null) => ({ id, placeId })
const results = (main, alternatives = [], more = true, source = 'ai') => ({ main, alternatives, more, source })
const criteria = () => ({ mode: 'gps', origin: { latitude: 12.24, longitude: 109.19 }, zone: '',
  party: 6, wish: 'Hải sản tươi, yên tĩnh', visitDateTime: '2026-12-19T19:00', moment: 'dinner', locale: 'vi' })

test('new results follow earlier results and only displayed restaurants are excluded by either identity', () => {
  const original = criteria()
  const first = addOutingPage(null, original, results([restaurant('UUID-A', 'Place-A')], [restaurant('uuid-b')]))
  original.wish = 'Pizza'
  original.origin.latitude = 15
  assert.deepEqual(moreOutingRequest(first), { ...criteria(), seen: ['uuid-a', 'uuid-b'], seenPlaceIds: ['Place-A'] })

  const second = addOutingPage(first, null, results(
    [restaurant('uuid-a-new', 'Place-A'), restaurant('uuid-c', 'Place-C')],
    [restaurant('UUID-B', 'Place-B'), restaurant('uuid-d', 'Place-D'), restaurant('uuid-c-copy', 'Place-C')],
  ))
  assert.deepEqual(lastOutingPage(second).main.map(item => item.id), ['uuid-c'])
  assert.deepEqual(lastOutingPage(second).alternatives.map(item => item.id), ['uuid-d'])
  assert.deepEqual(moreOutingRequest(second), { ...criteria(), seen: ['uuid-a', 'uuid-b', 'uuid-c', 'uuid-d'],
    seenPlaceIds: ['Place-A', 'Place-C', 'Place-D'] })

  const third = addOutingPage(second, null, results([restaurant('uuid-e')], [], false, 'cache'))
  assert.equal(moreOutingRequest(third), null)
  assert.deepEqual(third.pages.flatMap(page => [...page.main, ...page.alternatives]).map(item => item.id),
    ['UUID-A', 'uuid-b', 'uuid-c', 'uuid-d', 'uuid-e'])
  assert.equal(third.pages[0], first.pages[0])
  assert.equal(third.pages[1], second.pages[1])
  assert.equal(findOutingRestaurant(third, 'uuid-b'), first.pages[0].alternatives[0])
  assert.equal(findOutingRestaurant(third, 'uuid-e'), lastOutingPage(third).main[0])
})

test('failures and exhaustion retain all displayed restaurants', () => {
  const first = addOutingPage(null, criteria(), results([restaurant('first', 'place')]))
  const history = addOutingPage(first, null, results([restaurant('second')]))
  const retry = moreOutingRequest(history)
  for (const source of ['pending', 'fallback', 'presel']) {
    assert.throws(() => addOutingPage(history, null, results([restaurant('unshown')], [], true, source)), /outingUnavailable/)
    assert.deepEqual(moreOutingRequest(history), retry)
  }
  assert.throws(() => addOutingPage(history, null, results([restaurant('alias', 'place')])), /outingUnavailable/)
  assert.deepEqual(moreOutingRequest(history), retry)
  const exhausted = addOutingPage(history, null, results([], [], false, 'presel'))
  assert.equal(exhausted.pages.length, 2)
  assert.equal(exhausted.pages[0], history.pages[0])
  assert.deepEqual(lastOutingPage(exhausted).main, lastOutingPage(history).main)
  assert.equal(moreOutingRequest(exhausted), null)
})

test('an explicit new search starts with fresh criteria and can show a restaurant again', () => {
  const history = addOutingPage(null, { ...criteria(), mode: 'zone', origin: null, zone: 'Nha Trang', party: 3, wish: 'Pizza' },
    results([restaurant('uuid-a', 'Place-A')]))
  assert.deepEqual(moreOutingRequest(history).seen, ['uuid-a'])
  assert.equal(moreOutingRequest(history).wish, 'Pizza')
  assert.equal(history.pages.length, 1)
})

test('session history restores all results from before the continuous list and supports older builds', () => {
  const items = new Map()
  const storage = {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: key => items.delete(key),
  }
  const first = addOutingPage(null, criteria(), results([restaurant('first')]))
  const second = addOutingPage(first, null, results([restaurant('second')]))
  storage.setItem('account-a', JSON.stringify({ ...second, index: 0 }))
  const restored = readOutingHistory('account-a', storage)
  assert.deepEqual(restored, second)
  assert.deepEqual(moreOutingRequest(restored).seen, ['first', 'second'])
  saveOutingHistory('account-a', restored, storage)
  assert.equal(JSON.parse(storage.getItem('account-a')).index, 1)
  assert.deepEqual(readOutingHistory('account-a', storage), second)
  assert.equal(readOutingHistory('account-b', storage), null)
  saveOutingHistory('account-a', null, storage)
  assert.equal(readOutingHistory('account-a', storage), null)
  assert.doesNotThrow(() => saveOutingHistory('account-a', second, {}))
  assert.equal(readOutingHistory('account-a', { getItem: () => 'invalid JSON' }), null)
})

test('a continuation keeps the publication across midnight and a restart', () => {
  const cataloguePublication = '11111111-1111-4111-8111-111111111111'
  const first = addOutingPage(null, criteria(), {...results([restaurant('first')]), cataloguePublication})
  const restored = readOutingHistory('test', { getItem: () => JSON.stringify(first) })
  assert.deepEqual(moreOutingRequest(restored), {...criteria(), seen: ['first'], seenPlaceIds: [], cataloguePublication})
  const second = addOutingPage(restored, null, {...results([restaurant('second')]), cataloguePublication})
  assert.equal(moreOutingRequest(second).cataloguePublication, cataloguePublication)
  for (const page of [results([restaurant('mixed')]), {...results([restaurant('mixed')]),
    cataloguePublication: '22222222-2222-4222-8222-222222222222'}]) {
    assert.throws(() => addOutingPage(second, null, page), /outingRefreshResults/)
    assert.equal(readOutingHistory('test', { getItem: () => JSON.stringify({...second, pages:[...second.pages,page]}) }), null)
  }
  assert.equal(moreOutingRequest(addOutingPage(null, criteria(), results([restaurant('new')]))).cataloguePublication, undefined)
})

test('both pre-release search sessions stay accessible under the same account', () => {
  const key = 'account-a'
  const stored = new Map()
  const storage = { getItem: name => stored.get(name) ?? null, setItem: (name, value) => stored.set(name, value) }
  const earlier = addOutingPage(null, criteria(), results([restaurant('earlier')]))
  const cataloguePublication = '11111111-1111-4111-8111-111111111111'
  const pilot = addOutingPage(null, criteria(), { ...results([restaurant('pilot')]), cataloguePublication })
  saveOutingHistory(key + ':storage', pilot, storage)
  assert.deepEqual(readSavedOutingHistory(key, false, storage), { history: pilot, formerPilot: true, hasOther: false })
  saveOutingHistory(key, earlier, storage)
  assert.deepEqual(readSavedOutingHistory(key, false, storage), { history: earlier, formerPilot: false, hasOther: true })
  assert.deepEqual(readSavedOutingHistory(key, true, storage), { history: pilot, formerPilot: true, hasOther: true })
  assert.equal(moreOutingRequest(pilot).cataloguePublication, cataloguePublication)
  assert.deepEqual(readSavedOutingHistory('account-b', true, storage), { history: null, formerPilot: false, hasOther: false })
})
