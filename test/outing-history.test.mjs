import assert from 'node:assert/strict'
import test from 'node:test'
import { addOutingPage, currentOutingPage, moreOutingRequest, moveOutingPage, readOutingHistory, saveOutingHistory } from '../public/outing-history.mjs'

const restaurant = (id, placeId = null) => ({ id, placeId })
const results = (main, alternatives = [], more = true, source = 'ai') => ({ main, alternatives, more, source })
const criteria = () => ({ mode: 'gps', origin: { latitude: 12.24, longitude: 109.19 }, zone: '',
  party: 6, wish: 'Hải sản tươi, yên tĩnh', visitDateTime: '2026-12-19T19:00', moment: 'dinner', locale: 'vi' })

test('only displayed restaurants are excluded across three pages, by either identity', () => {
  const original = criteria()
  const first = addOutingPage(null, original, results([restaurant('UUID-A', 'Place-A')], [restaurant('uuid-b')]))
  original.wish = 'Pizza'
  original.origin.latitude = 15
  assert.deepEqual(moreOutingRequest(first), { ...criteria(), seen: ['uuid-a', 'uuid-b'], seenPlaceIds: ['Place-A'] })

  const second = addOutingPage(first, null, results(
    [restaurant('uuid-a-new', 'Place-A'), restaurant('uuid-c', 'Place-C')],
    [restaurant('UUID-B', 'Place-B'), restaurant('uuid-d', 'Place-D'), restaurant('uuid-c-copy', 'Place-C')],
  ))
  assert.deepEqual(currentOutingPage(second).main.map(item => item.id), ['uuid-c'])
  assert.deepEqual(currentOutingPage(second).alternatives.map(item => item.id), ['uuid-d'])
  assert.deepEqual(moreOutingRequest(second), { ...criteria(), seen: ['uuid-a', 'uuid-b', 'uuid-c', 'uuid-d'],
    seenPlaceIds: ['Place-A', 'Place-C', 'Place-D'] })

  const third = addOutingPage(second, null, results([restaurant('uuid-e')], [], false, 'cache'))
  assert.equal(moreOutingRequest(third), null)
  const previous = moveOutingPage(third, -1)
  assert.equal(currentOutingPage(previous), currentOutingPage(second))
  assert.equal(moreOutingRequest(previous), null)
  const firstAgain = moveOutingPage(previous, -1)
  assert.equal(currentOutingPage(firstAgain), currentOutingPage(first))
  assert.equal(moveOutingPage(firstAgain, -1), firstAgain)
  assert.equal(currentOutingPage(moveOutingPage(previous, 1)), currentOutingPage(third))
})

test('failures retain the current page and exclusions, exhaustion retains the cards without a new page', () => {
  const history = addOutingPage(null, criteria(), results([restaurant('first', 'place')]))
  const retry = moreOutingRequest(history)
  for (const source of ['pending', 'fallback', 'presel']) {
    assert.throws(() => addOutingPage(history, null, results([restaurant('unshown')], [], true, source)), /outingUnavailable/)
    assert.deepEqual(moreOutingRequest(history), retry)
  }
  assert.throws(() => addOutingPage(history, null, results([restaurant('alias', 'place')])), /outingUnavailable/)
  assert.deepEqual(moreOutingRequest(history), retry)
  const exhausted = addOutingPage(history, null, results([], [], false, 'presel'))
  assert.equal(exhausted.pages.length, 1)
  assert.deepEqual(currentOutingPage(exhausted).main, currentOutingPage(history).main)
  assert.equal(moreOutingRequest(exhausted), null)
})

test('an explicit new search starts with fresh criteria and can show a restaurant again', () => {
  const history = addOutingPage(null, { ...criteria(), mode: 'zone', origin: null, zone: 'Nha Trang', party: 3, wish: 'Pizza' },
    results([restaurant('uuid-a', 'Place-A')]))
  assert.deepEqual(moreOutingRequest(history).seen, ['uuid-a'])
  assert.equal(moreOutingRequest(history).wish, 'Pizza')
  assert.equal(history.pages.length, 1)
})

test('session history restores the selected page, and missing storage does not prevent a search', () => {
  const items = new Map()
  const storage = {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: key => items.delete(key),
  }
  const first = addOutingPage(null, criteria(), results([restaurant('first')]))
  const second = addOutingPage(first, null, results([restaurant('second')]))
  const history = moveOutingPage(second, -1)
  saveOutingHistory('account-a', history, storage)
  assert.deepEqual(readOutingHistory('account-a', storage), history)
  assert.equal(readOutingHistory('account-b', storage), null)
  saveOutingHistory('account-a', null, storage)
  assert.equal(readOutingHistory('account-a', storage), null)
  assert.doesNotThrow(() => saveOutingHistory('account-a', history, {}))
  assert.equal(readOutingHistory('account-a', { getItem: () => 'invalid JSON' }), null)
})
