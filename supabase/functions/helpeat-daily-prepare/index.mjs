import { mealServiceTime } from '../../../public/time.mjs'
import { buildPreselection, buildPreselectionWindows } from '../helpeat-daily/preparation.mjs'

const headers = { 'Cache-Control': 'no-store' }
const reply = (body, status = 200) => Response.json(body, { status, headers })

async function authorizedTick(request, secret, now) {
  const time = request.headers.get('x-helpeat-prepare-time') ?? ''
  const signature = request.headers.get('x-helpeat-prepare-signature') ?? ''
  const age = Math.floor(+now / 1000) - Number(time)
  if (!secret || !/^\d{10}$/.test(time) || !/^[0-9a-f]{64}$/.test(signature) || age < -15 || age > 90) return null
  const text = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  const bytes = Uint8Array.from(signature.match(/../g), pair => parseInt(pair, 16))
  const valid = await crypto.subtle.verify('HMAC', key, bytes, text.encode('helpeat-daily-prepare:' + time))
  return valid ? Number(time) : null
}

export function createPreparer(env, network = fetch, clock = () => new Date()) {
  return async request => {
    if (request.method !== 'POST') return reply({ error: 'method' }, 405)
    const tick = await authorizedTick(request, env('HELPEAT_PUSH_CRON_TOKEN'), clock())
    if (tick === null) return reply({ error: 'unauthorized' }, 401)
    const root = env('SUPABASE_URL'), key = env('SUPABASE_SERVICE_ROLE_KEY')
    if (!root || !key) return reply({ error: 'configuration' }, 503)
    async function rpc(name, body) {
      const response = await network(root + '/rest/v1/rpc/' + name, {
        method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15_000),
      })
      if (!response.ok) throw Error('database')
      return response.json()
    }
    try {
      const { jobs = [], catalog, catalogueDigest } = await rpc('helpeat_daily_prep_claim', { p_tick: tick })
      let prepared = 0
      // Limit concurrent writes while sharing one authoritative catalogue across the batch.
      for (let index = 0; index < jobs.length; index += 8) {
        const results = await Promise.allSettled(jobs.slice(index, index + 8).map(async job => {
          if (!catalog || !job.settings || !Array.isArray(job.meals)) return false
          const target = { date: job.date, meal: job.meal }
          const input = {
            target, catalog, today: job.today, meals: job.meals, habits: job.habits,
            zone: job.location.zone, coordinates: job.location.coordinates, locale: job.locale,
            serviceTime: mealServiceTime(target, new Date(job.scheduledAt)),
          }
          const context = job.expiresAt
            ? await buildPreselectionWindows(input, job.settings, catalogueDigest, job.historyDigest, job.scheduledAt, job.expiresAt)
            : await buildPreselection(input, job.settings, catalogueDigest, job.historyDigest)
          return context && await rpc('helpeat_daily_prep_save', { p_id: job.id, p_prepared: context })
        }))
        prepared += results.filter(result => result.status === 'fulfilled' && result.value).length
      }
      return reply({ claimed: jobs.length, prepared })
    } catch {
      return reply({ error: 'preparation_failed' }, 503)
    }
  }
}

if (typeof Deno !== 'undefined') Deno.serve(createPreparer(key => Deno.env.get(key)))
