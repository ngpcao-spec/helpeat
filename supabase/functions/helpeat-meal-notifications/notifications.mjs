import { nextMeal } from '../../../public/time.mjs'

const pagesOrigin = 'https://ngpcao-spec.github.io'
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const methods = ['status', 'later', 'denied', 'enable', 'renew', 'disable', 'detach', 'test']
const headers = {
  'Access-Control-Allow-Origin': pagesOrigin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Cache-Control': 'no-store',
  Vary: 'Origin',
}
const messages = {
  vi: {
    breakfast: 'Chào buổi sáng! Hôm nay bạn muốn ăn gì?',
    lunch: 'Trưa nay ăn gì? Khám phá những món ngon dành cho bạn.',
    dinner: 'Tối nay ăn gì? Helpeat có vài gợi ý cho bạn.',
    test: 'Đã nhận thông báo thử của Helpeat.',
  },
  fr: {
    breakfast: "Bonjour ! Qu'est-ce qu'on mange ce matin ?",
    lunch: 'Une idée pour ton déjeuner ? Découvre les suggestions Helpeat.',
    dinner: "Qu'est-ce qu'on mange ce soir ? Helpeat a quelques idées pour toi.",
    test: 'La notification de test Helpeat est arrivée.',
  },
}
const reply = (body, status = 200) => Response.json(body, { status, headers })

function pushEndpoint(value) {
  if (typeof value !== 'string' || value.length > 1500 || value !== value.trim()) return null
  const domains = ['fcm.googleapis.com', 'android.googleapis.com', 'push.services.mozilla.com',
    'notify.windows.com', 'push.apple.com']
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.port && !url.username && !url.password && !url.hash
      && url.pathname !== '/' && domains.some(host => url.hostname === host || url.hostname.endsWith('.' + host))
      ? url.href : null
  } catch {
    return null
  }
}

export function validatedSubscription(value) {
  const endpoint = pushEndpoint(value?.endpoint)
  const { p256dh, auth } = value?.keys ?? {}
  if (!endpoint || typeof p256dh !== 'string' || !/^B[\w-]{86}=?$/.test(p256dh)
      || typeof auth !== 'string' || !/^[\w-]{22}(?:==)?$/.test(auth)) return null
  return { endpoint, p256dh, auth }
}

async function authorizedTick(headers, secret, now) {
  const time = headers.get('x-helpeat-push-time') ?? ''
  const signature = headers.get('x-helpeat-push-signature') ?? ''
  const age = Math.floor(+now / 1000) - Number(time)
  if (!secret || !/^\d{10}$/.test(time) || !/^[0-9a-f]{64}$/.test(signature) || age < -15 || age > 90) return null
  const text = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  const bytes = Uint8Array.from(signature.match(/../g), pair => parseInt(pair, 16))
  const signed = await crypto.subtle.verify('HMAC', key, bytes, text.encode('helpeat-meal-notifications:' + time))
  return signed ? Number(time) : null
}

async function readBody(request) {
  const reader = request.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(text + decoder.decode())
      size += value.byteLength
      if (size > 4096) {
        await reader.cancel()
        return null
      }
      text += decoder.decode(value, { stream: true })
    }
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

export function createHandler(env, sendNotification, network = fetch, clock = () => new Date()) {
  const endpoint = env('SUPABASE_URL')
  const anon = env('SUPABASE_ANON_KEY')
  const service = env('SUPABASE_SERVICE_ROLE_KEY')
  const vapidDetails = {
    subject: env('HELPEAT_PUSH_VAPID_SUBJECT'),
    publicKey: env('HELPEAT_PUSH_VAPID_PUBLIC_KEY'),
    privateKey: env('HELPEAT_PUSH_VAPID_PRIVATE_KEY'),
  }
  const configured = Object.values(vapidDetails).every(Boolean)
  const cronToken = env('HELPEAT_PUSH_CRON_TOKEN')
  const supabase = (path, key, auth, body) => network(endpoint + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { apikey: key, authorization: auth, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error', signal: AbortSignal.timeout(8000),
  })
  async function rpc(name, body, auth) {
    const response = await supabase('/rest/v1/rpc/helpeat_' + name, auth ? anon : service, auth || 'Bearer ' + service, body)
    if (!response.ok) throw new Error('database')
    return response.status === 204 ? null : response.json()
  }

  async function deliver(id, record, isTest = false) {
    const target = isTest ? nextMeal(clock()) : record
    const translation = messages[record.locale] ?? messages.vi
    const payload = { date: target.date, meal: target.meal, body: translation[isTest ? 'test' : target.meal], test: isTest }
    const subscription = validatedSubscription({ endpoint: record.endpoint, keys: record })
    let status = 'failed'
    let errorCode = null
    if (subscription) {
      try {
        await sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: record.p256dh, auth: record.auth } },
          JSON.stringify(payload), { vapidDetails, TTL: isTest ? 120 : 600, timeout: 4000, urgency: 'normal' })
        status = 'accepted'
      } catch (error) {
        errorCode = Number.isInteger(error?.statusCode) ? error.statusCode : null
        status = [404, 410].includes(errorCode) ? 'expired' : errorCode ? 'failed' : 'uncertain'
      }
    }
    await rpc('push_finish', {
      p_delivery: id, p_subscription: record.subscriptionId, p_revision: record.revision, p_status: status, p_error: errorCode,
    })
    return status
  }

  async function tick(time) {
    const claimed = await rpc('push_claim_tick', { p_tick: time })
    let accepted = 0
    let failures = 0
    for (let offset = 0; offset < claimed.length; offset += 10) {
      const group = await Promise.allSettled(claimed.slice(offset, offset + 10).map(async ({ id }) => {
        const record = await rpc('push_pending', { p_delivery: id })
        if (record) return deliver(id, record)
        await rpc('push_finish', { p_delivery: id, p_subscription: null, p_revision: null, p_status: 'skipped', p_error: null })
        return 'skipped'
      }))
      accepted += group.filter(result => result.value === 'accepted').length
      failures += group.filter(result => result.status === 'rejected' || !['skipped', 'accepted'].includes(result.value)).length
    }
    return reply({ claimed: claimed.length, accepted, failures })
  }

  return async request => {
    if (request.headers.has('origin') && request.headers.get('origin') !== pagesOrigin) return reply({ error: 'forbidden' }, 403)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST') return reply({ error: 'invalid' }, 405)
    const auth = request.headers.get('authorization')
    const body = await readBody(request)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ error: 'invalid' }, 400)
    try {
      const time = body.action === 'tick' ? await authorizedTick(request.headers, cronToken, clock()) : null
      if (body.action === 'tick' && !time) return reply({ error: 'forbidden' }, 403)
      if (!time && !auth?.startsWith('Bearer ')) return reply({ error: 'signInRequired' }, 401)
      if (!endpoint || !anon || !service || !configured) return reply({ error: 'notifyUnavailable' }, 503)
      if (time) return await tick(time)
      if (!methods.includes(body.action) || typeof body.installation !== 'string' || !uuid.test(body.installation)) {
        return reply({ error: 'invalid' }, 400)
      }
      const user = await supabase('/auth/v1/user', anon, auth)
      if (!user.ok) return reply({ error: 'signInRequired' }, 401)
      const account = await user.json()
      if (!uuid.test(account.id) || account.is_anonymous || await rpc('google_user', {}, auth) !== account.id) {
        return reply({ error: 'signInRequired' }, 401)
      }
      const subscription = validatedSubscription(body.subscription)
      if (['enable', 'renew'].includes(body.action) && !subscription) return reply({ error: 'invalid' }, 400)
      const result = await rpc('push_device', {
        p_user: account.id, p_installation: body.installation, p_action: body.action,
        p_subscription: subscription, p_endpoint: pushEndpoint(body.endpoint),
      })
      if (body.action === 'test') {
        if (result.error) return reply({ error: result.error }, result.error === 'rateLimit' ? 429 : 403)
        const outcome = await deliver(null, result, true)
        return outcome === 'accepted' ? reply({ ok: true }) : reply({ error: 'notifySendFailed' }, 502)
      }
      return reply({ ...result, publicKey: vapidDetails.publicKey })
    } catch {
      // Push endpoints, credentials and provider responses stay out of logs.
      return reply({ error: 'notifyUnavailable' }, 503)
    }
  }
}
