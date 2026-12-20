function validPosition(position) {
  return Number.isFinite(position?.lat) && Math.abs(position.lat) <= 90
    && Number.isFinite(position?.lng) && Math.abs(position.lng) <= 180
}

export function withDailyMapPositions(suggestions, catalogue) {
  if (!suggestions.length) return suggestions
  const locations = new Map(catalogue.map(restaurant => [restaurant.id, restaurant]))
  return suggestions.map(dish => {
    const [primary, ...alternates] = dish.restaurants
    const location = locations.get(primary?.id)
    if (!validPosition(location)) return dish
    const mapPosition = { lat: location.lat, lng: location.lng }
    return { ...dish, restaurants: [{ ...primary, mapPosition }, ...alternates] }
  })
}

export function dailyMapPlaces(suggestions) {
  const groups = new Map()
  for (const dish of suggestions) {
    const restaurant = dish.restaurants[0]
    if (!restaurant) continue
    let group = groups.get(restaurant.id)
    if (!group) {
      group = { restaurant, dishes: [] }
      groups.set(restaurant.id, group)
    }
    group.dishes.push(dish)
  }
  const places = [...groups.values()].filter(group => validPosition(group.restaurant.mapPosition))
  return { places, missing: groups.size - places.length }
}

export function outingMapPlaces(pages) {
  const results = pages.flatMap(page => [...page.main, ...page.alternatives])
  const places = []
  for (const [index, restaurant] of results.entries()) {
    const mapPosition = { lat: restaurant.coordinates?.latitude, lng: restaurant.coordinates?.longitude }
    if (validPosition(mapPosition)) {
      places.push({ restaurant: { ...restaurant, mapPosition }, dishes: [], number: index + 1 })
    }
  }
  return { places, missing: results.length - places.length }
}
