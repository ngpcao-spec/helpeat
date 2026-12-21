import { dailyCandidates, dailyRecommendationLimit, inArea, normalize, selectDailyRestaurant } from './catalog.mjs'
import { dishFamilies, dailyOfferRestaurants, previousMealFamilies, uniqueDailyFamilies } from './dish-families.mjs'
import { discoveryCandidates, selectDiscoveries } from './discovery.mjs'
import { mealServiceTime } from './time.mjs'

export async function dailyRefreshScope({ zone, coordinates }) {
  const area = zone ? ['zone', normalize(zone)] : ['gps', coordinates?.lat, coordinates?.lng]
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(area)))
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('')
}

export function dailyRefreshContext({ restaurants, body, round, habits }) {
  const area = inArea(restaurants, body.zone, body.coordinates)
  const identities = dishFamilies(restaurants)
  const key = dish => identities.keyFor(dish.id, dish.name)
  const serviceTime = mealServiceTime(body)
  const previous = previousMealFamilies(round.previousMeal, body, identities)
  const excluded = new Set((round.excludedFamilies ?? []).map(value => identities.keyFor(undefined, value)))
  const eligible = dailyCandidates(dailyOfferRestaurants(area), body.meal, habits ?? [], body.coordinates, [], Infinity, serviceTime)
  const available = uniqueDailyFamilies(eligible, identities, { excludedFamilies: excluded, previousMealFamilies: previous })
  const allowed = new Set(available.map(key))
  const byId = new Map(eligible.filter(dish => allowed.has(key(dish))).map(dish => [dish.id, dish]))

  function discoveryOptions(suggestions) {
    return discoveryCandidates({ restaurants, area, meal: body.meal, date: body.date, coordinates: body.coordinates,
      suggestions, consumed: round.consumed, serviceTime, excludedFamilies: excluded, previousMealFamilies: previous })
  }

  function select(result) {
    const ranked = (result?.state === 'ai' && Array.isArray(result.recommendations) ? result.recommendations : [])
      .flatMap(pick => {
        if (typeof pick?.restaurant_id !== 'string' || typeof pick.reason !== 'string' || !pick.reason.trim()) return []
        const dish = selectDailyRestaurant(byId.get(pick.dish_id), pick.restaurant_id)
        return dish ? [{ ...dish, reason: pick.reason }] : []
      })
    const suggestions = uniqueDailyFamilies([...ranked, ...available], identities, {
      limit: dailyRecommendationLimit, preferComplete: false,
    })
    const selected = selectDiscoveries({ candidates: discoveryOptions(suggestions), date: body.date, meal: body.meal,
      today: round.today, cooldownDays: round.cooldownDays, placements: round.placements, history: round.history,
      blockers: round.blockers, ignoreOwnPlacements: round.generation > 0, identity: identities })
    return {
      primary: suggestions.map(dish => ({ dishId: dish.id, venueId: dish.restaurants[0].id, family: key(dish),
        ...(dish.reason ? { reason: dish.reason, locale: body.locale } : {}) })),
      discoveries: selected.map(({ dish, mainDish }) => ({ dishId: dish.id, venueId: dish.restaurants[0].id, family: mainDish })),
      source: suggestions.some(dish => dish.reason) ? 'ai' : suggestions.length || selected.length ? 'fallback' : 'exhausted',
    }
  }

  function hydrate(snapshot) {
    // A pending manual generation still exposes the previous snapshot. Its
    // families are already in the ledger but should remain visible until the
    // new snapshot is committed.
    const validPrimary = snapshot.status === 'pending' ? new Map(eligible.map(dish => [dish.id, dish])) : byId
    const primary = (snapshot.primary ?? []).flatMap(pick => {
      const candidate = validPrimary.get(pick.dishId)
      const dish = selectDailyRestaurant(candidate, pick.venueId) ?? candidate
      if (!dish) return []
      const reason = dish.restaurants[0].id === pick.venueId && pick.locale === body.locale ? pick.reason : ''
      return [reason ? { ...dish, reason } : dish]
    })
    const suggestions = uniqueDailyFamilies(primary, identities, { preferComplete: false })
    const pendingFamilies = snapshot.status === 'pending' ? new Set((snapshot.discoveries ?? []).map(pick => pick.family)) : null
    const discoveryKeys = pendingFamilies ? new Set([...excluded].filter(value => !pendingFamilies.has(value))) : excluded
    const candidates = discoveryCandidates({ restaurants, area, meal: body.meal, date: body.date, coordinates: body.coordinates,
      suggestions, consumed: round.consumed, serviceTime, excludedFamilies: discoveryKeys, previousMealFamilies: previous })
    const discoveryById = new Map(candidates.map(candidate => [candidate.dish.id, candidate]))
    const families = new Set(suggestions.map(key))
    const discoveries = (snapshot.discoveries ?? []).flatMap(pick => {
      const match = discoveryById.get(pick.dishId)
      if (!match || families.has(match.mainDish)) return []
      families.add(match.mainDish)
      const dish = selectDailyRestaurant(match.dish, pick.venueId) ?? match.dish
      return [{ ...dish, discovery: pick.family }]
    })
    return { suggestions, discoveries }
  }

  return { area, available, select, hydrate }
}
