import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { createRealApi } from '../../public/supabase.mjs'
import { vietnamTime } from '../../public/time.mjs'

const dir = process.env.HELPEAT_ISOLATED_STACK
const status = JSON.parse(await readFile(join(dir, 'status.json'), 'utf8'))
assert.equal(status.API_URL, 'http://127.0.0.1:54321')
const key = status.PUBLISHABLE_KEY
assert.match(key, /^sb_publishable_[\w-]+$/)
const client = key => createClient(status.API_URL, key, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const ok = result => {
  if (result.error) throw new Error(result.error.code ?? result.error.message)
  return result.data
}
async function session(identity) {
  const db = client(key)
  const { user } = ok(await db.auth.signInWithPassword(identity))
  const journal = createRealApi({ url: status.API_URL, key }, status.API_URL, db)
  assert.equal((await journal.api('session')).account.id, user.id)
  return { db, journal, id: user.id }
}
const marker = process.env.JOURNAL_MARKER
assert.match(marker, /^Repas iOS [0-9]+-[0-9]+$/)
if (process.argv[2] === 'prepare') {
  const admin = client(status.SECRET_KEY || status.SERVICE_ROLE_KEY)
  for (const account of ['a', 'b']) {
    const credentials = { email: 'journal-' + account + '@example.test', password: randomBytes(24).toString('hex') }
    ok(await admin.auth.admin.createUser({ ...credentials, email_confirm: true }))
    const { journal } = await session(credentials)
    await journal.api('preferences', 'PUT', { locale: 'fr', zone: 'Da Nang',
      times: { breakfast: '06:00', lunch: '10:00', dinner: '16:30' } })
    assert.deepEqual((await journal.api('journal')).entries, [])
    if (account === 'b') await journal.api('meal', 'PUT', { date: vietnamTime().date,
      meal: 'lunch', status: 'confirmed', dishes: [{ name: 'Temoin B' }] })
    await writeFile(join(dir, account + '.json'), JSON.stringify(credentials), { mode: 0o600 })
  }
} else if (process.argv[2] === 'verify') {
  const login = async account => session(JSON.parse(await readFile(join(dir, account + '.json'), 'utf8')))
  const a = await login('a')
  const b = await login('b')
  assert.notEqual(a.id, b.id)
  const meal = ok(await a.db.from('helpeat_meals').select('id,user_id,meal_date,meal_slot,status').single())
  assert.equal(meal.user_id, a.id)
  assert.equal(meal.status, 'confirmed')
  const items = user => user.db.from('helpeat_meal_items').select('name').eq('meal_id', meal.id)
  assert.deepEqual(ok(await items(a)), [{ name: marker }])
  assert.deepEqual((await a.journal.api('journal')).entries, [
    { date: meal.meal_date, meal: meal.meal_slot, status: 'confirmed', dishes: [{ name: marker }] },
  ])
  assert.deepEqual(ok(await b.db.from('helpeat_meals').select('id').eq('id', meal.id)), [])
  assert.deepEqual(ok(await items(b)), [])
  assert.deepEqual((await b.journal.api('journal')).entries.map(entry => entry.dishes), [[{ name: 'Temoin B' }]])
  console.log(`Verified through authenticated PostgREST: ${marker}, ${meal.meal_date}, ${meal.meal_slot}. B sees its control and no rows for A's meal ID.`)
} else {
  throw new Error('Specify prepare or verify')
}
