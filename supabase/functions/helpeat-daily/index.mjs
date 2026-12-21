import { mealServiceTime, nextMeal, notificationMeal, restaurantHoursAt, vietnamTime } from '../../../public/time.mjs'
import { dailyRecommendationLimit, dailyRecommendationVersion } from '../../../public/catalog.mjs'
import { compactProviderRequest, resolveCompactRecommendations } from './compact-request.mjs'
import { dailyCacheKey, dailyPreparationVersion, serviceMinute } from './preparation.mjs'
import { checkedRecommendations, prepareRecommendationContext, providerRequest, usageMetrics } from './recommendation.mjs'

const origin = 'https://ngpcao-spec.github.io'
const providerUrl = 'https://api.openai.com/v1/responses'
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const dateBefore = (date, days) => new Date(Date.parse(date) - days * 86400000).toISOString().slice(0, 10)
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Cache-Control': 'no-store',
  Vary: 'Origin',
}
const reply = (body, status = 200) => Response.json(body, { status, headers })

async function requestBody(request) {
  if (!request.body || Number(request.headers.get('content-length')) > 2048) return null
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let body = ''
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(body + decoder.decode())
      size += value.length
      if (size > 2048) {
        await reader.cancel()
        return null
      }
      body += decoder.decode(value, { stream: true })
    }
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

function validCoordinates(value) {
  return Number.isFinite(value?.lat) && Math.abs(value.lat) <= 90
    && Number.isFinite(value.lng) && Math.abs(value.lng) <= 180
    ? { lat: Math.round(value.lat * 1000) / 1000, lng: Math.round(value.lng * 1000) / 1000 } : null
}

export function createHandler(env, network = fetch, clock = () => new Date(),
  wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  let catalogueCache
  let versionedCatalogueAvailable = true
  return async function handle(request) {
    const startedAt = performance.now()
    const ms = from => Math.round((performance.now() - from) * 1000) / 1000
    const timings = { authMs: 0, catalogueMs: 0, historyMs: 0, habitsMs: 0, selectionMs: 0,
      preparedLookupMs: 0, preparedValidationMs: 0, reservationMs: 0, aiMs: 0, saveMs: 0, preparedUsed: false }
    const measure = async (field, action) => {
      const start = performance.now()
      try { return await action() } finally { timings[field] += ms(start) }
    }
    if (request.headers.has('origin') && request.headers.get('origin') !== origin) return reply({ error: 'origin' }, 403)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST') return reply({ error: 'method' }, 405)
    const auth = request.headers.get('authorization')
    if (!auth?.startsWith('Bearer ')) return reply({ error: 'unauthorized' }, 401)
    const body = await requestBody(request)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ error: 'invalid' }, 400)
    const familyMode = Object.hasOwn(body, 'familySelection')
    const generation = body.familySelection?.generation
    if (familyMode && (!Number.isSafeInteger(generation) || generation < 0)) return reply({ error: 'invalid' }, 400)
    const zone = typeof body.zone === 'string' ? body.zone.trim().slice(0, 150) : ''
    const coordinates = validCoordinates(body.coordinates)
    const locale = body.locale === 'fr' ? 'fr' : 'vi'
    const current = clock()
    let target = nextMeal(current)
    const today = vietnamTime(current).date
    const base = env('SUPABASE_URL')
    const anon = env('SUPABASE_ANON_KEY')
    const service = env('SUPABASE_SERVICE_ROLE_KEY')
    if (!base || !anon || !service) return reply({ state: 'fallback' })

    let supabaseRequests = 0, providerCalls = 0, candidateCount = 0, inputBytes = 0, usage = null
    const resultReply = result => reply(familyMode ? { ...result, metrics: {
      candidateCount, providerCalls, inputBytes, usage, supabaseRequests, elapsedMs: ms(startedAt),
    } } : result)
    const supabase = async (path, key, bearer, data) => {
      supabaseRequests++
      return network(base + path, {
        method: data === undefined ? 'GET' : 'POST',
        headers: { apikey: key, Authorization: bearer, 'Content-Type': 'application/json' },
        body: data === undefined ? undefined : JSON.stringify(data),
        redirect: 'error', signal: AbortSignal.timeout(8000),
      })
    }
    const rpc = async (name, data, admin = false) => {
      const response = await supabase('/rest/v1/rpc/' + name, admin ? service : anon, admin ? 'Bearer ' + service : auth, data)
      if (!response.ok) throw new Error('database')
      return response.status === 204 ? null : response.json()
    }
    let catalogueRevision
    const readCatalogue = async () => {
      const known = catalogueCache
      if (versionedCatalogueAvailable) {
        const response = await supabase('/rest/v1/rpc/helpeat_catalog_state', anon, auth, { p_revision: known?.revision ?? null })
        if (response.ok) {
          const state = await response.json()
          if (state?.catalog?.source === 'HOME Reviews') {
            catalogueRevision = state.revision
            catalogueCache = state.revision ? state : undefined
            return state.catalog
          }
          if (known && state?.revision === known.revision) {
            catalogueRevision = known.revision
            return known.catalog
          }
        } else if (response.status === 404) {
          versionedCatalogueAvailable = false
        }
      }
      return rpc('helpeat_catalog', {})
    }

    try {
      const [account, googleUser] = await measure('authMs', () => Promise.all([
        supabase('/auth/v1/user', anon, auth).then(identity => identity.ok ? identity.json() : null),
        rpc('helpeat_google_user', {}).catch(() => null),
      ]))
      if (!uuid.test(account?.id) || account.is_anonymous || googleUser !== account.id) {
        return reply({ error: 'unauthorized' }, 401)
      }
      if (body.recommendationVersion !== dailyRecommendationVersion || !zone && !coordinates) return reply({ state: 'fallback' })
      if (body.date !== target.date || body.meal !== target.meal) {
        if (body.notification !== true) return reply({ state: 'fallback' })
        const timeQuery = new URLSearchParams({ select: 'breakfast,lunch,dinner', user_id: 'eq.' + account.id, limit: '1' })
        const response = await supabase('/rest/v1/helpeat_notification_settings?' + timeQuery, anon, auth)
        if (!response.ok) return reply({ state: 'fallback' })
        const [times] = await response.json()
        target = times && notificationMeal({ date: body.date, meal: body.meal }, times, current)
        if (!target) return reply({ state: 'fallback' })
      }
      const key = env('OPENAI_API_KEY')?.trim()
      if (!key) return resultReply({ state: 'fallback' })
      const serviceTime = mealServiceTime(target, current)
      const refresh = !familyMode && uuid.test(body.refreshFrom) ? body.refreshFrom : null
      const [settings, savedPreparation, familyState] = await Promise.all([
        rpc('helpeat_daily_ai_config', { p_user: account.id }, true),
        measure('preparedLookupMs', () => rpc('helpeat_daily_prepared', {
          p_user: account.id, p_date: target.date, p_meal: target.meal, p_location: { zone, coordinates },
          p_locale: locale, p_minute: serviceMinute(serviceTime.time), p_version: dailyPreparationVersion,
          p_refresh: Boolean(refresh) || (familyMode && generation > 0),
        }, true)).catch(() => null),
        familyMode ? rpc('helpeat_daily_refresh_state', { p_date: target.date, p_slot: target.meal, p_summary: true }) : null,
      ])
      if (!settings || (familyMode && (familyState?.generation !== generation || familyState.status === 'ready'
        || !Array.isArray(familyState.excludedFamilies)))) return resultReply({ state: 'fallback' })
      timings.catalogueMs += savedPreparation?.catalogueMs ?? 0
      timings.historyMs += savedPreparation?.historyMs ?? 0
      timings.preparedValidationMs += savedPreparation?.validationMs ?? 0
      const prepared = savedPreparation?.prepared
      const checkedMinute = serviceMinute(mealServiceTime(target, clock()).time)
      const compatible = !familyMode && !refresh && prepared?.model === settings.model && prepared.effort === settings.effort
        && prepared.validFrom <= checkedMinute && checkedMinute < prepared.validUntil
      let warm = compatible && savedPreparation.locationMatches !== false
      let context, restaurantIdsByDish, restaurantHoursByDish, contextHash, familyByDish
      const readSelection = async () => {
        const query = new URLSearchParams({
          select: 'meal_date,meal_slot,status,helpeat_meal_items(position,name)',
          user_id: 'eq.' + account.id, status: 'eq.confirmed', order: 'meal_date.desc,meal_slot.asc',
        })
        query.append('meal_date', 'gte.' + dateBefore(today, 179))
        query.append('meal_date', 'lte.' + today)
        const [catalog, habits, meals] = await Promise.all([
          savedPreparation?.catalog ?? measure('catalogueMs', readCatalogue),
          measure('habitsMs', () => rpc('helpeat_habits', {})),
          savedPreparation?.meals ?? measure('historyMs', async () => {
            const response = await supabase('/rest/v1/helpeat_meals?' + query, anon, auth)
            if (!response.ok) throw Error('history')
            return response.json()
          }),
        ])
        return measure('selectionMs', async () => {
          const input = { catalog, habits, meals, target, today, zone, coordinates, locale,
            serviceTime: mealServiceTime(target, clock()) }
          const selection = prepareRecommendationContext(familyMode
            ? { ...input, excludedFamilies: familyState.excludedFamilies,
                previousConfirmedMeal: familyState.previousMeal } : input)
          if (!selection.context.candidates.length) return { ...selection, contextHash: null }
          if (familyMode) {
            // The persisted round has a single provider budget, even if catalogue, locale or GPS change.
            const contextHash = await dailyCacheKey({ familySelection: 1, target, generation }, [], '')
            if (generation > 0) return { ...selection, contextHash }
            const original = prepareRecommendationContext(input)
            const earlier = prepareRecommendationContext({ ...input, includeNonMain: true })
            return { ...selection, contextHash,
              originalHash: await dailyCacheKey(original.context, original.restaurantIdsByDish, settings.effort),
              earlierHash: await dailyCacheKey(earlier.context, earlier.restaurantIdsByDish, settings.effort),
            }
          }
          const contextHash = await dailyCacheKey(selection.context, selection.restaurantIdsByDish, settings.effort)
          // A stored result for the previous candidate list can survive the meal filter.
          const legacy = prepareRecommendationContext({ ...input, includeNonMain: true })
          const legacyHash = await dailyCacheKey(legacy.context, legacy.restaurantIdsByDish, settings.effort)
          return { ...selection, contextHash, legacyHash: legacyHash === contextHash ? null : legacyHash }
        })
      }
      let live
      if (!warm) {
        live = await readSelection()
        // Nearby GPS readings only reuse a preparation if selection and the complete IA input agree.
        warm = compatible && live.contextHash === prepared.hash
      }
      if (warm) {
        if (/^\d+:[a-f0-9]{32}$/.test(prepared.catalogueDigest)) catalogueRevision = prepared.catalogueDigest
        context = { candidates: prepared.candidates }
        restaurantIdsByDish = new Map(prepared.restaurantIds)
        restaurantHoursByDish = new Map(prepared.restaurantHours)
        contextHash = prepared.hash
      } else {
        ;({ context, restaurantIdsByDish, restaurantHoursByDish, contextHash, familyByDish } = live)
      }
      candidateCount = context.candidates.length
      if (!contextHash) return resultReply({ state: 'exhausted' })
      const eligibleRecommendations = recommendations => {
        const serviceTime = mealServiceTime(target, clock())
        if (!Array.isArray(recommendations)) return []
        const seen = new Set()
        return recommendations.filter(pick => {
          const id = restaurantIdsByDish.get(pick?.dish_id)?.[0]
          const family = familyMode ? familyByDish.get(pick?.dish_id) : pick?.dish_id
          if (!id || pick.restaurant_id !== id || typeof pick.reason !== 'string' || !pick.reason.trim()
            || !family || seen.has(family) || (familyMode && familyState.excludedFamilies.includes(family))
            || restaurantHoursAt(restaurantHoursByDish.get(pick.dish_id), serviceTime) === 'closed') return false
          seen.add(family)
          return true
        }).slice(0, dailyRecommendationLimit)
      }
      const savedReply = run => {
        const recommendations = eligibleRecommendations(run.result)
        return recommendations.length ? resultReply({ state: 'ai', id: run.id, recommendations, catalogueRevision }) : null
      }
      const readExisting = (hash, alternative) => rpc('helpeat_daily_ai_read', {
        p_user: account.id, p_hash: hash, p_alternative: alternative ?? null,
      }, true).catch(() => null)
      const awaitGeneration = async hash => {
        for (const delay of [1000, 2000, 3000, 4000, 5000, 5000]) {
          if (request.signal.aborted) break
          await wait(delay)
          const run = await readExisting(hash)
          if (run?.state === 'success') return savedReply(run) ?? resultReply({ state: 'fallback' })
          if (run?.state === 'failed') return resultReply({ state: 'fallback' })
        }
        return resultReply({ state: 'pending' })
      }
      if (familyMode) {
        const currentRun = await readExisting(contextHash)
        if (currentRun?.state === 'success') return savedReply(currentRun) ?? resultReply({ state: 'fallback' })
        if (currentRun?.state === 'failed') return resultReply({ state: 'fallback' })
        if (currentRun?.state === 'pending') return awaitGeneration(contextHash)
        if (currentRun?.state !== 'missing') return resultReply({ state: 'fallback' })
        if (generation === 0 && live.originalHash) {
          const earlier = await readExisting(live.originalHash, live.earlierHash)
          if (earlier?.state === 'success') return savedReply(earlier) ?? resultReply({ state: 'fallback' })
          if (earlier?.state === 'pending') return awaitGeneration(earlier.alternative ? live.earlierHash : live.originalHash)
          if (earlier?.state !== 'missing') return resultReply({ state: 'fallback' })
        }
      }
      const cached = live?.legacyHash
        ? await (refresh ? readExisting(live.legacyHash) : readExisting(contextHash, live.legacyHash)) : null
      if (!refresh && cached?.state === 'success') {
        const saved = savedReply(cached)
        if (saved) return saved
      }
      if (!refresh && cached?.state === 'pending') return awaitGeneration(cached.alternative ? live.legacyHash : contextHash)
      const legacyExcluded = refresh && cached?.id === refresh && Array.isArray(cached.result)
        ? cached.result.map(pick => pick.dish_id) : []
      if (legacyExcluded.length && context.candidates.every(pick => legacyExcluded.includes(pick.dish_id))) {
        return reply({ state: 'exhausted' })
      }
      if (familyMode && !await rpc('helpeat_daily_refresh_claim', {
        p_user: account.id, p_date: target.date, p_slot: target.meal, p_generation: generation,
      }, true)) {
        const run = await readExisting(contextHash)
        if (run?.state === 'success') return savedReply(run) ?? resultReply({ state: 'fallback' })
        if (run?.state === 'failed') return resultReply({ state: 'fallback' })
        if (run?.state === 'pending') return awaitGeneration(contextHash)
        return resultReply({ state: 'pending' })
      }
      const reservation = await measure('reservationMs', () => rpc('helpeat_daily_ai_reserve_for_format', {
        p_user: account.id, p_hash: contextHash, p_refresh: refresh,
        p_meal: target.meal, p_model: settings.model, p_effort: settings.effort, p_candidates: context.candidates.length,
      }, true))
      if (reservation.state === 'success') return savedReply(reservation) ?? resultReply({ state: 'fallback' })
      if (reservation.state === 'exhausted') return resultReply({ state: 'exhausted' })
      if (reservation.state === 'pending') return awaitGeneration(contextHash)
      if (reservation.state === 'busy') return resultReply({ state: familyMode ? 'fallback' : 'pending' })
      if (reservation.state !== 'reserved') return resultReply({ state: 'fallback' })

      const excluded = new Set([...reservation.excluded, ...legacyExcluded])
      const started = performance.now()
      let recommendations = null
      let errorCode = 'invalid_request_context'
      try {
        const reuse = warm && reservation.format_version === 'compact_v1' && !excluded.size
        if (warm && !reuse) {
          live ??= await readSelection()
          if (live.contextHash !== contextHash) throw Error('prepared_reservation_mismatch')
          ;({ context, restaurantIdsByDish, restaurantHoursByDish } = live)
        }
        timings.preparedUsed = reuse
        const available = { ...context, candidates: context.candidates.filter(dish => !excluded.has(dish.dish_id)) }
        const compact = reuse ? { ...prepared.compact, dishIds: new Map(prepared.compact.dishIds) }
          : reservation.format_version === 'compact_v1'
            ? await measure('selectionMs', () => compactProviderRequest(available, restaurantIdsByDish, settings)) : null
        const providerBody = compact?.body ?? providerRequest(available, settings)
        candidateCount = available.candidates.length
        inputBytes = new TextEncoder().encode(providerBody.input).length
        errorCode = 'provider_unavailable'
        const { upstream, answer } = await measure('aiMs', async () => {
          providerCalls++
          const upstream = await network(providerUrl, {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(95000),
            headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
            body: JSON.stringify(providerBody),
          })
          return { upstream, answer: upstream.ok ? await upstream.json() : null }
        })
        if (upstream.ok) {
          usage = usageMetrics(answer, settings.model)
          const output = answer.output?.flatMap(item => item.content ?? []).find(item => item.type === 'output_text')?.text
          errorCode = 'invalid_response'
          if (answer.status === 'completed' && output) {
            const result = JSON.parse(output)
            recommendations = compact
              ? resolveCompactRecommendations(result, compact, available.candidates)
              : checkedRecommendations(result, available.candidates)
            recommendations = recommendations?.map(pick => ({
              ...pick, restaurant_id: restaurantIdsByDish.get(pick.dish_id)[0],
            })) ?? null
            if (recommendations) {
              const eligible = eligibleRecommendations(recommendations)
              recommendations = eligible.length ? eligible : null
              if (!recommendations) errorCode = 'address_closed_before_response'
            }
          }
        } else {
          errorCode = 'provider_http_' + upstream.status
          await upstream.body?.cancel()
        }
      } catch {
        // The technical log records only the outcome code and usage supplied by the provider.
      }
      const saved = await measure('saveMs', () => rpc('helpeat_daily_ai_finish', {
        p_run: reservation.id, p_result: recommendations, p_usage: usage,
        p_duration: Math.round(performance.now() - started), p_error: recommendations ? null : errorCode,
      }, true))
      if (saved) {
        const metrics = rpc('helpeat_daily_record_timings', {
          p_run: reservation.id, p_timings: { ...timings, totalMs: ms(startedAt) },
        }, true).catch(() => null)
        if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(metrics)
        else await metrics
      }
      return recommendations && saved
        ? resultReply({ state: 'ai', id: reservation.id, recommendations, catalogueRevision })
        : resultReply({ state: 'fallback' })
    } catch {
      return resultReply({ state: 'fallback' })
    }
  }
}

if (typeof Deno !== 'undefined') Deno.serve(createHandler(name => Deno.env.get(name)))
