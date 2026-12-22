const cards = page => [...page.main, ...page.alternatives]
const placeId = ({ placeId }) => typeof placeId === 'string' ? placeId : ''
const hasIdentity = restaurant => typeof restaurant?.id === 'string' && restaurant.id.length > 0
const publication = page => page?.cataloguePublication ?? null
const validPublication = page => publication(page) === null
  || typeof publication(page) === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(publication(page))
const isPage = page => Array.isArray(page?.main) && Array.isArray(page?.alternatives)
  && cards(page).every(hasIdentity) && typeof page.more === 'boolean' && validPublication(page)

export function lastOutingPage(history) {
  return history?.pages.at(-1) ?? null
}

export function findOutingRestaurant(history, id) {
  return history?.pages.flatMap(cards).find(restaurant => restaurant.id === id)
}

function presentedRestaurants(pages) {
  const restaurants = pages.flatMap(cards)
  return {
    ids: new Set(restaurants.map(restaurant => restaurant.id.toLowerCase())),
    places: new Set(restaurants.map(placeId).filter(Boolean)),
  }
}

export function moreOutingRequest(history) {
  if (!lastOutingPage(history)?.more) return null
  const { ids, places } = presentedRestaurants(history.pages)
  const cataloguePublication = publication(history.pages[0])
  return { ...history.criteria, seen: [...ids], seenPlaceIds: [...places],
    ...(cataloguePublication ? { cataloguePublication } : {}) }
}

export function addOutingPage(history, criteria, page) {
  if (!isPage(page)) throw Error('outingUnavailable')
  if (history && publication(history.pages[0]) !== publication(page)) throw Error('outingRefreshResults')
  const shown = presentedRestaurants(history?.pages ?? [])
  const unseen = restaurant => {
    const id = restaurant.id.toLowerCase()
    const place = placeId(restaurant)
    if (shown.ids.has(id) || (place && shown.places.has(place))) return false
    shown.ids.add(id)
    if (place) shown.places.add(place)
    return true
  }
  const next = { ...page, main: page.main.filter(unseen), alternatives: page.alternatives.filter(unseen) }
  if (history) {
    if (page.unresolved) throw Error('outingRephrase')
    const exhausted = page.source === 'presel' && !cards(page).length && !page.more
    if (!exhausted && !['ai', 'cache'].includes(page.source)) throw Error('outingUnavailable')
    if (!cards(next).length) {
      if (page.more) throw Error('outingUnavailable')
      const last = { ...lastOutingPage(history), more: false }
      return { ...history, pages: [...history.pages.slice(0, -1), last] }
    }
    return { ...history, pages: [...history.pages, next] }
  }
  return { criteria: { ...criteria, origin: criteria.origin ? { ...criteria.origin } : null }, pages: [next] }
}

export function readOutingHistory(key, storage) {
  try {
    const saved = JSON.parse((storage ?? globalThis.sessionStorage).getItem(key))
    if (Array.isArray(saved?.pages) && saved.pages.length && saved.pages.every(isPage)
      && saved.pages.every(page => publication(page) === publication(saved.pages[0]))
      && typeof saved.criteria?.visitDateTime === 'string') return { criteria: saved.criteria, pages: saved.pages }
  } catch { /* Browsers may disable session storage. */ }
  return null
}

export function readSavedOutingHistory(key, preferFormerPilot = false, storage) {
  const publicHistory = readOutingHistory(key, storage)
  const formerPilotHistory = readOutingHistory(key + ':storage', storage)
  const formerPilot = Boolean(formerPilotHistory && (preferFormerPilot || !publicHistory))
  return { history: formerPilot ? formerPilotHistory : publicHistory, formerPilot,
    hasOther: Boolean(publicHistory && formerPilotHistory) }
}

export function saveOutingHistory(key, history, storage) {
  try {
    const target = storage ?? globalThis.sessionStorage
    if (history) {
      // Older app builds need an index to restore the same session.
      target.setItem(key, JSON.stringify({ ...history, index: history.pages.length - 1 }))
    } else target.removeItem(key)
  } catch { /* Keep the active history in memory if storage is unavailable. */ }
}
