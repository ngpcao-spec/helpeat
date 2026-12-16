import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultOutingVisit, outingDateLabel, outingVisit, outingVisitLabel } from '../public/outing-time.mjs'

test('uses Vietnamese dates and defaults to tomorrow at lunch from 21:30', () => {
  const date = '2026-12-31'
  assert.deepEqual(defaultOutingVisit(new Date('2026-12-31T14:29:59Z')), { date, moment: 'now', time: '' })
  for (const instant of ['2026-12-31T14:30:00Z', '2026-12-31T16:59:59Z']) {
    assert.deepEqual(defaultOutingVisit(new Date(instant)), { date: '2027-01-01', moment: 'lunch', time: '' })
  }
  assert.deepEqual(defaultOutingVisit(new Date('2026-12-31T17:00:00Z')), { date: '2027-01-01', moment: 'breakfast', time: '' })
})

test('the displayed slot can be transmitted unchanged at all meal times', () => {
  const now = new Date('2026-12-10T15:23:27Z')
  const date = '2026-12-11'
  assert.equal(outingDateLabel(date, 'vi-VN'), '11/12/2026')
  assert.equal(outingDateLabel(date, 'fr-FR'), '11/12/2026')
  for (const [moment, time] of [['breakfast', '07:00'], ['lunch', '12:00'], ['dinner', '19:00'], ['custom', '15:47']]) {
    const visitDateTime = `${date}T${time}`
    assert.deepEqual(outingVisit({ date, moment, time }, now), { date, time, visitDateTime })
    assert.match(outingVisitLabel(visitDateTime, 'vi'), new RegExp(time))
    assert.match(outingVisitLabel(visitDateTime, 'fr'), new RegExp(time))
  }
  assert.deepEqual(outingVisit({ date, moment: 'now' }, now), { date: '2026-12-10', time: '22:23', visitDateTime: '2026-12-10T22:23' })
  for (const [invalid, time] of [['2026-12-10', '19:00'], ['2026-02-30', '19:00'], [date, '24:00'], [date, '']]) {
    assert.equal(outingVisit({ date: invalid, moment: 'custom', time }, now), null)
  }
})
