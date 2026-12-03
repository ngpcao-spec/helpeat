const origin = 'https://ngpcao-spec.github.io'
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Cache-Control': 'no-store',
  Vary: 'Origin',
}
const reply = (error, status) => Response.json({ error }, { status, headers })

export function journalPhotoHandler(env, readBody, validImages, analyze, network = fetch) {
  return async request => {
    if (request.headers.has('origin') && request.headers.get('origin') !== origin) return reply('origin', 403)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST') return reply('method', 405)
    const auth = request.headers.get('authorization')
    if (!auth?.startsWith('Bearer ')) return reply('signInRequired', 401)

    const base = env('SUPABASE_URL')
    const anon = env('SUPABASE_ANON_KEY')
    const service = env('SUPABASE_SERVICE_ROLE_KEY')
    if (!base || !anon || !service || !env('OPENAI_API_KEY') || env('HELPEAT_JOURNAL_PHOTO_ENABLED') !== 'true') {
      return reply('photoUnavailable', 503)
    }
    const rpc = (name, key, authorization, body) => network(base + '/rest/v1/rpc/' + name, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { apikey: key, Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    try {
      const identity = await rpc('helpeat_google_user', anon, auth, {})
      if (identity.status === 401 || identity.status === 403) return reply('signInRequired', 401)
      if (!identity.ok) return reply('photoUnavailable', 503)
      const actor = await identity.json()
      if (typeof actor !== 'string' || !uuid.test(actor)) return reply('signInRequired', 401)

      const body = await readBody(request)
      if (!validImages(body?.images)) return reply('invalid', 400)
      const allowance = await rpc('helpeat_reserve_journal_photo', service, 'Bearer ' + service, { p_actor: actor })
      if (!allowance.ok) return reply('photoUnavailable', 503)
      if (await allowance.json() !== true) return reply('rateLimit', 429)

      const result = await analyze({ action: 'photo', language: body.language, images: body.images })
      return new Response(result.body, { status: result.status, headers: { ...headers, 'Content-Type': 'application/json' } })
    } catch {
      return reply('photoUnavailable', 503)
    }
  }
}
