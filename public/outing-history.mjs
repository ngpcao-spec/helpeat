const cards = page => [...page.main, ...page.alternatives]
const placeId = ({ placeId }) => typeof placeId === 'string' ? placeId : ''
const hasIdentity = restaurant => typeof restaurant?.id === 'string' && restaurant.id.length > 0
const isPage = page => Array.isArray(page?.main) && Array.isArray(page?.alternatives)
  && cards(page).every(hasIdentity) && typeof page.more === 'boolean'

export function currentOutingPage(history) {
  return history?.pages[history.index] ?? null
}

function presentedRestaurants(pages) {
  const restaurants = pages.flatMap(cards)
  return {
    ids: new Set(restaurants.map(restaurant => restaurant.id.toLowerCase())),
    places: new Set(restaurants.map(placeId).filter(Boolean)),
  }
}

export function moreOutingRequest(history) {
  if (!currentOutingPage(history)?.more || history.index !== history.pages.length - 1) return null
  const { ids, places } = presentedRestaurants(history.pages)
  return { ...history.criteria, seen: [...ids], seenPlaceIds: [...places] }
}

export function addOutingPage(history, criteria, page) {
  if (!isPage(page)) throw Error('outingUnavailable')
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
      const pages = history.pages.slice()
      pages[history.index] = { ...currentOutingPage(history), more: false }
      return { ...history, pages }
    }
    return { ...history, pages: [...history.pages, next], index: history.pages.length }
  }
  return { criteria: { ...criteria, origin: criteria.origin ? { ...criteria.origin } : null }, pages: [next], index: 0 }
}

export function moveOutingPage(history, offset) {
  const index = history.index + offset
  return history.pages[index] ? { ...history, index } : history
}

export function readOutingHistory(key, storage) {
  try {
    const saved = JSON.parse((storage ?? globalThis.sessionStorage).getItem(key))
    if (Array.isArray(saved?.pages) && saved.pages.every(isPage)
      && Number.isInteger(saved.index) && saved.pages[saved.index]
      && typeof saved.criteria?.visitDateTime === 'string') return saved
  } catch { /* Browsers may disable session storage. */ }
  return null
}

export function saveOutingHistory(key, history, storage) {
  try {
    const target = storage ?? globalThis.sessionStorage
    if (history) target.setItem(key, JSON.stringify(history))
    else target.removeItem(key)
  } catch { /* Keep the active history in memory if storage is unavailable. */ }
}
