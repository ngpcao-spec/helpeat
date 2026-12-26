import { createClient } from '@supabase/supabase-js'
import { dailyCandidates, dailyRecommendationLimit, dailyRecommendationVersion, groupCandidates, homeCatalog, inArea, label, normalize, selectDailyRestaurant } from './catalog.mjs'
import { withDailyMapPositions } from './daily-map-positions.mjs'
import { discoveryCandidates, selectDiscoveries } from './discovery.mjs'
import { dailyRefreshContext, dailyRefreshScope } from './daily-refresh.mjs'
import { initialTimes, isDate, mealServiceTime, nextMeal, vietnamTime } from './time.mjs'

const storageKey = 'helpeat-supabase-auth-v1'
const dailyMapEnabled = typeof __HELPEAT_DAILY_MAP__ === 'undefined' || __HELPEAT_DAILY_MAP__
const moveDate = (date, shift) => new Date(Date.parse(date) + shift * 86_400_000).toISOString().slice(0, 10)
const columns = 'meal_date,meal_slot,status,helpeat_meal_items(position,name)'
const publicErrors = new Set(['alreadyConfirmed', 'invalid', 'signInRequired'])

// The simulator and the entire local database share one CI runner.
const readTimeout = typeof __HELPEAT_SIMULATOR_SYNC__ !== 'undefined' && __HELPEAT_SIMULATOR_SYNC__ ? 45_000 : 8000

async function bounded(operation, timeoutMs = readTimeout) {
  const controller = new AbortController()
  let timer
  const timeout = new Promise((_, fail) => {
    timer = setTimeout(() => {
      fail(new Error('serverUnavailable'))
      controller.abort()
    }, timeoutMs)
  })
  try {
    return await Promise.race([operation(controller.signal), timeout])
  } finally {
    clearTimeout(timer)
  }
}

const withSignal = (query, signal) => query.abortSignal?.(signal) ?? query

function unwrap(result) {
  if (!result.error) return result.data
  const { message, code, status } = result.error
  if (publicErrors.has(message)) throw new Error(message)
  if (code === '42501' || status === 401 || status === 403) throw new Error('signInRequired')
  if (status >= 500 || /^PGRST00[0-3]$/.test(code ?? '') || code === '57014') throw new Error('serverUnavailable')
  if (message?.includes('Failed to fetch')) throw new Error('offline')
  throw new Error('unexpected')
}

export function googleClaims(claims) {
  const providers = claims?.app_metadata?.providers
  return Boolean(claims?.sub && !claims.is_anonymous && (claims.app_metadata?.provider === 'google'
    || (Array.isArray(providers) && providers.includes('google'))) && Array.isArray(claims.amr)
    && claims.amr.some(entry => entry.method === 'oauth'))
}

export function journalClaims(claims) {
  if (googleClaims(claims)) return true
  const metadata = claims?.app_metadata
  return Boolean(claims?.sub && !claims.is_anonymous && metadata?.provider === 'apple'
    && (metadata.providers === undefined || (Array.isArray(metadata.providers)
      && metadata.providers.length === 1 && metadata.providers[0] === 'apple'))
    && Array.isArray(claims.amr) && claims.amr.some(entry => entry?.method === 'oauth'))
}

export function googleOptions(base) {
  const redirect = new URL(base)
  redirect.searchParams.set('mode', 'real')
  return { redirectTo: redirect.href, queryParams: { prompt: 'select_account' } }
}

export function googleReturn(href) {
  const url = new URL(href)
  const fragment = new URLSearchParams(url.hash.slice(1))
  const isProviderReturn = parameters => ['code', 'sb', 'error', 'error_code', 'access_token', 'refresh_token']
    .some(key => parameters.has(key))
  const hasCode = url.searchParams.has('code') || fragment.has('code')
  const hasProviderFragment = isProviderReturn(fragment)
  if (!hasProviderFragment && !isProviderReturn(url.searchParams)) return null
  for (const key of ['code', 'sb', 'sb_flow_id', 'error', 'error_code', 'error_description', 'type',
    'access_token', 'refresh_token', 'provider_token', 'provider_refresh_token', 'token_type', 'expires_in', 'expires_at']) {
    url.searchParams.delete(key)
  }
  if (hasProviderFragment) url.hash = ''
  return { href: url.href, hasCode }
}

function mapMeal(row) {
  return {
    date: row.meal_date, meal: row.meal_slot, status: row.status,
    ...(typeof row.photo_url === 'string' ? { photoUrl: row.photo_url } : {}),
    dishes: [...row.helpeat_meal_items].sort((a, b) => a.position - b.position)
      .map(item => ({ name: item.name, ...(item.dish_id ? { id: item.dish_id, restaurantId: item.venue_id } : {}),
        ...(typeof item.photo_url === 'string' ? { photoUrl: item.photo_url } : {}) })),
  }
}

function googleDirections(place) {
  const destination = place.lat != null && place.lng != null
    ? `${place.lat},${place.lng}`
    : [label(place.name), place.address || place.zone].filter(Boolean).join(', ')
  const maps = new URL('https://www.google.com/maps/dir/')
  maps.searchParams.set('api', '1')
  maps.searchParams.set('destination', destination)

  const saved = place.maps ? new URL(place.maps) : null
  if (saved?.origin === maps.origin && saved.pathname.startsWith('/maps/')) {
    const id = saved.searchParams.get('destination_place_id') || saved.searchParams.get('query_place_id')
    if (id) maps.searchParams.set('destination_place_id', id)
  }
  return maps.href
}

export function createRealApi(config, base, client = createClient(config.url, config.key, {
  auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true,
    storageKey: config.appleDevelopment ? 'helpeat-ios-apple-dev-v1'
      : config.outingPilot ? 'helpeat-light-v12-pilot-auth-v1' : storageKey },
  global: { fetch: (input, init) => fetch(input, String(input).endsWith('/rpc/helpeat_record_discovery_views')
    ? { ...init, keepalive: true } : init) },
})) {
  let catalogRequest
  let lastCatalogue
  let versionedCatalogueAvailable = true
  const dailyRequests = new Map()

  async function loadDiscoveries({ date, meal, coordinates }, restaurants, area, suggestions) {
    if (!area.length) return []
    const read = await bounded(signal => withSignal(client.rpc('helpeat_discovery_state', { p_date: date }), signal))
    const discovery = unwrap(read)
    const { today, cooldownDays, history, consumed } = discovery
    let { placements, blockers } = discovery
    const candidates = discoveryCandidates({ restaurants, area, meal, date, coordinates, suggestions, consumed })
    for (let attempt = 0; attempt < 3; attempt++) {
      const selection = selectDiscoveries({ candidates, date, meal, today, cooldownDays, placements, history, blockers })
      const existing = new Set(placements.filter(pick => pick.meal === meal).map(pick => pick.mainDish))
      const fresh = selection.filter(pick => !existing.has(pick.mainDish))
      if (fresh.length) {
        const write = await bounded(signal => withSignal(client.rpc('helpeat_save_discovery_selection', {
          p_date: date, p_slot: meal, p_expected: placements.length,
          p_picks: fresh.map(pick => ({ mainDish: pick.mainDish, dishId: pick.dish.id })),
        }), signal))
        const saved = unwrap(write)
        placements = saved.placements
        blockers = saved.blockers
        if (!saved.accepted) continue
      }
      const dishes = selection.map(({ dish, mainDish }) => ({ ...dish, discovery: mainDish }))
      return dailyMapEnabled ? withDailyMapPositions(dishes, area) : dishes
    }
    throw new Error('serverUnavailable')
  }

  function getDailySelection({ date, meal, zone, coordinates, locale, refreshFrom, notification, familySelection }) {
    if (!client.functions) return null
    const body = { date, meal, zone, coordinates, locale, refreshFrom, recommendationVersion: dailyRecommendationVersion,
      ...(notification ? { notification } : {}), ...(familySelection ? { familySelection } : {}) }
    const key = JSON.stringify(body)
    if (!dailyRequests.has(key)) {
      dailyRequests.set(key, client.functions.invoke('helpeat-daily', { body, timeout: 115000 })
        .catch(() => null).finally(() => dailyRequests.delete(key)))
    }
    return dailyRequests.get(key)
  }

  async function dailyRefreshRpc(action, { date, meal }, params = {}) {
    const result = await bounded(signal => withSignal(client.rpc('helpeat_daily_refresh_' + action,
      { p_date: date, p_slot: meal, ...params }), signal))
    return unwrap(result)
  }

  async function getRefreshedDaily(body, catalogue, initial, response) {
    const click = body.refresh && Number.isSafeInteger(body.generation)
    let round = click ? await dailyRefreshRpc('begin', body, { p_expected: body.generation, p_manual: true })
      : initial ?? await dailyRefreshRpc('state', body)
    const recovering = round.status === 'pending' && round.recoverable && !round.started
    if (round.status === 'new' || recovering) {
      round = await dailyRefreshRpc('begin', body, { p_expected: round.generation, p_manual: false })
    }
    if (round.status === 'ready' && !Array.isArray(round.consumed)) round = await dailyRefreshRpc('state', body)
    let relocated = false
    let scope
    if (!click && round.status === 'ready' && round.scope) {
      scope = await dailyRefreshScope(body)
      if (scope !== round.scope) {
        const context = dailyRefreshContext({ ...catalogue, body, round })
        const { suggestions, discoveries } = context.hydrate(round)
        if (!suggestions.length && !discoveries.length && context.available.length) {
          round = await dailyRefreshRpc('begin', body, { p_expected: round.generation, p_manual: false, p_scope: scope })
          relocated = round.started
        }
      }
    }
    const renderRound = (snapshot, context, metrics) => {
      const { suggestions, discoveries } = context.hydrate(snapshot)
      return { ...response, revision: catalogue.revision, familyRefresh: true, generation: snapshot.generation,
        roundPending: snapshot.status === 'pending', exhausted: snapshot.source === 'exhausted',
        source: snapshot.source ?? (snapshot.status === 'pending' && !suggestions.length && !discoveries.length ? 'pending' : 'fallback'),
        suggestions: dailyMapEnabled ? withDailyMapPositions(suggestions, context.area) : suggestions,
        discoveries: dailyMapEnabled ? withDailyMapPositions(discoveries, context.area) : discoveries,
        ...(metrics ? { refreshMetrics: metrics } : {}) }
    }
    if (!round.started) return renderRound(round, dailyRefreshContext({ ...catalogue, body, round }))

    const preliminary = dailyRefreshContext({ ...catalogue, body, round })
    const [habits, edge] = await Promise.all([
      preliminary.available.length ? Promise.resolve(client.rpc('helpeat_habits')).catch(() => ({})) : {},
      !recovering && !relocated && preliminary.available.length
        ? getDailySelection({ ...body, refreshFrom: null, familySelection: { generation: round.generation } }) : null,
    ])
    let context = habits.data ? dailyRefreshContext({ ...catalogue, body, round, habits: habits.data }) : preliminary
    const result = edge?.error ? null : edge?.data
    if (result?.state === 'pending') return renderRound(round, context, result.metrics)
    if (result?.catalogueRevision && result.catalogueRevision !== catalogue.revision
      && !catalogue.revision?.startsWith(result.catalogueRevision + ':images:')) {
      const current = await getCatalog()
      if (current.status === 'ready') {
        catalogue = current
        context = dailyRefreshContext({ ...catalogue, body, round, habits: habits.data })
      }
    }
    scope ??= await dailyRefreshScope(body)
    let saved
    for (let attempt = 0; attempt < 2; attempt++) {
      const { primary, discoveries, source } = context.select(result)
      saved = await dailyRefreshRpc('finish', body, {
        p_generation: round.generation, p_writer_token: round.writerToken, p_scope: scope,
        p_primary: primary, p_discoveries: discoveries, p_source: source,
      })
      if (saved.accepted || saved.status !== 'pending' || saved.generation !== round.generation || !saved.placements) break
      round = { ...round, placements: saved.placements, blockers: saved.blockers }
      context = dailyRefreshContext({ ...catalogue, body, round, habits: habits.data })
    }
    return renderRound(saved, dailyRefreshContext({ ...catalogue, body, round: { ...round, ...saved } }), result?.metrics)
  }

  async function getCatalog() {
    // Keep the last payload in memory and validate its revision before reusing it.
    catalogRequest ??= (async () => {
      try {
        let data, error, revision
        if (versionedCatalogueAvailable) {
          const response = await bounded(signal => withSignal(client.rpc('helpeat_catalog_state',
            { p_revision: lastCatalogue?.revision ?? null }), signal))
          if (!response.error && Object.hasOwn(response.data ?? {}, 'catalog')) {
            revision = response.data.revision
            if (revision && revision === lastCatalogue?.revision && response.data.catalog === null) {
              return lastCatalogue.result
            }
            data = response.data.catalog
          } else if (!response.error || response.error.code === 'PGRST202') {
            versionedCatalogueAvailable = false
          } else {
            error = response.error
          }
        }
        if (!versionedCatalogueAvailable) {
          ;({ data, error } = await bounded(signal => withSignal(client.rpc('helpeat_catalog'), signal)))
        }
        if (error) return { status: error.code === 'PGRST202' ? 'unconnected' : 'unavailable', restaurants: [] }
        const restaurants = homeCatalog(data).map(place => ({ ...place, maps: googleDirections(place) }))
        const result = { status: 'ready', restaurants, revision }
        lastCatalogue = { result, revision }
        return result
      } catch {
        return { status: 'unavailable', restaurants: [] }
      }
    })().finally(() => { catalogRequest = undefined })
    return catalogRequest
  }

  async function readPreferences(userId, signal) {
    const [profileResult, settingsResult] = await Promise.all([
      withSignal(client.from('helpeat_profiles').select('locale,zone').eq('user_id', userId).maybeSingle(), signal),
      withSignal(client.from('helpeat_notification_settings').select('breakfast,lunch,dinner').eq('user_id', userId).maybeSingle(), signal),
    ])
    const profile = unwrap(profileResult)
    const settings = unwrap(settingsResult)
    const times = settings ? Object.fromEntries(Object.keys(initialTimes).map(meal => [meal, settings[meal].slice(0, 5)])) : initialTimes
    return { locale: profile?.locale || 'vi', zone: profile?.zone || '', times, notify: false }
  }

  async function session(signal, deferPreferences = false) {
    const { session } = unwrap(await client.auth.getSession())
    signal.throwIfAborted()
    const common = {
      real: true, demo: false, preview: false, google: true, photo: false, pushKey: '',
      zones: [], catalog: 'unconnected', upcoming: nextMeal(), today: vietnamTime().date,
    }
    if (!session) return { ...common, account: null }
    const { claims } = unwrap(await client.auth.getClaims())
    signal.throwIfAborted()
    if (!(config.outingPilot ? googleClaims(claims) : journalClaims(claims)) || claims.sub !== session.user.id) {
      unwrap(await client.auth.signOut({ scope: 'local' }))
      return { ...common, account: null, authenticationError: 'signInRequired' }
    }
    if (config.outingPilot) {
      try {
        await api('outing-v12', 'POST', { action: 'access' })
      } catch (error) {
        return { ...common, account: null, authenticationError: error.message }
      }
      return { ...common, account: { id: claims.sub, preferences: { zone: '', locale: 'vi' } } }
    }
    const name = session.user.user_metadata?.full_name || session.user.user_metadata?.name || ''
    const preferences = deferPreferences ? { locale: 'vi', zone: '', times: initialTimes, notify: false }
      : await readPreferences(claims.sub, signal)
    return {
      ...common, journalPhoto: true, account: { id: claims.sub, name, preferences },
      ...(deferPreferences ? { preferencesDeferred: true } : {}),
    }
  }

  async function api(path, method, body = {}) {
    if (path === 'session' || path === 'startup-session') {
      return bounded(signal => session(signal, path === 'startup-session'), 30_000)
    }
    if (path === 'catalog-status') {
      const { status, restaurants } = await getCatalog()
      return { catalog: status, zones: [...new Set(restaurants.map(place => place.zone).filter(Boolean))].sort() }
    }
    if (path === 'journal-catalog') return (body.allowCached && lastCatalogue?.result) || getCatalog()
    if (path === 'catalog-revision') return (await getCatalog()).revision ?? null
    if (path === 'street-food-quality') {
      return unwrap(await bounded(signal => withSignal(client.rpc('helpeat_street_food_quality', {
        p_establishment: body.id, p_language: body.locale,
      }), signal)))
    }
    if (path === 'photo' && method === 'POST') {
      const { data, error } = await client.functions.invoke('helpeat-ai/photo', {
        body: { images: body.images, language: body.language }, timeout: 40_000,
      })
      if (error) {
        const response = await error.context?.json?.().catch(() => null)
        throw new Error(['rateLimit', 'signInRequired', 'invalid'].includes(response?.error)
          ? response.error : 'photoUnavailable')
      }
      if (!Array.isArray(data?.dishes)) throw new Error('photoUnavailable')
      return data
    }
    if (path === 'outing-v12' && method === 'POST') {
      const endpoint = config.outingCatalogueC ? 'restaurant-light-v12-test/public' : 'restaurant-light-v12'
      const { data, error } = await client.functions.invoke(endpoint, {
        body: { ...body, client: 'helpeat' }, timeout: 115000,
      })
      if (!error) return data
      const response = await error.context?.json?.().catch(() => null)
      throw new Error(response?.error ?? 'outingUnavailable')
    }
    if (path === 'push' && method === 'POST') {
      const { data, error } = await client.functions.invoke('helpeat-meal-notifications', { body, timeout: 20000 })
      if (!error) return data
      const failure = await error.context?.json?.().catch(() => null)
      if (['rateLimit', 'signInRequired', 'notifySendFailed'].includes(failure?.error)) throw new Error(failure.error)
      throw new Error('notifyUnavailable')
    }
    if (path === 'logout') {
      unwrap(await client.auth.signOut({ scope: 'local' }))
      return { ok: true }
    }
    if (path === 'erase-data' && method === 'DELETE') {
      unwrap(await client.rpc('helpeat_erase_data'))
      return { ok: true }
    }
    if (path === 'habits') return unwrap(await client.rpc('helpeat_habits'))
    if (path === 'daily-refresh-status') return dailyRefreshRpc('state', body, { p_summary: true })
    if (path === 'discovery-views' && method === 'POST') {
      unwrap(await bounded(signal => withSignal(client.rpc('helpeat_record_discovery_views', {
        p_date: body.date, p_slot: body.meal, p_keys: body.keys,
      }), signal)))
      return { ok: true }
    }
    if (path === 'recommendation-views' && method === 'POST') {
      unwrap(await client.rpc('helpeat_record_recommendation_views', {
        p_date: body.date, p_slot: body.slot, p_pairs: body.pairs,
      }))
      return { ok: true }
    }
    if (path.startsWith('dishes?')) {
      const q = normalize(new URLSearchParams(path.split('?')[1]).get('q') ?? '')
      if (q.length < 2) return []
      const { restaurants } = await getCatalog()
      const matches = new Map()
      for (const place of restaurants) {
        for (const dish of place.dishes) {
          if (Object.values(dish.name).some(value => normalize(value).includes(q))) {
            matches.set(dish.id, { id: dish.id, name: label(dish.name), family: dish.family })
          }
        }
      }
      return [...matches.values()].slice(0, 12)
    }
    if (path === 'today') {
      const familyRefresh = body.familyRefresh && !body.detailId && !config.outingPilot && (body.zone || body.coordinates)
      const [meal, catalogue, round] = await Promise.all([
        bounded(signal => withSignal(client.from('helpeat_meals').select(columns).eq('meal_date', body.date)
          .eq('meal_slot', body.meal).maybeSingle(), signal)),
        getCatalog(),
        familyRefresh && !body.refresh ? dailyRefreshRpc('state', body) : null,
      ])
      let { restaurants } = catalogue
      const { status, revision } = catalogue
      const row = unwrap(meal)
      let area = inArea(restaurants, body.zone, body.coordinates)
      const response = { status, revision, entry: row ? mapMeal(row) : null, suggestions: [],
        hasArea: Boolean(body.zone || body.coordinates), hasCatalog: restaurants.length > 0 }
      if (familyRefresh && status === 'ready') return getRefreshedDaily(body, catalogue, round, response)
      const show = (suggestions, properties) => ({ ...response, ...properties,
        suggestions: dailyMapEnabled ? withDailyMapPositions(suggestions, area) : suggestions })
      if (!body.detailId && status === 'ready' && !config.outingPilot) {
        response.loadDiscoveries = suggestions => loadDiscoveries(body, restaurants, area, suggestions)
      }
      if (!area.length) return response
      if (body.detailId) {
        if (body.discovery) {
          const candidates = discoveryCandidates({ restaurants, area, meal: body.meal, date: body.date,
            coordinates: body.coordinates, dishId: body.detailId,
            ...(body.familyRefresh ? { serviceTime: mealServiceTime(body) } : {}) })
          return show(candidates.map(({ dish, mainDish }) => ({
            ...(body.restaurantId ? selectDailyRestaurant(dish, body.restaurantId) ?? dish : dish), discovery: mainDish,
          })))
        }
        const places = area.map(place => ({ ...place, dishes: place.dishes.filter(dish => dish.id === body.detailId) }))
        const suggestions = dailyCandidates(places, body.meal, [], body.coordinates, [], Infinity, mealServiceTime(body))
          .map(dish => selectDailyRestaurant(dish, body.restaurantId) ?? dish)
        return show(suggestions)
      }
      const [habits, selection] = await Promise.all([
        client.rpc('helpeat_habits'),
        getDailySelection(body),
      ])
      const result = !selection?.error && selection?.data
      if (result?.state === 'pending') return { ...response, source: 'pending' }
      if (result?.catalogueRevision && result.catalogueRevision !== revision
        && !revision?.startsWith(result.catalogueRevision + ':images:')) {
        const current = await getCatalog()
        if (current.status === 'ready') {
          response.revision = current.revision
          restaurants = current.restaurants
          area = inArea(restaurants, body.zone, body.coordinates)
        }
      }
      const eligible = dailyCandidates(area, body.meal, habits.data ?? [], body.coordinates, [], Infinity, mealServiceTime(body))
      const byId = new Map(eligible.map(dish => [dish.id, dish]))
      if (result?.state === 'ai' && Array.isArray(result.recommendations)) {
        const suggestions = new Map()
        for (const pick of result.recommendations) {
          if (typeof pick?.restaurant_id !== 'string' || typeof pick.reason !== 'string' || !pick.reason.trim()
            || suggestions.has(pick.dish_id)) continue
          const dish = selectDailyRestaurant(byId.get(pick.dish_id), pick.restaurant_id)
          if (dish) suggestions.set(pick.dish_id, { ...dish, reason: pick.reason })
          if (suggestions.size === dailyRecommendationLimit) break
        }
        if (suggestions.size) return show([...suggestions.values()], { source: 'ai', aiId: result.id })
      }
      const fresh = eligible.filter(dish => !body.exclude?.includes(dish.id))
      if (body.refresh && (result?.state === 'exhausted' || (!fresh.length && eligible.length))) {
        const suggestions = [...new Set(body.previousIds ?? [])].filter(id => byId.has(id)).slice(0, dailyRecommendationLimit)
          .map(id => selectDailyRestaurant(byId.get(id), body.previousRestaurants?.[id]) ?? byId.get(id))
        return show(suggestions, { source: 'fallback', exhausted: true, preserveAI: result?.state === 'exhausted' })
      }
      return show((fresh.length ? fresh : eligible).slice(0, dailyRecommendationLimit), { source: 'fallback' })
    }
    if (path === 'outing') {
      const { status, restaurants } = await getCatalog()
      const area = inArea(restaurants, body.zone, body.coordinates)
      const suggestions = groupCandidates(area, body.party, body.budget, body.wish, body.coordinates).slice(0, 3)
      return { status, suggestions, hasCatalog: restaurants.length > 0 }
    }
    if (path.startsWith('journal-confirmed-dates?')) {
      const query = new URLSearchParams(path.split('?')[1])
      const before = query.get('before')
      const limit = Number(query.get('limit'))
      if (!isDate(before) || !Number.isInteger(limit) || limit < 1 || limit > 10) throw new Error('invalid')
      const rows = unwrap(await bounded(signal => withSignal(client.from('helpeat_meals').select('meal_date')
        .eq('status', 'confirmed').lt('meal_date', before).order('meal_date', { ascending: false }).limit(limit), signal)))
      return rows.map(row => row.meal_date)
    }
    if (path.startsWith('journal')) {
      const today = vietnamTime().date
      const before = new URLSearchParams(path.split('?')[1]).get('before') ?? moveDate(today, 2)
      const from = moveDate(before, -16)
      const result = await bounded(signal => withSignal(client.rpc('helpeat_journal_entries',
        { p_from: from, p_before: before }), signal))
      const rows = unwrap(result.error?.code === 'PGRST202'
        ? await bounded(signal => withSignal(client.from('helpeat_meals').select(columns)
          .gte('meal_date', from).lt('meal_date', before).order('meal_date', { ascending: false }).limit(48), signal))
        : result)
      return { from, before, entries: rows.map(mapMeal) }
    }
    if (path === 'meal' && method === 'PUT') {
      const meal = {
        p_date: body.date, p_slot: body.meal, p_status: body.status, p_dishes: body.dishes.map(dish => dish.name),
      }
      const result = await client.rpc('helpeat_save_recommended_meal', { ...meal, p_suggestion: body.suggestion ?? null })
      // Rolling deployment: the old journal API is still safe when the new
      // endpoint is absent. Never replay a save on a network or journal error.
      unwrap(result.error?.code === 'PGRST202' ? await client.rpc('helpeat_save_meal', meal) : result)
      return { ok: true }
    }
    if ((path === 'meal' || path === 'plan') && method === 'DELETE') {
      let deletion = client.from('helpeat_meals').delete().eq('meal_date', body.date).eq('meal_slot', body.meal)
      if (path === 'plan') deletion = deletion.eq('status', 'planned')
      unwrap(await deletion)
      return { ok: true }
    }
    if (path === 'preferences') {
      unwrap(await client.rpc('helpeat_save_preferences', {
        p_locale: body.locale, p_zone: body.zone,
        p_breakfast: body.times.breakfast, p_lunch: body.times.lunch, p_dinner: body.times.dinner,
      }))
      return { ...body, notify: false }
    }
    throw new Error('unexpected')
  }

  return {
    api,
    preferences: userId => bounded(signal => readPreferences(userId, signal)),
    catalogueBudget: id => lastCatalogue?.result.restaurants.find(restaurant => restaurant.id === id)?.budget,
    async signInApple(authorize) {
      if (!config.appleDevelopment) throw new Error('authFailed')
      const credential = await authorize()
      if (credential?.cancelled) return
      if (!credential?.token || !credential.nonce) throw new Error('authFailed')
      const result = await client.auth.signInWithIdToken({
        provider: 'apple', token: credential.token, nonce: credential.nonce,
      })
      if (result.error || !result.data.session) throw new Error('authFailed')
    },
    async signIn() {
      unwrap(await client.auth.signInWithOAuth({ provider: 'google', options: googleOptions(base) }))
    },
    watch(listener) {
      client.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT' || event === 'SIGNED_IN') setTimeout(() => listener(session?.user.id ?? null), 0)
      })
    },
  }
}
